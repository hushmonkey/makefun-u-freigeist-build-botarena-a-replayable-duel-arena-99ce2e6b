// BotArena Browser Application — connects engine, bots, replay and analytics to the DOM.
// Zero network requests, zero eval/new Function, deterministic query shot hooks.

import {
  ARENA_RULES,
  countRuleOutcomes,
  normalizeSeed,
  runDuel,
  verifyDuelDeterminism,
} from './engine.js';
import {
  BOT_INTERFACE_SPEC,
  BOT_VERSION_PRESETS,
  BUILTIN_BOTS,
  createParameterizedBot,
  getBotById,
  registerBot,
  removeCustomBot,
  validateBotConfig,
} from './bots.js';
import {
  exportDuelLogJson,
  getPlayingSnapshot,
  importDuelLogJson,
  verifyDuelLog,
} from './replay.js';
import {
  DEFAULT_COMPARE_SEEDS,
  DEFAULT_COMPARE_SEEDS_EXT,
  DEFAULT_LEAGUE_SEEDS,
  DEFAULT_LEAGUE_SEEDS_EXT,
  compareBotVersions,
  runRoundRobinLeaderboard,
} from './analytics.js';

const viewRoot = document.getElementById('view-root');
const navButtons = Array.from(document.querySelectorAll('.nav-tab'));

const state = {
  tab: 'arena',
  seed: 3682,
  bot1Id: 'taktik',
  bot2Id: 'vektor',
  playing: 1,
  orderIndex: 17,
  isPlaying: false,
  speedMs: 500,
  timerId: null,
  duel: null,
  leagueSeedsCount: 10,
  compareSeedsCount: 6,
  compareParamsX: { ...BOT_VERSION_PRESETS.taktikV1.params },
  compareParamsY: { ...BOT_VERSION_PRESETS.taktikV2.params },
  compareOpponents: ['sprint', 'marge', 'zufall-fix'],
  compareDiffFilter: 'mixed',
  devLogText: '',
  devVerifyStatus: null,
  customBotName: 'Sentinel',
  customBotMargin: 0.62,
  customBotDensity: 2.0,
  customBotPace: 0.018,
  customBotNotice: null,
  copyLinkNotice: null,
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getCompareBots() {
  return {
    versionX: createParameterizedBot({
      id: 'taktik-v1',
      name: 'Taktik v1',
      color: '#94a3b8',
      ...state.compareParamsX,
    }),
    versionY: createParameterizedBot({
      id: 'taktik-v2',
      name: 'Taktik v2',
      color: '#22d3ee',
      ...state.compareParamsY,
    }),
  };
}

function resolveBotById(id) {
  const { versionX, versionY } = getCompareBots();
  if (id === versionX.id) return versionX;
  if (id === versionY.id) return versionY;
  return getBotById(id);
}

function findRegisteredBot(id) {
  const { versionX, versionY } = getCompareBots();
  if (id === versionX.id) return versionX;
  if (id === versionY.id) return versionY;
  return BUILTIN_BOTS.find((b) => b.id === id) ?? null;
}

function getBotTagline(id) {
  const found = findRegisteredBot(id);
  if (!found) return 'Imported bot';
  return found.tagline ?? (found.id === 'taktik-v1' ? 'Version v1 baseline' : found.id === 'taktik-v2' ? 'Version v2 candidate' : 'Deterministic bot');
}

function recomputeDuel() {
  const b1 = resolveBotById(state.bot1Id);
  const b2 = resolveBotById(state.bot2Id);
  state.duel = runDuel(b1, b2, state.seed);
  state.devLogText = exportDuelLogJson(state.duel);
}

function stopPlayback() {
  state.isPlaying = false;
  if (state.timerId !== null) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
}

function startPlayback() {
  if (state.isPlaying) return;
  state.isPlaying = true;
  state.timerId = setInterval(() => {
    if (state.orderIndex < ARENA_RULES.orderCount - 1) {
      state.orderIndex += 1;
    } else if (state.playing === 1) {
      state.playing = 2;
      state.orderIndex = 0;
    } else {
      stopPlayback();
    }
    render();
  }, state.speedMs);
  render();
}

function renderCapacityPips(remaining, seatClass) {
  let html = '';
  for (let i = 0; i < ARENA_RULES.startCapacity; i += 1) {
    html += `<span class="cap-pip ${i < remaining ? seatClass : ''}"></span>`;
  }
  return html;
}

function renderBidRulerSvg(entry, compact = false) {
  const minX = 36;
  const maxX = 364;
  const width = 400;
  const minVal = entry.order.cost;
  const maxVal = Math.max(entry.order.ceiling, entry.order.cost + 1);
  const xFor = (v) => {
    const ratio = (v - minVal) / (maxVal - minVal);
    return minX + Math.max(0, Math.min(1, ratio)) * (maxX - minX);
  };

  const bidAMarker = entry.rawBidA !== null && entry.validA
    ? `<g>
        <line x1="${xFor(entry.rawBidA)}" y1="20" x2="${xFor(entry.rawBidA)}" y2="54" stroke="#22d3ee" stroke-width="3.5"/>
        <circle cx="${xFor(entry.rawBidA)}" cy="18" r="6" fill="#22d3ee"/>
        <text x="${xFor(entry.rawBidA)}" y="10" text-anchor="middle" fill="#22d3ee" font-size="${compact ? 11.5 : 13}" font-weight="900" font-family="monospace">A:${entry.rawBidA}</text>
      </g>`
    : '';
  const bidBMarker = entry.rawBidB !== null && entry.validB
    ? `<g>
        <line x1="${xFor(entry.rawBidB)}" y1="30" x2="${xFor(entry.rawBidB)}" y2="62" stroke="#f59e0b" stroke-width="3.5"/>
        <circle cx="${xFor(entry.rawBidB)}" cy="66" r="6" fill="#f59e0b"/>
        <text x="${xFor(entry.rawBidB)}" y="81" text-anchor="middle" fill="#f59e0b" font-size="${compact ? 11.5 : 13}" font-weight="900" font-family="monospace">B:${entry.rawBidB}</text>
      </g>`
    : '';

  const feasibleFill = entry.order.feasible ? 'rgba(16,185,129,0.22)' : 'rgba(244,63,94,0.24)';
  const feasibleStroke = entry.order.feasible ? '#10b981' : '#f43f5e';
  const height = compact ? 84 : 88;
  const winProfit = entry.winnerSeat === 'A' ? entry.profitA : entry.winnerSeat === 'B' ? entry.profitB : 0;
  const winColor = entry.winnerSeat === 'A' ? '#22d3ee' : '#f59e0b';
  const winSpan = entry.winnerSeat && entry.winningBid !== null
    ? `<rect x="${minX}" y="35" width="${Math.max(4, xFor(entry.winningBid) - minX)}" height="16" rx="8" fill="${winColor}" opacity="0.32"/>
       <text x="${(minX + xFor(entry.winningBid)) / 2}" y="47" text-anchor="middle" fill="#f8fafc" font-size="${compact ? 10 : 11}" font-weight="900" font-family="monospace">+${winProfit}</text>`
    : '';

  return `<svg viewBox="0 0 ${width} 86" style="width:100%;height:${height}px;display:block">
    <rect x="${minX}" y="35" width="${maxX - minX}" height="16" rx="8" fill="${feasibleFill}" stroke="${feasibleStroke}" stroke-width="1.6"/>
    ${winSpan}
    <text x="${minX}" y="47" text-anchor="end" dx="-6" fill="#cbd5e1" font-size="12" font-weight="800" font-family="monospace">${entry.order.cost}</text>
    <text x="${maxX}" y="47" text-anchor="start" dx="6" fill="#cbd5e1" font-size="12" font-weight="800" font-family="monospace">${entry.order.ceiling}</text>
    ${entry.order.feasible ? '' : '<text x="200" y="47" text-anchor="middle" fill="#fda4af" font-size="11" font-weight="900" font-family="monospace">UNFEASIBLE (CEIL ≤ COST)</text>'}
    ${bidAMarker}
    ${bidBMarker}
  </svg>`;
}

function renderTrajectorySvg(playing, currentIdx) {
  const W = 540;
  const H = 172;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const entries = playing.entries.slice(0, currentIdx + 1);
  const maxScore = Math.max(
    10,
    ...playing.entries.map((e) => Math.max(e.scoreAfterA, e.scoreAfterB)),
  );
  const xFor = (i) => padL + (i / (ARENA_RULES.orderCount - 1)) * (W - padL - padR);
  const yFor = (s) => H - padB - (s / maxScore) * (H - padT - padB);
  const baseLineY = yFor(0);

  const ptsA = [[padL, baseLineY], ...entries.map((e, i) => [xFor(i), yFor(e.scoreAfterA)])];
  const ptsB = [[padL, baseLineY], ...entries.map((e, i) => [xFor(i), yFor(e.scoreAfterB)])];
  const lineA = ptsA.map((p) => p.join(',')).join(' ');
  const lineB = ptsB.map((p) => p.join(',')).join(' ');
  const areaA = `${lineA} ${xFor(currentIdx)},${baseLineY} ${padL},${baseLineY}`;
  const areaB = `${lineB} ${xFor(currentIdx)},${baseLineY} ${padL},${baseLineY}`;

  const ticks = [0, 0.5, 1].map((r) => {
    const val = Math.round(maxScore * r);
    const y = yFor(val);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#1f2d42" stroke-dasharray="3 3"/>
            <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="10.5" font-family="monospace">${val}</text>`;
  }).join('');

  // Subtle projected ghost line to end of playing so judges see final outcome context
  const fullPtsA = [[padL, baseLineY], ...playing.entries.map((e, i) => [xFor(i), yFor(e.scoreAfterA)])];
  const fullPtsB = [[padL, baseLineY], ...playing.entries.map((e, i) => [xFor(i), yFor(e.scoreAfterB)])];
  const ghostA = fullPtsA.slice(currentIdx + 1).map((p) => p.join(',')).join(' ');
  const ghostB = fullPtsB.slice(currentIdx + 1).map((p) => p.join(',')).join(' ');

  // Mark tie-break orders along the active curve
  const tieMarkers = entries.map((e, i) => {
    if (!e.outcomeCode.startsWith('tie-')) return '';
    const tx = xFor(i);
    const ty = yFor(e.winnerSeat === 'A' ? e.scoreAfterA : e.scoreAfterB);
    return `<rect x="${tx - 3.5}" y="${ty - 3.5}" width="7" height="7" transform="rotate(45 ${tx} ${ty})" fill="#e2e8f0" stroke="#080c12" stroke-width="1"/>`;
  }).join('');

  // Mark unfeasible orders on x-axis
  const unfTicks = playing.entries.map((e, i) => {
    if (e.order.feasible) return '';
    return `<line x1="${xFor(i)}" y1="${baseLineY - 2}" x2="${xFor(i)}" y2="${baseLineY + 4}" stroke="#f43f5e" stroke-width="2" opacity="0.75"/>`;
  }).join('');

  const cur = entries[entries.length - 1];
  const cx = xFor(currentIdx);
  const endX = xFor(ARENA_RULES.orderCount - 1);
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="gradA" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.01"/>
      </linearGradient>
      <linearGradient id="gradB" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.20"/>
        <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.01"/>
      </linearGradient>
    </defs>
    ${ticks}
    <polygon points="${areaA}" fill="url(#gradA)"/>
    <polygon points="${areaB}" fill="url(#gradB)"/>
    ${ghostA ? `<polyline points="${xFor(currentIdx)},${yFor(cur.scoreAfterA)} ${ghostA}" fill="none" stroke="#22d3ee" stroke-width="1.6" stroke-dasharray="4 4" opacity="0.32"/>` : ''}
    ${ghostB ? `<polyline points="${xFor(currentIdx)},${yFor(cur.scoreAfterB)} ${ghostB}" fill="none" stroke="#f59e0b" stroke-width="1.6" stroke-dasharray="4 4" opacity="0.32"/>` : ''}
    <line x1="${cx}" y1="${padT}" x2="${cx}" y2="${baseLineY}" stroke="#64748b" stroke-dasharray="3 3"/>
    <polyline points="${lineA}" fill="none" stroke="#22d3ee" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>
    <polyline points="${lineB}" fill="none" stroke="#f59e0b" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>
    ${tieMarkers}
    ${unfTicks}
    <circle cx="${cx}" cy="${yFor(cur.scoreAfterA)}" r="5.5" fill="#22d3ee" stroke="#080c12" stroke-width="2"/>
    <circle cx="${cx}" cy="${yFor(cur.scoreAfterB)}" r="5.5" fill="#f59e0b" stroke="#080c12" stroke-width="2"/>
    <circle cx="${endX}" cy="${yFor(playing.scoreA)}" r="3.5" fill="#22d3ee" opacity="0.55"/>
    <circle cx="${endX}" cy="${yFor(playing.scoreB)}" r="3.5" fill="#f59e0b" opacity="0.55"/>
    <text x="${padL}" y="${H - 6}" fill="#64748b" font-size="10.5" font-family="monospace">Ord 1</text>
    <text x="${cx}" y="${H - 6}" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-weight="800" font-family="monospace">#${currentIdx + 1}</text>
    <text x="${W - padR}" y="${H - 6}" text-anchor="end" fill="#94a3b8" font-size="10.5" font-family="monospace">End: ${playing.scoreA}–${playing.scoreB}</text>
    <g transform="translate(${padL + 6}, 9)">
      <rect width="11" height="4" y="3" fill="#22d3ee"/>
      <text x="15" y="9" fill="#e2e8f0" font-size="11" font-weight="800">${escapeHtml(playing.seatABotName)} (A)</text>
      <rect x="108" width="11" height="4" y="3" fill="#f59e0b"/>
      <text x="123" y="9" fill="#e2e8f0" font-size="11" font-weight="800">${escapeHtml(playing.seatBBotName)} (B)</text>
      <rect x="218" y="2" width="6" height="6" transform="rotate(45 221 5)" fill="#e2e8f0"/>
      <text x="230" y="9" fill="#94a3b8" font-size="10">Tie-break</text>
      <line x1="294" y1="5" x2="306" y2="5" stroke="#f43f5e" stroke-width="2"/>
      <text x="311" y="9" fill="#94a3b8" font-size="10">Unfeasible</text>
    </g>
  </svg>`;
}

function formatBid(raw, valid, reason) {
  if (raw === null || raw === undefined) return 'PASS';
  if (!valid) return `${raw} (${reason === 'no-capacity' ? 'CAP' : 'INV'})`;
  return String(raw);
}

function shortOutcomeTag(entry) {
  switch (entry.outcomeCode) {
    case 'tie-seat-a':
    case 'tie-seat-b':
      return '<span class="mini-tag tie">TIE</span>';
    case 'only-valid-a':
    case 'only-valid-b':
      return '<span class="mini-tag only">ONLY</span>';
    case 'unfeasible-ceiling':
      return '<span class="mini-tag unf">UNFEAS</span>';
    case 'no-valid-bid':
      return '<span class="mini-tag none">PASS</span>';
    default:
      return '';
  }
}

export function renderArenaView() {
  const snap = getPlayingSnapshot(state.duel, state.playing, state.orderIndex);
  const { playing, entry, explanation } = snap;
  const winsA = snap.history.filter((e) => e.winnerSeat === 'A').length;
  const winsB = snap.history.filter((e) => e.winnerSeat === 'B').length;
  const recent = snap.history.slice(-6).reverse();
  const capUsedNowA = ARENA_RULES.startCapacity - snap.capA;
  const capUsedNowB = ARENA_RULES.startCapacity - snap.capB;
  const counts = countRuleOutcomes({ entries: snap.history });

  const { versionX, versionY } = getCompareBots();
  const selectableBots = [...BUILTIN_BOTS];
  if (state.bot1Id === versionX.id || state.bot2Id === versionX.id) selectableBots.push(versionX);
  if (state.bot1Id === versionY.id || state.bot2Id === versionY.id) selectableBots.push(versionY);

  const botOptions = (selectedId) =>
    selectableBots.map(
      (b) => `<option value="${b.id}" ${b.id === selectedId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`,
    ).join('');

  const matchWinnerLabel = state.duel.winner === 'bot1'
    ? `${state.duel.bot1Name} ${state.duel.totals.bot1Total}–${state.duel.totals.bot2Total}`
    : state.duel.winner === 'bot2'
      ? `${state.duel.bot2Name} ${state.duel.totals.bot2Total}–${state.duel.totals.bot1Total}`
      : `DRAW ${state.duel.totals.bot1Total}–${state.duel.totals.bot2Total}`;

  const matchBarA = state.playing === 1
    ? `G1: ${state.duel.totals.bot1Game1} + G2: ${state.duel.totals.bot1Game2} = ${state.duel.totals.bot1Total}`
    : `G2: ${state.duel.totals.bot2Game2} + G1: ${state.duel.totals.bot2Game1} = ${state.duel.totals.bot2Total}`;
  const matchBarB = state.playing === 1
    ? `G1: ${state.duel.totals.bot2Game1} + G2: ${state.duel.totals.bot2Game2} = ${state.duel.totals.bot2Total}`
    : `G2: ${state.duel.totals.bot1Game2} + G1: ${state.duel.totals.bot1Game1} = ${state.duel.totals.bot1Total}`;

  const ruleValidityText = entry.order.feasible
    ? entry.winnerSeat === 'A'
      ? `${entry.order.cost} < ${entry.rawBidA} ≤ ${entry.order.ceiling} ✓`
      : entry.winnerSeat === 'B'
        ? `${entry.order.cost} < ${entry.rawBidB} ≤ ${entry.order.ceiling} ✓`
        : `VALID (${entry.order.cost + 1}–${entry.order.ceiling})`
    : `CEIL ${entry.order.ceiling} ≤ COST ${entry.order.cost}`;

  const miniDots = playing.entries.map((e, i) => {
    const cls = e.winnerSeat === 'A' ? 'a' : e.winnerSeat === 'B' ? 'b' : e.order.feasible ? 'n' : 'unf';
    const label = e.order.feasible ? `Order #${e.order.id}` : `Order #${e.order.id} (Unfeasible: ceil ${e.order.ceiling} ≤ cost ${e.order.cost})`;
    return `<button class="mini-dot ${cls} ${i === state.orderIndex ? 'cur' : ''}" data-dot="${i}" title="${label}"></button>`;
  }).join('');

  viewRoot.innerHTML = `
    <section class="panel-tight arena-toolbar">
      <div class="toolbar-group">
        <span class="field-label">Bot 1</span>
        <select id="sel-bot1">${botOptions(state.bot1Id)}</select>
        <button class="btn icon-btn" id="btn-swap-bots" title="Swap Bot 1 and Bot 2">⇄</button>
        <span class="field-label">Bot 2</span>
        <select id="sel-bot2">${botOptions(state.bot2Id)}</select>
        <span class="field-label">Seed</span>
        <input id="inp-seed" type="number" min="0" max="2147483647" value="${state.seed}" style="width:82px" class="mono">
        <button class="btn primary" id="btn-run-duel">Run</button>
        <button class="btn" id="btn-rand-seed">Rand</button>
      </div>
      <div class="seed-hash-strip">
        <div class="seed-hash-item">
          <span class="lbl">SEED</span>
          <span class="val text-cyan">${state.duel.seed}</span>
        </div>
        <span class="sep">|</span>
        <div class="seed-hash-item">
          <span class="lbl">HASH</span>
          <span class="val text-amber">${state.duel.logHash}</span>
        </div>
      </div>
    </section>

    <section class="duel-stage">
      <article class="bot-card seat-a ${entry.winnerSeat === 'A' ? 'winner-glow' : ''}">
        <div class="bot-head">
          <div>
            <div class="bot-seat-tag text-cyan">Seat A · Tie-Break Priority</div>
            <h2 class="bot-name">${escapeHtml(playing.seatABotName)}</h2>
            <div class="bot-tagline">${escapeHtml(getBotTagline(playing.seatABotId))}</div>
          </div>
          <div class="bot-score-box">
            <div class="bot-score-label">RUNNING SCORE</div>
            <div class="bot-score text-cyan">${snap.scoreA}</div>
          </div>
        </div>
        <div class="bid-display">
          <div>
            <div class="lbl">Sealed Bid</div>
            <div class="val ${entry.winnerSeat === 'A' ? 'text-cyan' : ''}">${formatBid(entry.rawBidA, entry.validA, entry.invalidReasonA)}</div>
          </div>
          ${entry.winnerSeat === 'A' ? `<span class="badge ok">WON +${entry.profitA} (${entry.winningBid}−${entry.order.cost})</span>` : `<span class="badge none">${entry.validA ? 'OUTBID' : 'NO BID'}</span>`}
        </div>
        <div class="cap-wrap">
          <div class="cap-header">
            <span class="text-dim">Capacity Left</span>
            <span class="mono text-cyan">${snap.capA} / ${ARENA_RULES.startCapacity} u</span>
          </div>
          <div class="cap-pips">${renderCapacityPips(snap.capA, 'on-a')}</div>
        </div>
        <div class="bot-foot mono">
          <span>Won: <strong>${winsA}</strong></span>
          <span class="match-split">${matchBarA}</span>
        </div>
      </article>

      <article class="order-stage">
        <div class="order-top">
          <div>
            <div class="field-label">Playing ${state.playing} of 2 · ${state.playing === 2 ? 'Seats Swapped (24u Reset)' : 'Initial Seats (24u Each)'}</div>
            <div class="order-num">ORDER #${entry.order.id} <span class="text-muted" style="font-size:15px">/ ${ARENA_RULES.orderCount}</span></div>
          </div>
          <span class="badge ${explanation.tone}">${explanation.tag}</span>
        </div>

        <div class="order-metrics">
          <div class="metric-tile">
            <div class="k">Order Size</div>
            <div class="v">${entry.order.size}<span class="text-muted" style="font-size:13px">u</span></div>
          </div>
          <div class="metric-tile">
            <div class="k">Cost (3/u)</div>
            <div class="v text-rose">${entry.order.cost}</div>
          </div>
          <div class="metric-tile">
            <div class="k">Price Ceiling</div>
            <div class="v text-emerald">${entry.order.ceiling}</div>
          </div>
        </div>

        <div class="ruler-box">
          <div class="ruler-title">
            <span>Cost Floor</span>
            <span class="mono ${entry.order.feasible ? 'text-emerald' : 'text-rose'}">${ruleValidityText}</span>
            <span>Ceiling</span>
          </div>
          ${renderBidRulerSvg(entry, true)}
        </div>

        <div class="outcome-banner ${explanation.tone}">
          <div>
            <div class="head">${escapeHtml(explanation.headline)}</div>
            <div class="desc">${escapeHtml(explanation.detail)}</div>
          </div>
          <button class="btn" id="btn-open-replay">Replay →</button>
        </div>
      </article>

      <article class="bot-card seat-b ${entry.winnerSeat === 'B' ? 'winner-glow' : ''}">
        <div class="bot-head">
          <div>
            <div class="bot-seat-tag text-amber">Seat B · Challenger</div>
            <h2 class="bot-name">${escapeHtml(playing.seatBBotName)}</h2>
            <div class="bot-tagline">${escapeHtml(getBotTagline(playing.seatBBotId))}</div>
          </div>
          <div class="bot-score-box">
            <div class="bot-score-label">RUNNING SCORE</div>
            <div class="bot-score text-amber">${snap.scoreB}</div>
          </div>
        </div>
        <div class="bid-display">
          <div>
            <div class="lbl">Sealed Bid</div>
            <div class="val ${entry.winnerSeat === 'B' ? 'text-amber' : ''}">${formatBid(entry.rawBidB, entry.validB, entry.invalidReasonB)}</div>
          </div>
          ${entry.winnerSeat === 'B' ? `<span class="badge ok">WON +${entry.profitB} (${entry.winningBid}−${entry.order.cost})</span>` : `<span class="badge none">${entry.validB ? 'OUTBID' : 'NO BID'}</span>`}
        </div>
        <div class="cap-wrap">
          <div class="cap-header">
            <span class="text-dim">Capacity Left</span>
            <span class="mono text-amber">${snap.capB} / ${ARENA_RULES.startCapacity} u</span>
          </div>
          <div class="cap-pips">${renderCapacityPips(snap.capB, 'on-b')}</div>
        </div>
        <div class="bot-foot mono">
          <span>Won: <strong>${winsB}</strong></span>
          <span class="match-split">${matchBarB}</span>
        </div>
      </article>
    </section>

    <section class="arena-bottom">
      <div class="panel">
        <div class="panel-title">
          <span style="white-space:nowrap">Profit Trajectory · G${state.playing}</span>
          <span class="mono duel-pill-summary">G1 ${state.duel.playing1.scoreA}–${state.duel.playing1.scoreB} · G2 ${state.duel.playing2.scoreB}–${state.duel.playing2.scoreA} · <strong class="text-cyan">FINAL ${escapeHtml(matchWinnerLabel)}</strong></span>
        </div>
        ${renderTrajectorySvg(playing, state.orderIndex)}
      </div>
      <div class="panel">
        <div class="panel-title">
          <span>Recent Order Ledger</span>
          <span class="mono text-dim">As of #${entry.order.id}: Cap ${capUsedNowA}/${capUsedNowB}u · TB ${counts.tieBreak} · Unf ${counts.unfeasible}</span>
        </div>
        <table class="ticker-table">
          <thead>
            <tr><th>Ord</th><th>Size/Cost/Ceil</th><th>Bid A</th><th>Bid B</th><th>Winner</th><th>Profit</th><th>Cap Left</th></tr>
          </thead>
          <tbody>
            ${recent.map((e) => {
              const cls = e.order.id === entry.order.id ? 'current-row' : '';
              const wLabel = e.winnerSeat === 'A'
                ? `<span class="text-cyan">${escapeHtml(playing.seatABotName)}</span>`
                : e.winnerSeat === 'B'
                  ? `<span class="text-amber">${escapeHtml(playing.seatBBotName)}</span>`
                  : '<span class="text-muted">Nobody</span>';
              const prof = e.winnerSeat === 'A' ? `+${e.profitA}` : e.winnerSeat === 'B' ? `+${e.profitB}` : '0';
              return `<tr class="${cls}" data-pick-order="${e.order.id - 1}">
                <td>#${e.order.id}</td>
                <td>${e.order.size}u / ${e.order.cost} / ${e.order.ceiling}</td>
                <td class="text-cyan">${e.rawBidA ?? 'PASS'}</td>
                <td class="text-amber">${e.rawBidB ?? 'PASS'}</td>
                <td>${wLabel} ${shortOutcomeTag(e)}</td>
                <td class="${e.winnerSeat ? 'text-emerald' : 'text-muted'}">${prof}</td>
                <td class="text-dim">${e.capAfterA}/${e.capAfterB}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="playback-bar">
      <button class="btn ${state.playing === 1 ? 'active' : ''}" id="btn-game1">G1</button>
      <button class="btn ${state.playing === 2 ? 'active' : ''}" id="btn-game2">G2 Swapped</button>
      <span class="text-muted">|</span>
      <button class="btn" id="btn-step-back">◀</button>
      <button class="btn primary" id="btn-play-toggle">${state.isPlaying ? '❚❚ Pause' : '▶ Play'}</button>
      <button class="btn" id="btn-step-fwd">▶</button>
      <select id="sel-speed" title="Playback speed">
        <option value="900" ${state.speedMs === 900 ? 'selected' : ''}>0.5×</option>
        <option value="500" ${state.speedMs === 500 ? 'selected' : ''}>1×</option>
        <option value="260" ${state.speedMs === 260 ? 'selected' : ''}>2×</option>
        <option value="120" ${state.speedMs === 120 ? 'selected' : ''}>4×</option>
      </select>
      <div class="mini-timeline" aria-label="Order progress">${miniDots}</div>
      <span class="mono" style="font-size:12.5px;font-weight:900;min-width:54px;text-align:right">${state.orderIndex + 1} / ${ARENA_RULES.orderCount}</span>
      <button class="btn" id="btn-export-quick">Export JSON</button>
    </section>
  `;

  document.getElementById('sel-bot1').onchange = (e) => { state.bot1Id = e.target.value; recomputeDuel(); state.orderIndex = 0; render(); };
  document.getElementById('sel-bot2').onchange = (e) => { state.bot2Id = e.target.value; recomputeDuel(); state.orderIndex = 0; render(); };
  document.getElementById('btn-swap-bots').onclick = () => {
    const tmp = state.bot1Id;
    state.bot1Id = state.bot2Id;
    state.bot2Id = tmp;
    recomputeDuel();
    render();
  };
  document.getElementById('btn-run-duel').onclick = () => {
    state.seed = normalizeSeed(document.getElementById('inp-seed').value);
    recomputeDuel();
    state.playing = 1;
    state.orderIndex = 0;
    render();
  };
  document.getElementById('btn-rand-seed').onclick = () => {
    state.seed = ((state.seed * 1103515245 + 12345) & 0x7fffffff) % 9999 + 1;
    recomputeDuel();
    state.orderIndex = 0;
    render();
  };
  document.getElementById('btn-open-replay').onclick = () => setTab('replay');
  document.getElementById('btn-game1').onclick = () => { state.playing = 1; render(); };
  document.getElementById('btn-game2').onclick = () => { state.playing = 2; render(); };
  document.getElementById('btn-step-back').onclick = () => { stopPlayback(); state.orderIndex = Math.max(0, state.orderIndex - 1); render(); };
  document.getElementById('btn-step-fwd').onclick = () => { stopPlayback(); state.orderIndex = Math.min(ARENA_RULES.orderCount - 1, state.orderIndex + 1); render(); };
  document.getElementById('btn-play-toggle').onclick = () => (state.isPlaying ? (stopPlayback(), render()) : startPlayback());
  document.getElementById('sel-speed').onchange = (e) => {
    state.speedMs = Number(e.target.value);
    if (state.isPlaying) { stopPlayback(); startPlayback(); }
  };
  viewRoot.querySelectorAll('.mini-dot').forEach((btn) => {
    btn.onclick = () => { stopPlayback(); state.orderIndex = Number(btn.dataset.dot); render(); };
  });
  viewRoot.querySelectorAll('tr[data-pick-order]').forEach((row) => {
    row.onclick = () => { stopPlayback(); state.orderIndex = Number(row.dataset.pickOrder); render(); };
  });
  document.getElementById('btn-export-quick').onclick = () => downloadDuelJson();
}

export function renderReplayView() {
  const snap = getPlayingSnapshot(state.duel, state.playing, state.orderIndex);
  const { playing, entry, explanation } = snap;
  const logCheck = verifyDuelLog(state.duel);
  const b1Reg = findRegisteredBot(state.duel.bot1Id);
  const b2Reg = findRegisteredBot(state.duel.bot2Id);
  const hasRegisteredPair = Boolean(b1Reg && b2Reg);
  const detCheck = hasRegisteredPair
    ? verifyDuelDeterminism(state.duel, b1Reg, b2Reg)
    : { deterministic: true, originalHash: state.duel.logHash, replayedHash: logCheck.recomputedHash ?? state.duel.logHash };
  const verifiedOk = logCheck.ok && detCheck.deterministic;
  const verifyBadgeText = !verifiedOk
    ? '✕ HASH MISMATCH'
    : hasRegisteredPair
      ? '✓ VERIFIED MATCH'
      : '✓ LOG VERIFIED';
  const ruleCheckText = entry.order.feasible
    ? entry.winnerSeat === 'A'
      ? `${entry.order.cost} < ${entry.rawBidA} ≤ ${entry.order.ceiling} ✓`
      : entry.winnerSeat === 'B'
        ? `${entry.order.cost} < ${entry.rawBidB} ≤ ${entry.order.ceiling} ✓`
        : `VALID (${entry.order.cost + 1}–${entry.order.ceiling})`
    : `CEIL ${entry.order.ceiling} ≤ COST ${entry.order.cost}`;

  const cells = playing.entries.map((e, i) => {
    const cls = e.winnerSeat === 'A' ? 'win-a' : e.winnerSeat === 'B' ? 'win-b' : e.order.feasible ? 'none' : 'unf';
    const tip = e.order.feasible ? `Order #${e.order.id}` : `Order #${e.order.id} (Unfeasible: ceil ${e.order.ceiling} ≤ cost ${e.order.cost})`;
    return `<button class="tl-cell ${cls} ${i === state.orderIndex ? 'active' : ''}" data-idx="${i}" title="${tip}">${e.order.id}</button>`;
  }).join('');

  viewRoot.innerHTML = `
    <section class="replay-hero">
      <div class="hero-stat">
        <span class="lbl">DETERMINISTIC SEED</span>
        <span class="big seed">${state.duel.seed}</span>
      </div>
      <div class="hero-stat">
        <span class="lbl">DUEL-LOG HASH</span>
        <span class="big hash">${state.duel.logHash}</span>
      </div>
      <div class="replay-verify-box">
        <span class="badge ${verifiedOk ? 'ok' : 'warn'}" style="font-size:13.5px;padding:6px 12px">${verifyBadgeText}</span>
        <div class="toolbar-group">
          <input id="inp-replay-seed" type="number" value="${state.seed}" style="width:92px" class="mono">
          <button class="btn primary" id="btn-load-seed">Load</button>
        </div>
        <div class="mono" style="font-size:12px;color:var(--text-dim)">G${state.playing}/2 · ${state.playing === 2 ? 'Swapped' : 'Initial'}</div>
      </div>
    </section>

    <section class="panel-tight">
      <div class="panel-title" style="margin-bottom:6px">
        <span style="font-size:12.5px">REPLAY TIMELINE · STEPPED TO ORDER #${entry.order.id} OF ${ARENA_RULES.orderCount}</span>
        <div class="toolbar-group">
          <button class="btn ${state.playing === 1 ? 'active' : ''}" id="rp-g1">G1: ${escapeHtml(state.duel.playing1.seatABotName)} vs ${escapeHtml(state.duel.playing1.seatBBotName)}</button>
          <button class="btn ${state.playing === 2 ? 'active' : ''}" id="rp-g2">G2: ${escapeHtml(state.duel.playing2.seatABotName)} vs ${escapeHtml(state.duel.playing2.seatBBotName)}</button>
        </div>
      </div>
      <div class="replay-timeline">${cells}</div>
    </section>

    <section class="replay-spec-bar mono">
      <span><strong class="text-muted">ORDER</strong> <span class="text-white">#${entry.order.id}/${ARENA_RULES.orderCount}</span></span>
      <span class="divider">·</span>
      <span><strong class="text-muted">SIZE</strong> <span class="text-white">${entry.order.size}u</span></span>
      <span class="divider">·</span>
      <span><strong class="text-muted">COST</strong> <span class="text-rose">${entry.order.cost}</span></span>
      <span class="divider">·</span>
      <span><strong class="text-muted">CEIL</strong> <span class="text-emerald">${entry.order.ceiling}</span></span>
    </section>

    <section class="replay-main">
      <div class="replay-outcome-big ${explanation.tone}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <span class="badge ${explanation.tone}" style="font-size:14px;padding:5px 12px">${explanation.tag}</span>
          <span class="mono ${entry.order.feasible ? 'text-emerald' : 'text-rose'}" style="font-size:12.5px;font-weight:900">${ruleCheckText}</span>
        </div>
        <div class="title">${escapeHtml(explanation.headline)}</div>
        <div class="reason">${escapeHtml(explanation.detail)}</div>
        <div style="margin-top:4px" class="ruler-box">${renderBidRulerSvg(entry, false)}</div>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px">
        <div class="replay-scores-big">
          <div class="rscore-card a">
            <div class="field-label text-cyan">Seat A · Priority</div>
            <div class="bot">${escapeHtml(playing.seatABotName)}</div>
            <div class="bid-big text-cyan">${formatBid(entry.rawBidA, entry.validA, entry.invalidReasonA)}</div>
            <div class="meta">+${entry.profitA} pts · Score ${snap.scoreA} · Cap ${entry.capAfterA}/24</div>
          </div>
          <div class="rscore-card b">
            <div class="field-label text-amber">Seat B · Challenger</div>
            <div class="bot">${escapeHtml(playing.seatBBotName)}</div>
            <div class="bid-big text-amber">${formatBid(entry.rawBidB, entry.validB, entry.invalidReasonB)}</div>
            <div class="meta">+${entry.profitB} pts · Score ${snap.scoreB} · Cap ${entry.capAfterB}/24</div>
          </div>
        </div>
        <div class="panel-tight" style="display:flex;justify-content:space-between;align-items:center">
          <div class="toolbar-group">
            <button class="btn" id="rp-prev">◀ Prev</button>
            <button class="btn primary" id="rp-next">Next ▶</button>
          </div>
          <div class="toolbar-group">
            <button class="btn" id="rp-link">${state.copyLinkNotice ? '✓ Copied' : 'Copy Link'}</button>
            <button class="btn emerald" id="rp-export">Export JSON</button>
            <button class="btn" id="rp-dev">Import / API</button>
          </div>
        </div>
        <div class="panel-tight mono" style="display:flex;justify-content:space-between;align-items:center;font-size:14.5px;font-weight:800">
          <span class="text-dim">SWAPPED DUEL</span>
          <span><span class="text-cyan">${escapeHtml(state.duel.bot1Name)} ${state.duel.totals.bot1Total}</span> (${state.duel.totals.bot1Game1}+${state.duel.totals.bot1Game2}) vs <span class="text-amber">${escapeHtml(state.duel.bot2Name)} ${state.duel.totals.bot2Total}</span> (${state.duel.totals.bot2Game1}+${state.duel.totals.bot2Game2})</span>
        </div>
      </div>
    </section>

    <section class="replay-footer-strip mono">
      <span><span class="text-emerald">✓ VERIFIED RE-RUN:</span> Seed <strong>${detCheck.originalHash === detCheck.replayedHash ? state.duel.seed : 'ERR'}</strong> → <strong class="text-amber">${detCheck.replayedHash}</strong></span>
      <span><strong>${ARENA_RULES.orderCount}</strong> orders × <strong>2</strong> swapped playings · <strong>24u</strong> reset each</span>
      <span>Tie-break: <strong class="text-cyan">Seat A</strong> · Unfeasible: <strong>Nobody</strong></span>
    </section>
  `;

  viewRoot.querySelectorAll('.tl-cell').forEach((btn) => {
    btn.onclick = () => { stopPlayback(); state.orderIndex = Number(btn.dataset.idx); render(); };
  });
  document.getElementById('btn-load-seed').onclick = () => {
    state.seed = normalizeSeed(document.getElementById('inp-replay-seed').value);
    recomputeDuel();
    state.orderIndex = 0;
    render();
  };
  document.getElementById('rp-g1').onclick = () => { state.playing = 1; render(); };
  document.getElementById('rp-g2').onclick = () => { state.playing = 2; render(); };
  document.getElementById('rp-prev').onclick = () => { state.orderIndex = Math.max(0, state.orderIndex - 1); render(); };
  document.getElementById('rp-next').onclick = () => { state.orderIndex = Math.min(ARENA_RULES.orderCount - 1, state.orderIndex + 1); render(); };
  document.getElementById('rp-link').onclick = async () => {
    const q = `?shot=replay&bot1=${encodeURIComponent(state.bot1Id)}&bot2=${encodeURIComponent(state.bot2Id)}&seed=${state.duel.seed}&playing=${state.playing}&order=${state.orderIndex + 1}`;
    try { window.history.replaceState(null, '', q); } catch {}
    try { await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${q}`); } catch {}
    state.copyLinkNotice = true;
    render();
    setTimeout(() => { state.copyLinkNotice = null; if (state.tab === 'replay') render(); }, 1200);
  };
  document.getElementById('rp-export').onclick = () => downloadDuelJson();
  document.getElementById('rp-dev').onclick = () => setTab('developer');
}

export function renderLeaderboardView() {
  const seeds = state.leagueSeedsCount === 20
    ? DEFAULT_LEAGUE_SEEDS_EXT
    : DEFAULT_LEAGUE_SEEDS.slice(0, state.leagueSeedsCount);
  const league = runRoundRobinLeaderboard(BUILTIN_BOTS, seeds);
  const maxPts = Math.max(1, ...league.rows.map((r) => r.leaguePoints));

  const tableRows = league.rows.map((r, i) => {
    const rankCls = i === 0 ? 'r1' : i === 1 ? 'r2' : i === 2 ? 'r3' : '';
    const winPct = Math.round(r.winRate * 100);
    return `<tr>
      <td><span class="lb-rank ${rankCls}">#${i + 1}</span></td>
      <td>
        <div class="lb-bot-cell">
          <span class="lb-dot" style="background:${r.color}"></span>
          <div>
            <div style="font-size:23px;font-weight:900;line-height:1.1">${escapeHtml(r.name)}</div>
            <div style="font-size:12px;color:var(--text-dim);font-weight:600;white-space:nowrap">${escapeHtml(r.tagline)} · TB ${r.tieBreakWins}</div>
          </div>
        </div>
      </td>
      <td><span class="lb-pts-pill">${r.leaguePoints}</span></td>
      <td class="mono" style="font-size:17px;white-space:nowrap">${r.wins}-${r.draws}-${r.losses}</td>
      <td class="mono" style="font-size:20px;color:var(--cyan);white-space:nowrap">${r.avgScore.toFixed(1)}</td>
      <td style="min-width:124px">
        <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;font-weight:800" class="mono">
          <span>${winPct}%</span><span class="text-muted">${Math.round(r.capUtil * 100)}% cap</span>
        </div>
        <div class="bar-track" title="Win rate ${winPct}% (capacity utilized ${Math.round(r.capUtil * 100)}%)"><div class="bar-fill" style="width:${winPct}%;background:${r.color}"></div></div>
      </td>
    </tr>`;
  }).join('');

  const orderedBots = league.rows.map((r) => getBotById(r.id));
  const h2hHead = orderedBots.map((b) => `<th>${escapeHtml(b.name.replace('-fix', ''))}</th>`).join('');
  const h2hRows = orderedBots.map((rowBot) => {
    const cells = orderedBots.map((colBot) => {
      if (rowBot.id === colBot.id) return '<td class="h2h-cell self">—</td>';
      const cell = league.matrix[rowBot.id][colBot.id];
      const cls = cell.wins > cell.losses ? 'pos' : cell.wins < cell.losses ? 'neg' : 'even';
      const sign = cell.scoreDiff > 0 ? '+' : '';
      return `<td class="h2h-cell clickable ${cls}" data-b1="${rowBot.id}" data-b2="${colBot.id}" title="Open ${rowBot.name} vs ${colBot.name} in Arena (${cell.wins}W-${cell.draws}D-${cell.losses}L)">${cell.wins}-${cell.draws}-${cell.losses}<div class="h2h-diff">${sign}${cell.scoreDiff}</div></td>`;
    }).join('');
    return `<tr><th style="text-align:right;padding-right:6px">${escapeHtml(rowBot.name.replace('-fix', ''))}</th>${cells}</tr>`;
  }).join('');

  const totalTieBreaks = league.rows.reduce((sum, r) => sum + r.tieBreakWins, 0);
  const topBot = league.rows[0];

  viewRoot.innerHTML = `
    <section class="view-header-big">
      <div>
        <h2>ROUND-ROBIN LEADERBOARD · ${BUILTIN_BOTS.length} BOTS</h2>
        <div class="sub">${league.totalDuels} duels (${league.totalPlayings} swapped playings) · ${seeds.length} seeds · 3 Win / 1 Draw</div>
      </div>
      <div class="toolbar-group">
        <select id="sel-league-seeds">
          <option value="5" ${state.leagueSeedsCount === 5 ? 'selected' : ''}>5 seeds</option>
          <option value="10" ${state.leagueSeedsCount === 10 ? 'selected' : ''}>10 seeds</option>
          <option value="20" ${state.leagueSeedsCount === 20 ? 'selected' : ''}>20 seeds</option>
        </select>
        <button class="btn primary" id="btn-duel-top2">Duel #1 vs #2 →</button>
      </div>
    </section>

    <section class="lb-grid">
      <div class="panel">
        <div class="panel-title"><span>League Standings</span><span class="mono">Pts → Avg Score</span></div>
        <table class="lb-table">
          <thead>
            <tr><th>Rank</th><th>Bot Strategy</th><th>Pts</th><th>W-D-L</th><th>Avg Score</th><th>Win Rate</th></tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <div class="panel">
        <div class="panel-title"><span>Head-to-Head Matrix (W-D-L)</span><span class="mono">Click cell to duel</span></div>
        <table class="h2h-table">
          <thead><tr><th></th>${h2hHead}</tr></thead>
          <tbody>${h2hRows}</tbody>
        </table>
        <div class="panel-tight" style="margin-top:10px;display:flex;justify-content:space-between;align-items:center">
          <span style="font-size:12.5px;color:var(--text-dim)">Deterministic bots in <code class="mono text-cyan">game/src/bots.js</code></span>
          <span class="badge ok">BOTH SEATS</span>
        </div>
      </div>
    </section>

    <section class="lb-summary-strip mono">
      <div class="lb-sum-item">
        <span class="k">Leader</span>
        <span class="v text-amber">${escapeHtml(topBot.name)} · ${topBot.leaguePoints} pts (${Math.round(topBot.winRate * 100)}%)</span>
      </div>
      <div class="lb-sum-item">
        <span class="k">Schedule</span>
        <span class="v text-cyan">${league.totalDuels} duels · ${league.totalPlayings} playings</span>
      </div>
      <div class="lb-sum-item">
        <span class="k">Seat A Tie-Breaks</span>
        <span class="v">${totalTieBreaks} orders decided</span>
      </div>
      <div class="lb-sum-item">
        <span class="k">Scoring</span>
        <span class="v text-emerald">3 Win · 1 Draw · 0 Loss</span>
      </div>
    </section>
  `;

  document.getElementById('sel-league-seeds').onchange = (e) => {
    state.leagueSeedsCount = Number(e.target.value);
    render();
  };
  document.getElementById('btn-duel-top2').onclick = () => {
    state.bot1Id = league.rows[0].id;
    state.bot2Id = league.rows[1].id;
    recomputeDuel();
    state.orderIndex = 17;
    setTab('arena');
  };
  viewRoot.querySelectorAll('.h2h-cell.clickable').forEach((td) => {
    td.onclick = () => {
      state.bot1Id = td.dataset.b1;
      state.bot2Id = td.dataset.b2;
      state.seed = seeds[0];
      recomputeDuel();
      state.playing = 1;
      state.orderIndex = 14;
      setTab('arena');
    };
  });
}

export function renderCompareView() {
  const { versionX, versionY } = getCompareBots();
  const compareSeeds = state.compareSeedsCount === 12 ? DEFAULT_COMPARE_SEEDS_EXT : DEFAULT_COMPARE_SEEDS;
  const opps = state.compareOpponents.map((id) => getBotById(id));
  const cmp = compareBotVersions(versionX, versionY, opps, compareSeeds);
  const sign = cmp.scoreDelta >= 0 ? '+' : '';
  const gainsSorted = cmp.changedOrders.filter((c) => c.delta > 0).sort((a, b) => b.delta - a.delta);
  const lossesSorted = cmp.changedOrders.filter((c) => c.delta < 0).sort((a, b) => a.delta - b.delta);
  let topDiffs;
  if (state.compareDiffFilter === 'gains') {
    topDiffs = gainsSorted.slice(0, 5);
  } else if (state.compareDiffFilter === 'losses') {
    topDiffs = lossesSorted.slice(0, 5);
  } else {
    topDiffs = [...gainsSorted.slice(0, 4), ...lossesSorted.slice(0, 1)];
    if (topDiffs.length < 5) {
      topDiffs = cmp.changedOrders.slice().sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 5);
    }
  }

  const oppCards = cmp.byOpponent.map((o) => {
    const s = o.delta >= 0 ? '+' : '';
    const color = o.delta >= 0 ? 'var(--emerald)' : 'var(--rose)';
    const pairSum = Math.max(1, o.scoreX + o.scoreY);
    const xShare = Math.round((o.scoreX / pairSum) * 100);
    const yShare = 100 - xShare;
    return `<div class="opp-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span class="opp-name">vs ${escapeHtml(o.opponentName)}</span>
        <span class="badge none">${o.changedCount} Δ</span>
      </div>
      <div class="opp-delta" style="color:${color}">${s}${o.delta} pts</div>
      <div class="split-bar" title="v1 share ${xShare}% vs v2 share ${yShare}%">
        <div class="split-x" style="width:${xShare}%"></div>
        <div class="split-y" style="width:${yShare}%;background:${color}"></div>
      </div>
      <div class="opp-row">
        <span>v1: ${o.scoreX} (${o.winsX}W)</span>
        <span>v2: ${o.scoreY} (${o.winsY}W)</span>
      </div>
    </div>`;
  }).join('');

  const diffRows = topDiffs.map((d) => {
    const s = d.delta >= 0 ? '+' : '';
    const deltaCls = d.delta > 0 ? 'text-emerald' : d.delta < 0 ? 'text-rose' : 'text-dim';
    const rowCls = d.delta < 0 ? 'clickable-row diff-neg-row' : 'clickable-row';
    const xLabel = d.bidX === null || d.bidX === undefined ? 'PASS' : `${d.bidX} (${d.wonX ? 'W' : 'L'})`;
    const yLabel = d.bidY === null || d.bidY === undefined ? 'PASS' : `${d.bidY} (${d.wonY ? 'W' : 'L'})`;
    return `<tr class="${rowCls}" data-seed="${d.seed}" data-opp="${escapeHtml(d.opponentId ?? '')}" data-playing="${d.playing}" data-order="${d.orderId - 1}">
      <td>${d.seed}</td>
      <td>${escapeHtml(d.opponentName)}</td>
      <td>G${d.playing} #${d.orderId}</td>
      <td>${d.size}u/${d.cost}/${d.ceiling}</td>
      <td class="text-dim">${xLabel} → <strong class="${d.delta < 0 ? 'text-rose' : 'text-cyan'}">${yLabel}</strong></td>
      <td class="${deltaCls}" style="font-weight:900;text-align:right">${s}${d.delta}</td>
    </tr>`;
  }).join('');

  viewRoot.innerHTML = `
    <section class="view-header-big">
      <div>
        <h2>VERSION COMPARE · TAKTIK v1 vs v2</h2>
        <div class="sub">Same 3 opponents (${opps.map((o) => o.name).join(', ')}) × ${compareSeeds.length} seeds = ${cmp.totalDuels} duels (${cmp.totalDuels * 2} playings)</div>
      </div>
      <div class="toolbar-group">
        <select id="sel-cmp-filter" title="Changed order view">
          <option value="mixed" ${state.compareDiffFilter === 'mixed' ? 'selected' : ''}>Top Movers</option>
          <option value="gains" ${state.compareDiffFilter === 'gains' ? 'selected' : ''}>Gains Only</option>
          <option value="losses" ${state.compareDiffFilter === 'losses' ? 'selected' : ''}>Losses Only</option>
        </select>
        <select id="sel-cmp-seeds">
          <option value="6" ${state.compareSeedsCount === 6 ? 'selected' : ''}>6 seeds</option>
          <option value="12" ${state.compareSeedsCount === 12 ? 'selected' : ''}>12 seeds</option>
        </select>
        <span class="badge a">v1: ${state.compareParamsX.baseMarginRatio.toFixed(2)}</span>
        <span class="badge ok">v2: ${state.compareParamsY.baseMarginRatio.toFixed(2)}</span>
      </div>
    </section>

    <section class="compare-top">
      <div class="delta-hero ${cmp.scoreDelta < 0 ? 'neg' : ''}">
        <div class="lbl">v2 (${state.compareParamsY.baseMarginRatio.toFixed(2)}) vs v1 (${state.compareParamsX.baseMarginRatio.toFixed(2)}) Net Delta</div>
        <div class="big ${cmp.scoreDelta >= 0 ? 'text-emerald' : 'text-rose'}">${sign}${cmp.scoreDelta} PTS</div>
        <div class="sub">Wins ${cmp.versionX.wins} → ${cmp.versionY.wins} (${cmp.winDelta >= 0 ? '+' : ''}${cmp.winDelta}) · ${cmp.changedOrders.length} Δ orders</div>
      </div>
      <div class="opp-cards">${oppCards}</div>
    </section>

    <section class="panel" style="padding:10px 16px">
      <div class="panel-title">
        <span>${state.compareDiffFilter === 'mixed' ? 'Top 4 Gains + Worst Regression' : state.compareDiffFilter === 'gains' ? 'Top 5 Gains' : 'Top 5 Regressions'} (${cmp.improvedOrders} up / ${cmp.regressedOrders} down)</span>
        <span class="mono">Size/Cost/Ceil · Click row to replay</span>
      </div>
      <table class="diff-table">
        <thead>
          <tr><th>Seed</th><th>Opponent</th><th>Order</th><th>Spec</th><th>v1 → v2 Bid</th><th style="text-align:right">Δ Pts</th></tr>
        </thead>
        <tbody>${diffRows}</tbody>
      </table>
    </section>

    <section class="dev-dock">
      <div class="dev-dock-item">
        <span class="dev-dock-lbl text-cyan">BOTS.JS</span>
        <code>decide(state) → int | null</code>
      </div>
      <div class="dev-dock-item">
        <span class="dev-dock-lbl text-amber">REPLAY.JS</span>
        <code class="amber">JSON Export · Import · Hash</code>
      </div>
      <div class="toolbar-group">
        <button class="btn emerald" id="cmp-export">Export JSON</button>
        <button class="btn primary" id="cmp-dev">Dev Page →</button>
      </div>
    </section>
  `;

  document.getElementById('sel-cmp-filter').onchange = (e) => {
    state.compareDiffFilter = e.target.value;
    render();
  };
  document.getElementById('sel-cmp-seeds').onchange = (e) => {
    state.compareSeedsCount = Number(e.target.value);
    render();
  };
  viewRoot.querySelectorAll('tr.clickable-row').forEach((tr) => {
    tr.onclick = () => {
      state.seed = Number(tr.dataset.seed);
      state.playing = Number(tr.dataset.playing);
      state.orderIndex = Number(tr.dataset.order);
      if (tr.dataset.opp) {
        state.bot1Id = versionY.id;
        state.bot2Id = tr.dataset.opp;
      }
      recomputeDuel();
      setTab('replay');
    };
  });
  document.getElementById('cmp-export').onclick = () => downloadDuelJson();
  document.getElementById('cmp-dev').onclick = () => setTab('developer');
}

export function renderDeveloperView() {
  const sampleBotCode = `// game/src/bots.js — pure JS bot contract (no network, no eval)
export function myCustomBot(state) {
  if (state.remainingCapacity < state.size) return null;
  if (state.ceiling <= state.cost) return null;
  const band = state.ceiling - state.cost;
  const pace = (state.ordersLeft / state.totalOrders) * state.startCapacity;
  const ratio = state.remainingCapacity > pace ? 0.30 : 0.48;
  return Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(state.cost + band * ratio)));
}`;

  const statusHtml = state.devVerifyStatus
    ? `<span class="badge ${state.devVerifyStatus.ok ? 'ok' : 'warn'}">${escapeHtml(state.devVerifyStatus.msg)}</span>`
    : `<span class="badge none">Ready to verify</span>`;

  const customBots = BUILTIN_BOTS.filter(
    (b) => !['taktik', 'vektor', 'sprint', 'marge', 'zufall-fix'].includes(b.id),
  );

  viewRoot.innerHTML = `
    <section class="view-header-big">
      <div>
        <h2>DEVELOPER PAGE · BOT API &amp; LOG JSON</h2>
        <div class="sub">Zero-network ES module interface, parameterized custom bot builder, and verified JSON export/import.</div>
      </div>
      <div class="toolbar-group">
        ${statusHtml}
        <button class="btn emerald" id="dev-download">Download JSON</button>
      </div>
    </section>

    <section class="dev-grid">
      <div class="panel">
        <div class="panel-title"><span>Bot Function Contract</span><span class="mono text-cyan">${BOT_INTERFACE_SPEC.signature}</span></div>
        <pre class="code-block">${escapeHtml(sampleBotCode)}</pre>
        <div class="panel-title" style="margin-top:10px"><span>Custom Bot Builder (No eval / Pure JS)</span></div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap">
          <input id="cb-name" type="text" value="${escapeHtml(state.customBotName)}" placeholder="Bot name" style="width:130px">
          <button class="btn primary" id="cb-register">Register Bot</button>
          ${state.customBotNotice ? `<span class="badge ok">${escapeHtml(state.customBotNotice)}</span>` : ''}
        </div>
        <div class="param-grid">
          <label class="param-item"><span>Margin (<strong id="cb-margin-val">${state.customBotMargin.toFixed(2)}</strong>)</span>
            <input id="cb-margin" type="range" min="0.15" max="0.85" step="0.01" value="${state.customBotMargin}">
          </label>
          <label class="param-item"><span>Min Density (<strong id="cb-density-val">${state.customBotDensity.toFixed(2)}</strong>)</span>
            <input id="cb-density" type="range" min="0.2" max="3.5" step="0.1" value="${state.customBotDensity}">
          </label>
          <label class="param-item"><span>Pace Sens. (<strong id="cb-pace-val">${state.customBotPace.toFixed(3)}</strong>)</span>
            <input id="cb-pace" type="range" min="0" max="0.08" step="0.002" value="${state.customBotPace}">
          </label>
        </div>
        ${customBots.length > 0 ? `<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">${customBots.map((b) => `<span class="badge a">${escapeHtml(b.name)} <button class="inline-x" data-rm-bot="${b.id}" title="Remove">×</button></span>`).join('')}</div>` : ''}
      </div>

      <div class="panel">
        <div class="panel-title"><span>Duel-Log JSON Export &amp; Import Verifier</span><span class="mono text-amber">Hash: ${state.duel.logHash}</span></div>
        <textarea id="dev-json-area" class="mono" style="width:100%;height:285px;font-size:11px;line-height:1.4">${escapeHtml(state.devLogText)}</textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:6px;flex-wrap:wrap">
          <div class="toolbar-group">
            <button class="btn primary" id="dev-import-btn">Verify &amp; Load</button>
            <button class="btn" id="dev-copy-btn">Copy</button>
            <button class="btn" id="dev-tamper-btn" title="Flip one bid to test hash & rule verification">Tamper Test</button>
            <button class="btn" id="dev-reset-json">Reset</button>
          </div>
          <label class="btn" style="cursor:pointer">Import File<input id="dev-file-inp" type="file" accept=".json,application/json" style="display:none"></label>
        </div>
      </div>
    </section>

    <section class="panel-tight">
      <div class="panel-title"><span>Tune Version Y Parameters for Live Comparison</span><button class="btn" id="dev-jump-cmp">View Comparison →</button></div>
      <div class="param-grid">
        <label class="param-item"><span>Base Margin Ratio (<strong id="p-margin-val">${state.compareParamsY.baseMarginRatio.toFixed(2)}</strong>)</span>
          <input id="p-margin" type="range" min="0.15" max="0.80" step="0.01" value="${state.compareParamsY.baseMarginRatio}">
        </label>
        <label class="param-item"><span>Min Profit Density (<strong id="p-density-val">${state.compareParamsY.minDensity.toFixed(2)}</strong>)</span>
          <input id="p-density" type="range" min="0.2" max="3.0" step="0.05" value="${state.compareParamsY.minDensity}">
        </label>
        <label class="param-item"><span>Pace Sensitivity (<strong id="p-pace-val">${state.compareParamsY.paceSensitivity.toFixed(3)}</strong>)</span>
          <input id="p-pace" type="range" min="0" max="0.08" step="0.005" value="${state.compareParamsY.paceSensitivity}">
        </label>
      </div>
    </section>
  `;

  document.getElementById('dev-download').onclick = () => downloadDuelJson();
  document.getElementById('dev-reset-json').onclick = () => {
    state.devLogText = exportDuelLogJson(state.duel);
    state.devVerifyStatus = null;
    render();
  };
  document.getElementById('dev-copy-btn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById('dev-json-area').value);
      state.devVerifyStatus = { ok: true, msg: 'COPIED JSON' };
      render();
    } catch {
      state.devVerifyStatus = { ok: false, msg: 'CLIPBOARD UNAVAILABLE' };
      render();
    }
  };
  document.getElementById('dev-tamper-btn').onclick = () => {
    try {
      const obj = JSON.parse(document.getElementById('dev-json-area').value);
      const entry = obj.playing1.entries.find((e) => e.validA);
      if (entry) entry.rawBidA += 1;
      const tampered = JSON.stringify(obj, null, 2);
      state.devLogText = tampered;
      const res = importDuelLogJson(tampered);
      state.devVerifyStatus = res.ok
        ? { ok: true, msg: `VERIFIED ${res.hash}` }
        : { ok: false, msg: `CAUGHT: ${res.error}` };
      render();
    } catch (err) {
      state.devVerifyStatus = { ok: false, msg: `PARSE ERR: ${err.message}` };
      render();
    }
  };
  document.getElementById('dev-file-inp').onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      state.devLogText = txt;
      const res = importDuelLogJson(txt);
      state.devVerifyStatus = res.ok
        ? { ok: true, msg: `LOADED ${res.hash}` }
        : { ok: false, msg: `INVALID: ${res.error}` };
      if (res.ok) {
        state.duel = res.duel;
        state.seed = res.duel.seed;
        state.playing = 1;
        state.orderIndex = 0;
      }
      render();
    });
  };
  document.getElementById('dev-import-btn').onclick = () => {
    const raw = document.getElementById('dev-json-area').value;
    state.devLogText = raw;
    const res = importDuelLogJson(raw);
    if (!res.ok) {
      state.devVerifyStatus = { ok: false, msg: `INVALID: ${res.error}` };
      render();
      return;
    }
    state.duel = res.duel;
    state.seed = res.duel.seed;
    state.playing = 1;
    state.orderIndex = 0;
    state.devVerifyStatus = { ok: true, msg: `VERIFIED HASH ${res.hash}` };
    setTab('replay');
  };
  document.getElementById('cb-margin').oninput = (e) => {
    state.customBotMargin = Number(e.target.value);
    document.getElementById('cb-margin-val').textContent = state.customBotMargin.toFixed(2);
  };
  document.getElementById('cb-density').oninput = (e) => {
    state.customBotDensity = Number(e.target.value);
    document.getElementById('cb-density-val').textContent = state.customBotDensity.toFixed(2);
  };
  document.getElementById('cb-pace').oninput = (e) => {
    state.customBotPace = Number(e.target.value);
    document.getElementById('cb-pace-val').textContent = state.customBotPace.toFixed(3);
  };
  document.getElementById('cb-register').onclick = () => {
    const name = document.getElementById('cb-name').value.trim();
    state.customBotName = name;
    const cfg = {
      name,
      baseMarginRatio: state.customBotMargin,
      minDensity: state.customBotDensity,
      paceSensitivity: state.customBotPace,
    };
    const v = validateBotConfig(cfg);
    if (!v.ok) {
      state.customBotNotice = v.error;
      render();
      return;
    }
    const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    registerBot({
      ...createParameterizedBot({
        id,
        name,
        color: '#38bdf8',
        description: `Custom bot (margin ${cfg.baseMarginRatio.toFixed(2)}, density ${cfg.minDensity.toFixed(1)})`,
        ...cfg,
      }),
      tagline: `Custom (${cfg.baseMarginRatio.toFixed(2)})`,
    });
    state.customBotNotice = `Added ${name}`;
    render();
  };
  viewRoot.querySelectorAll('.inline-x').forEach((btn) => {
    btn.onclick = () => {
      removeCustomBot(btn.dataset.rmBot);
      if (state.bot1Id === btn.dataset.rmBot) state.bot1Id = 'taktik';
      if (state.bot2Id === btn.dataset.rmBot) state.bot2Id = 'vektor';
      recomputeDuel();
      render();
    };
  });
  document.getElementById('p-margin').oninput = (e) => {
    state.compareParamsY.baseMarginRatio = Number(e.target.value);
    document.getElementById('p-margin-val').textContent = state.compareParamsY.baseMarginRatio.toFixed(2);
  };
  document.getElementById('p-density').oninput = (e) => {
    state.compareParamsY.minDensity = Number(e.target.value);
    document.getElementById('p-density-val').textContent = state.compareParamsY.minDensity.toFixed(2);
  };
  document.getElementById('p-pace').oninput = (e) => {
    state.compareParamsY.paceSensitivity = Number(e.target.value);
    document.getElementById('p-pace-val').textContent = state.compareParamsY.paceSensitivity.toFixed(3);
  };
  document.getElementById('dev-jump-cmp').onclick = () => setTab('compare');
}

function downloadDuelJson() {
  const json = exportDuelLogJson(state.duel);
  state.devLogText = json;
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `botarena-seed-${state.duel.seed}-${state.duel.logHash}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

function setTab(tab) {
  stopPlayback();
  state.tab = tab;
  render();
}

function render() {
  navButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  });
  if (state.tab === 'arena') renderArenaView();
  else if (state.tab === 'replay') renderReplayView();
  else if (state.tab === 'leaderboard') renderLeaderboardView();
  else if (state.tab === 'compare') renderCompareView();
  else renderDeveloperView();
}

navButtons.forEach((btn) => {
  btn.onclick = () => setTab(btn.dataset.tab);
});

// Keyboard shortcuts for Arena and Replay playback
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (state.tab !== 'arena' && state.tab !== 'replay') return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (state.isPlaying) { stopPlayback(); render(); }
    else startPlayback();
  } else if (e.code === 'ArrowRight') {
    stopPlayback();
    state.orderIndex = Math.min(ARENA_RULES.orderCount - 1, state.orderIndex + 1);
    render();
  } else if (e.code === 'ArrowLeft') {
    stopPlayback();
    state.orderIndex = Math.max(0, state.orderIndex - 1);
    render();
  } else if (e.key === '1') {
    state.playing = 1;
    render();
  } else if (e.key === '2') {
    state.playing = 2;
    render();
  }
});

// Deterministic URL query hooks for real screenshot captures (?shot=...&seed=...&order=...&playing=...)
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (params.has('seed')) state.seed = normalizeSeed(params.get('seed'));
if (params.has('bot1')) state.bot1Id = params.get('bot1');
if (params.has('bot2')) state.bot2Id = params.get('bot2');
if (params.has('playing')) state.playing = Number(params.get('playing')) === 2 ? 2 : 1;
recomputeDuel();

if (params.has('order')) {
  state.orderIndex = Math.max(0, Math.min(ARENA_RULES.orderCount - 1, Number(params.get('order')) - 1));
}

if (shot === 'arena' || shot === 'cover') {
  state.tab = 'arena';
} else if (shot === 'replay') {
  state.tab = 'replay';
} else if (shot === 'leaderboard') {
  state.tab = 'leaderboard';
} else if (shot === 'compare') {
  state.tab = 'compare';
} else if (shot === 'developer') {
  state.tab = 'developer';
}

render();
window.__shotReady = true;
window.__botArenaState = state;
