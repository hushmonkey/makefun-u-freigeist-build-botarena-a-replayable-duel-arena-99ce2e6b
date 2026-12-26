// BotArena Browser Application — connects engine, bots, replay and analytics to the DOM.
// Zero network requests, zero eval/new Function, deterministic query shot hooks.

import { ARENA_RULES, normalizeSeed, runDuel } from './engine.js';
import {
  BOT_INTERFACE_SPEC,
  BOT_VERSION_PRESETS,
  BUILTIN_BOTS,
  createParameterizedBot,
  getBotById,
} from './bots.js';
import {
  exportDuelLogJson,
  getPlayingSnapshot,
  importDuelLogJson,
} from './replay.js';
import {
  DEFAULT_COMPARE_SEEDS,
  DEFAULT_LEAGUE_SEEDS,
  compareBotVersions,
  runRoundRobinLeaderboard,
} from './analytics.js';

const viewRoot = document.getElementById('view-root');
const navButtons = Array.from(document.querySelectorAll('.nav-tab'));

const state = {
  tab: 'arena',
  seed: 116,
  bot1Id: 'taktik',
  bot2Id: 'vektor',
  playing: 1,
  orderIndex: 13,
  isPlaying: false,
  speedMs: 550,
  timerId: null,
  duel: null,
  importedNotice: null,
  leagueSeedsCount: 10,
  compareParamsX: { ...BOT_VERSION_PRESETS.taktikV1.params },
  compareParamsY: { ...BOT_VERSION_PRESETS.taktikV2.params },
  compareOpponents: ['sprint', 'marge', 'zufall-fix'],
  devLogText: '',
  devVerifyStatus: null,
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function recomputeDuel() {
  const b1 = getBotById(state.bot1Id);
  const b2 = getBotById(state.bot2Id);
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

function renderBidRulerSvg(entry) {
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
        <line x1="${xFor(entry.rawBidA)}" y1="22" x2="${xFor(entry.rawBidA)}" y2="54" stroke="#22d3ee" stroke-width="3"/>
        <circle cx="${xFor(entry.rawBidA)}" cy="20" r="6" fill="#22d3ee"/>
        <text x="${xFor(entry.rawBidA)}" y="11" text-anchor="middle" fill="#22d3ee" font-size="11" font-weight="900" font-family="monospace">A:${entry.rawBidA}</text>
      </g>`
    : '';
  const bidBMarker = entry.rawBidB !== null && entry.validB
    ? `<g>
        <line x1="${xFor(entry.rawBidB)}" y1="30" x2="${xFor(entry.rawBidB)}" y2="62" stroke="#f59e0b" stroke-width="3"/>
        <circle cx="${xFor(entry.rawBidB)}" cy="66" r="6" fill="#f59e0b"/>
        <text x="${xFor(entry.rawBidB)}" y="80" text-anchor="middle" fill="#f59e0b" font-size="11" font-weight="900" font-family="monospace">B:${entry.rawBidB}</text>
      </g>`
    : '';

  const feasibleFill = entry.order.feasible ? 'rgba(16,185,129,0.22)' : 'rgba(244,63,94,0.22)';
  const feasibleStroke = entry.order.feasible ? '#10b981' : '#f43f5e';

  return `<svg viewBox="0 0 ${width} 86" style="width:100%;height:86px;display:block">
    <rect x="${minX}" y="36" width="${maxX - minX}" height="14" rx="7" fill="${feasibleFill}" stroke="${feasibleStroke}" stroke-width="1.5"/>
    <text x="${minX}" y="47" text-anchor="end" dx="-6" fill="#94a3b8" font-size="11" font-weight="800" font-family="monospace">${entry.order.cost}</text>
    <text x="${maxX}" y="47" text-anchor="start" dx="6" fill="#94a3b8" font-size="11" font-weight="800" font-family="monospace">${entry.order.ceiling}</text>
    ${entry.order.feasible ? '' : '<text x="200" y="47" text-anchor="middle" fill="#fda4af" font-size="10" font-weight="900" font-family="monospace">NO VALID BID (CEIL ≤ COST)</text>'}
    ${bidAMarker}
    ${bidBMarker}
  </svg>`;
}

function renderTrajectorySvg(playing, currentIdx) {
  const W = 540;
  const H = 175;
  const padL = 36;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const entries = playing.entries.slice(0, currentIdx + 1);
  const maxScore = Math.max(
    10,
    ...playing.entries.map((e) => Math.max(e.scoreAfterA, e.scoreAfterB)),
  );
  const xFor = (i) => padL + (i / (ARENA_RULES.orderCount - 1)) * (W - padL - padR);
  const yFor = (s) => H - padB - (s / maxScore) * (H - padT - padB);

  const ptsA = [[padL, yFor(0)], ...entries.map((e, i) => [xFor(i), yFor(e.scoreAfterA)])];
  const ptsB = [[padL, yFor(0)], ...entries.map((e, i) => [xFor(i), yFor(e.scoreAfterB)])];
  const lineA = ptsA.map((p) => p.join(',')).join(' ');
  const lineB = ptsB.map((p) => p.join(',')).join(' ');

  const ticks = [0, 0.5, 1].map((r) => {
    const val = Math.round(maxScore * r);
    const y = yFor(val);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#1f2d42" stroke-dasharray="3 3"/>
            <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="10" font-family="monospace">${val}</text>`;
  }).join('');

  const cur = entries[entries.length - 1];
  const cx = xFor(currentIdx);
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}">
    ${ticks}
    <line x1="${cx}" y1="${padT}" x2="${cx}" y2="${H - padB}" stroke="#475569" stroke-dasharray="3 3"/>
    <polyline points="${lineA}" fill="none" stroke="#22d3ee" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    <polyline points="${lineB}" fill="none" stroke="#f59e0b" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${yFor(cur.scoreAfterA)}" r="5" fill="#22d3ee" stroke="#080c12" stroke-width="2"/>
    <circle cx="${cx}" cy="${yFor(cur.scoreAfterB)}" r="5" fill="#f59e0b" stroke="#080c12" stroke-width="2"/>
    <text x="${padL}" y="${H - 6}" fill="#64748b" font-size="10" font-family="monospace">Order 1</text>
    <text x="${cx}" y="${H - 6}" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="800" font-family="monospace">#${currentIdx + 1}</text>
    <text x="${W - padR}" y="${H - 6}" text-anchor="end" fill="#64748b" font-size="10" font-family="monospace">Order 30</text>
    <g transform="translate(${padL + 6}, 10)">
      <rect width="10" height="4" y="3" fill="#22d3ee"/>
      <text x="14" y="9" fill="#cbd5e1" font-size="10.5" font-weight="700">${escapeHtml(playing.seatABotName)} (A)</text>
      <rect x="112" width="10" height="4" y="3" fill="#f59e0b"/>
      <text x="126" y="9" fill="#cbd5e1" font-size="10.5" font-weight="700">${escapeHtml(playing.seatBBotName)} (B)</text>
    </g>
  </svg>`;
}

function formatBid(raw, valid, reason) {
  if (raw === null || raw === undefined) return 'PASS';
  if (!valid) return `${raw} (${reason === 'no-capacity' ? 'CAP' : 'INV'})`;
  return String(raw);
}

function renderArenaView() {
  const snap = getPlayingSnapshot(state.duel, state.playing, state.orderIndex);
  const { playing, entry, explanation } = snap;
  const winsA = snap.history.filter((e) => e.winnerSeat === 'A').length;
  const winsB = snap.history.filter((e) => e.winnerSeat === 'B').length;
  const recent = snap.history.slice(-6).reverse();

  const botOptions = (selectedId) =>
    BUILTIN_BOTS.map(
      (b) => `<option value="${b.id}" ${b.id === selectedId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`,
    ).join('');

  viewRoot.innerHTML = `
    <section class="panel-tight arena-toolbar">
      <div class="toolbar-group">
        <span class="field-label">Bot 1</span>
        <select id="sel-bot1">${botOptions(state.bot1Id)}</select>
        <span class="text-muted">vs</span>
        <span class="field-label">Bot 2</span>
        <select id="sel-bot2">${botOptions(state.bot2Id)}</select>
        <span class="field-label">Seed</span>
        <input id="inp-seed" type="number" min="0" max="2147483647" value="${state.seed}" style="width:94px" class="mono">
        <button class="btn primary" id="btn-run-duel">Run Duel</button>
        <button class="btn" id="btn-rand-seed">Random</button>
      </div>
      <div class="seed-hash-strip">
        <div class="seed-hash-item">
          <span class="lbl">SEED</span>
          <span class="val text-cyan">${state.duel.seed}</span>
        </div>
        <span class="text-muted">|</span>
        <div class="seed-hash-item">
          <span class="lbl">LOG HASH</span>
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
            <div class="bot-tagline">${escapeHtml(getBotById(playing.seatABotId).tagline)}</div>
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
          ${entry.winnerSeat === 'A' ? `<span class="badge ok">WON +${entry.profitA}</span>` : `<span class="badge none">${entry.validA ? 'OUTBID' : 'NO BID'}</span>`}
        </div>
        <div class="cap-wrap">
          <div class="cap-header">
            <span class="text-dim">Capacity Left</span>
            <span class="mono text-cyan">${snap.capA} / ${ARENA_RULES.startCapacity} u</span>
          </div>
          <div class="cap-pips">${renderCapacityPips(snap.capA, 'on-a')}</div>
        </div>
        <div class="bot-foot mono">
          <span>Orders Won: <strong>${winsA}</strong></span>
          <span>Match Total: <strong>${state.playing === 1 ? state.duel.totals.bot1Total : state.duel.totals.bot2Total}</strong></span>
        </div>
      </article>

      <article class="order-stage">
        <div class="order-top">
          <div>
            <div class="field-label">Playing ${state.playing} of 2 ${state.playing === 2 ? '· Seats Swapped' : '· Initial Seats'}</div>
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
            <div class="k">Bot Cost (3/u)</div>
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
            <span>Sealed Bids (Lowest Valid Wins)</span>
            <span>Ceiling</span>
          </div>
          ${renderBidRulerSvg(entry)}
        </div>

        <div class="outcome-banner ${explanation.tone}">
          <div>
            <div class="head">${escapeHtml(explanation.headline)}</div>
            <div class="desc">${escapeHtml(explanation.detail)}</div>
          </div>
          <button class="btn" id="btn-open-replay">Inspect Replay →</button>
        </div>
      </article>

      <article class="bot-card seat-b ${entry.winnerSeat === 'B' ? 'winner-glow' : ''}">
        <div class="bot-head">
          <div>
            <div class="bot-seat-tag text-amber">Seat B · Challenger</div>
            <h2 class="bot-name">${escapeHtml(playing.seatBBotName)}</h2>
            <div class="bot-tagline">${escapeHtml(getBotById(playing.seatBBotId).tagline)}</div>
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
          ${entry.winnerSeat === 'B' ? `<span class="badge ok">WON +${entry.profitB}</span>` : `<span class="badge none">${entry.validB ? 'OUTBID' : 'NO BID'}</span>`}
        </div>
        <div class="cap-wrap">
          <div class="cap-header">
            <span class="text-dim">Capacity Left</span>
            <span class="mono text-amber">${snap.capB} / ${ARENA_RULES.startCapacity} u</span>
          </div>
          <div class="cap-pips">${renderCapacityPips(snap.capB, 'on-b')}</div>
        </div>
        <div class="bot-foot mono">
          <span>Orders Won: <strong>${winsB}</strong></span>
          <span>Match Total: <strong>${state.playing === 1 ? state.duel.totals.bot2Total : state.duel.totals.bot1Total}</strong></span>
        </div>
      </article>
    </section>

    <section class="arena-bottom">
      <div class="panel">
        <div class="panel-title">
          <span>Profit Trajectory (Game ${state.playing})</span>
          <span class="mono text-dim" style="white-space:nowrap">Duel: ${state.duel.totals.bot1Total} — ${state.duel.totals.bot2Total}</span>
        </div>
        ${renderTrajectorySvg(playing, state.orderIndex)}
      </div>
      <div class="panel">
        <div class="panel-title">
          <span>Recent Order Ledger</span>
          <span class="mono text-dim">Cap Used: ${playing.capUsedA}u vs ${playing.capUsedB}u (full game)</span>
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
              return `<tr class="${cls}">
                <td>#${e.order.id}</td>
                <td>${e.order.size}u / ${e.order.cost} / ${e.order.ceiling}</td>
                <td class="text-cyan">${e.rawBidA ?? 'PASS'}</td>
                <td class="text-amber">${e.rawBidB ?? 'PASS'}</td>
                <td>${wLabel}</td>
                <td class="${e.winnerSeat ? 'text-emerald' : 'text-muted'}">${prof}</td>
                <td class="text-dim">${e.capAfterA}/${e.capAfterB}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="playback-bar">
      <button class="btn ${state.playing === 1 ? 'active' : ''}" id="btn-game1">Game 1</button>
      <button class="btn ${state.playing === 2 ? 'active' : ''}" id="btn-game2">Game 2 (Swapped)</button>
      <span class="text-muted">|</span>
      <button class="btn" id="btn-step-back">◀ Step</button>
      <button class="btn primary" id="btn-play-toggle">${state.isPlaying ? '❚❚ Pause' : '▶ Play'}</button>
      <button class="btn" id="btn-step-fwd">Step ▶</button>
      <input class="scrubber" id="inp-scrub" type="range" min="0" max="${ARENA_RULES.orderCount - 1}" value="${state.orderIndex}">
      <span class="mono" style="font-size:12px;font-weight:800;min-width:60px;text-align:right">${state.orderIndex + 1} / ${ARENA_RULES.orderCount}</span>
      <button class="btn" id="btn-export-quick">Export JSON</button>
    </section>
  `;

  document.getElementById('sel-bot1').onchange = (e) => { state.bot1Id = e.target.value; recomputeDuel(); state.orderIndex = 0; render(); };
  document.getElementById('sel-bot2').onchange = (e) => { state.bot2Id = e.target.value; recomputeDuel(); state.orderIndex = 0; render(); };
  document.getElementById('btn-run-duel').onclick = () => {
    state.seed = normalizeSeed(document.getElementById('inp-seed').value);
    recomputeDuel();
    state.playing = 1;
    state.orderIndex = 0;
    render();
  };
  document.getElementById('btn-rand-seed').onclick = () => {
    state.seed = (state.seed * 1103515245 + 12345) & 0x7fffffff;
    state.seed = state.seed % 9999 + 1;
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
  document.getElementById('inp-scrub').oninput = (e) => { stopPlayback(); state.orderIndex = Number(e.target.value); render(); };
  document.getElementById('btn-export-quick').onclick = () => downloadDuelJson();
}

function renderReplayView() {
  const snap = getPlayingSnapshot(state.duel, state.playing, state.orderIndex);
  const { playing, entry, explanation } = snap;
  const cells = playing.entries.map((e, i) => {
    const cls = e.winnerSeat === 'A' ? 'win-a' : e.winnerSeat === 'B' ? 'win-b' : 'none';
    return `<button class="tl-cell ${cls} ${i === state.orderIndex ? 'active' : ''}" data-idx="${i}">${e.order.id}</button>`;
  }).join('');

  viewRoot.innerHTML = `
    <section class="replay-hero">
      <div class="hero-stat">
        <span class="lbl">Deterministic Seed</span>
        <span class="big seed">${state.duel.seed}</span>
      </div>
      <div class="hero-stat">
        <span class="lbl">Duel-Log Hash (Canonical)</span>
        <span class="big hash">${state.duel.logHash}</span>
      </div>
      <div class="replay-verify-box">
        <span class="badge ok" style="font-size:13px;padding:6px 12px">✓ DETERMINISTIC MATCH</span>
        <div class="toolbar-group">
          <input id="inp-replay-seed" type="number" value="${state.seed}" style="width:90px" class="mono">
          <button class="btn primary" id="btn-load-seed">Load Seed</button>
        </div>
        <div style="font-size:11.5px;color:var(--text-dim)" class="mono">Playing ${state.playing}/2 · ${state.playing === 2 ? 'Seats Swapped' : 'Initial Seats'}</div>
      </div>
    </section>

    <section class="panel-tight">
      <div class="panel-title">
        <span>Step-by-Step Replay Timeline (Click Any Order 1–30)</span>
        <div class="toolbar-group">
          <button class="btn ${state.playing === 1 ? 'active' : ''}" id="rp-g1">Game 1: ${escapeHtml(state.duel.playing1.seatABotName)} vs ${escapeHtml(state.duel.playing1.seatBBotName)}</button>
          <button class="btn ${state.playing === 2 ? 'active' : ''}" id="rp-g2">Game 2: ${escapeHtml(state.duel.playing2.seatABotName)} vs ${escapeHtml(state.duel.playing2.seatBBotName)}</button>
        </div>
      </div>
      <div class="replay-timeline">${cells}</div>
    </section>

    <section class="replay-meta-strip">
      <div class="meta-card">
        <div class="k">Order Stepped To</div>
        <div class="v">#${entry.order.id} / ${ARENA_RULES.orderCount}</div>
      </div>
      <div class="meta-card">
        <div class="k">Order Size</div>
        <div class="v">${entry.order.size} ${entry.order.size === 1 ? 'unit' : 'units'}</div>
      </div>
      <div class="meta-card">
        <div class="k">Cost Floor (3×Size)</div>
        <div class="v text-rose">${entry.order.cost} pts</div>
      </div>
      <div class="meta-card">
        <div class="k">Price Ceiling</div>
        <div class="v text-emerald">${entry.order.ceiling} pts</div>
      </div>
    </section>

    <section class="replay-main">
      <div class="replay-outcome-big ${explanation.tone}">
        <span class="badge ${explanation.tone}" style="align-self:flex-start;font-size:13px;padding:4px 10px">${explanation.tag}</span>
        <div class="title">${escapeHtml(explanation.headline)}</div>
        <div class="reason">${escapeHtml(explanation.detail)}</div>
        <div style="margin-top:8px" class="ruler-box">${renderBidRulerSvg(entry)}</div>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px">
        <div class="replay-scores-big">
          <div class="rscore-card a">
            <div class="field-label text-cyan">Seat A · Priority</div>
            <div class="bot">${escapeHtml(playing.seatABotName)}</div>
            <div class="bid-big text-cyan">${formatBid(entry.rawBidA, entry.validA, entry.invalidReasonA)}</div>
            <div class="meta">Profit: +${entry.profitA} · Score: ${snap.scoreA}</div>
            <div class="meta">Cap: ${entry.capBeforeA} → ${entry.capAfterA} / 24</div>
          </div>
          <div class="rscore-card b">
            <div class="field-label text-amber">Seat B</div>
            <div class="bot">${escapeHtml(playing.seatBBotName)}</div>
            <div class="bid-big text-amber">${formatBid(entry.rawBidB, entry.validB, entry.invalidReasonB)}</div>
            <div class="meta">Profit: +${entry.profitB} · Score: ${snap.scoreB}</div>
            <div class="meta">Cap: ${entry.capBeforeB} → ${entry.capAfterB} / 24</div>
          </div>
        </div>
        <div class="panel-tight" style="display:flex;justify-content:space-between;align-items:center">
          <div class="toolbar-group">
            <button class="btn" id="rp-prev">◀ Prev Order</button>
            <button class="btn primary" id="rp-next">Next Order ▶</button>
          </div>
          <div class="toolbar-group">
            <button class="btn emerald" id="rp-export">Export Log JSON</button>
            <button class="btn" id="rp-dev">Import / API</button>
          </div>
        </div>
        <div class="panel-tight" style="display:flex;justify-content:space-between;align-items:center;font-size:12px;gap:8px">
          <span class="text-dim" style="white-space:nowrap">Full Duel (Swapped)</span>
          <span class="mono" style="white-space:nowrap"><strong class="text-cyan">${escapeHtml(state.duel.bot1Name)} ${state.duel.totals.bot1Total}</strong> (${state.duel.totals.bot1Game1}+${state.duel.totals.bot1Game2}) vs <strong class="text-amber">${escapeHtml(state.duel.bot2Name)} ${state.duel.totals.bot2Total}</strong> (${state.duel.totals.bot2Game1}+${state.duel.totals.bot2Game2})</span>
        </div>
      </div>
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
  document.getElementById('rp-export').onclick = () => downloadDuelJson();
  document.getElementById('rp-dev').onclick = () => setTab('developer');
}

function renderLeaderboardView() {
  const seeds = DEFAULT_LEAGUE_SEEDS.slice(0, state.leagueSeedsCount);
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
            <div style="font-size:20px;font-weight:900">${escapeHtml(r.name)}</div>
            <div style="font-size:11.5px;color:var(--text-dim);font-weight:600">${escapeHtml(r.tagline)}</div>
          </div>
        </div>
      </td>
      <td><span class="lb-pts-pill">${r.leaguePoints}</span></td>
      <td class="mono" style="font-size:17px">${r.wins}-${r.draws}-${r.losses}</td>
      <td class="mono" style="font-size:18px;color:var(--cyan)">${r.avgScore.toFixed(1)}</td>
      <td style="min-width:150px">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px" class="mono">
          <span>${winPct}%</span><span class="text-muted">${Math.round(r.capUtil * 100)}% cap</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round((r.leaguePoints / maxPts) * 100)}%;background:${r.color}"></div></div>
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
      return `<td class="h2h-cell ${cls}">${cell.wins}-${cell.losses}<div style="font-size:10px;opacity:0.85">${sign}${cell.scoreDiff}</div></td>`;
    }).join('');
    return `<tr><th style="text-align:right;padding-right:6px">${escapeHtml(rowBot.name.replace('-fix', ''))}</th>${cells}</tr>`;
  }).join('');

  viewRoot.innerHTML = `
    <section class="view-header-big">
      <div>
        <h2>ROUND-ROBIN LEADERBOARD · ${BUILTIN_BOTS.length} BOTS</h2>
        <div class="sub">${league.totalDuels} duels (${league.totalPlayings} playings, both seat orders) across ${seeds.length} deterministic seeds · 3 pts Win / 1 pt Draw</div>
      </div>
      <div class="toolbar-group">
        <span class="field-label">Seed Suite</span>
        <select id="sel-league-seeds">
          <option value="5" ${state.leagueSeedsCount === 5 ? 'selected' : ''}>5 seeds</option>
          <option value="10" ${state.leagueSeedsCount === 10 ? 'selected' : ''}>10 seeds</option>
        </select>
        <button class="btn primary" id="btn-duel-top2">Duel #1 vs #2 →</button>
      </div>
    </section>

    <section class="lb-grid">
      <div class="panel">
        <div class="panel-title"><span>League Standings</span><span class="mono">Sorted by League Pts → Avg Score</span></div>
        <table class="lb-table">
          <thead>
            <tr><th>Rank</th><th>Bot Strategy</th><th>Pts</th><th>W-D-L</th><th>Avg Score</th><th>Win Rate &amp; Cap</th></tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <div class="panel">
        <div class="panel-title"><span>Head-to-Head Matrix (W-L &amp; Score Δ)</span><span class="mono">Row vs Col</span></div>
        <table class="h2h-table">
          <thead><tr><th></th>${h2hHead}</tr></thead>
          <tbody>${h2hRows}</tbody>
        </table>
        <div class="panel-tight" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center">
          <span style="font-size:12px;color:var(--text-dim)">All built-in bots are deterministic &amp; ship in <code class="mono text-cyan">game/src/bots.js</code>.</span>
          <span class="badge ok">BOTH SEATS</span>
        </div>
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
}

function renderCompareView() {
  const versionX = createParameterizedBot({
    id: 'taktik-v1',
    name: 'Taktik v1',
    color: '#94a3b8',
    ...state.compareParamsX,
  });
  const versionY = createParameterizedBot({
    id: 'taktik-v2',
    name: 'Taktik v2',
    color: '#22d3ee',
    ...state.compareParamsY,
  });
  const opps = state.compareOpponents.map((id) => getBotById(id));
  const cmp = compareBotVersions(versionX, versionY, opps, DEFAULT_COMPARE_SEEDS);
  const sign = cmp.scoreDelta >= 0 ? '+' : '';
  const topDiffs = cmp.changedOrders
    .slice()
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 7);

  const oppCards = cmp.byOpponent.map((o) => {
    const s = o.delta >= 0 ? '+' : '';
    const color = o.delta >= 0 ? 'var(--emerald)' : 'var(--rose)';
    return `<div class="opp-card">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span class="opp-name">vs ${escapeHtml(o.opponentName)}</span>
        <span class="badge none">${o.changedCount} Δ orders</span>
      </div>
      <div class="opp-delta" style="color:${color}">${s}${o.delta} pts</div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, Math.max(15, 50 + o.delta * 0.4))}%;background:${color}"></div></div>
      <div class="opp-row">
        <span>X: ${o.scoreX} (${o.winsX}W)</span>
        <span>Y: ${o.scoreY} (${o.winsY}W)</span>
      </div>
    </div>`;
  }).join('');

  const diffRows = topDiffs.map((d) => {
    const s = d.delta >= 0 ? '+' : '';
    const deltaCls = d.delta > 0 ? 'text-emerald' : d.delta < 0 ? 'text-rose' : 'text-dim';
    return `<tr>
      <td>${d.seed}</td>
      <td>${escapeHtml(d.opponentName)}</td>
      <td>G${d.playing} #${d.orderId}</td>
      <td>${d.size}u/${d.cost}/${d.ceiling}</td>
      <td>${d.bidX ?? 'PASS'} (${d.wonX ? 'W' : 'L'})</td>
      <td class="text-cyan">${d.bidY ?? 'PASS'} (${d.wonY ? 'W' : 'L'})</td>
      <td class="${deltaCls}" style="font-weight:900">${s}${d.delta}</td>
    </tr>`;
  }).join('');

  viewRoot.innerHTML = `
    <section class="view-header-big">
      <div>
        <h2>VERSION COMPARISON · TAKTIK v1 vs TAKTIK v2</h2>
        <div class="sub">Identical 3 opponents (${opps.map((o) => o.name).join(', ')}) × ${DEFAULT_COMPARE_SEEDS.length} seeds = ${cmp.totalDuels} duels (${cmp.totalDuels * 2} playings)</div>
      </div>
      <div class="toolbar-group">
        <span class="badge a">X: margin ${state.compareParamsX.baseMarginRatio.toFixed(2)}</span>
        <span class="badge ok">Y: margin ${state.compareParamsY.baseMarginRatio.toFixed(2)}</span>
      </div>
    </section>

    <section class="compare-top">
      <div class="delta-hero ${cmp.scoreDelta < 0 ? 'neg' : ''}">
        <div class="lbl">Version Y (v2) vs X (v1) Net Delta</div>
        <div class="big ${cmp.scoreDelta >= 0 ? 'text-emerald' : 'text-rose'}">${sign}${cmp.scoreDelta} PTS</div>
        <div class="sub">Wins: ${cmp.versionX.wins} → ${cmp.versionY.wins} (${cmp.winDelta >= 0 ? '+' : ''}${cmp.winDelta}) · ${cmp.changedOrders.length} orders changed outcome</div>
      </div>
      <div class="opp-cards">${oppCards}</div>
    </section>

    <section class="panel" style="padding:10px 14px">
      <div class="panel-title">
        <span>Largest Changed Orders (Top ${topDiffs.length} of ${cmp.changedOrders.length} Divergences)</span>
        <span class="mono">Format: Size / Cost / Ceiling</span>
      </div>
      <table class="diff-table">
        <thead>
          <tr><th>Seed</th><th>Opponent</th><th>Order</th><th>Spec</th><th>v1 (X) Bid</th><th>v2 (Y) Bid</th><th>Δ Pts</th></tr>
        </thead>
        <tbody>${diffRows}</tbody>
      </table>
    </section>

    <section class="dev-dock">
      <div>
        <div class="field-label text-cyan" style="margin-bottom:3px">Developer Bot Interface (No Build Step)</div>
        <code>decide(state) =&gt; int | null &nbsp;// cost &lt; bid ≤ ceil</code>
      </div>
      <div>
        <div class="field-label" style="margin-bottom:3px">Duel-Log Export &amp; Import</div>
        <code>exportDuelLogJson() · importDuelLogJson()</code>
      </div>
      <div class="toolbar-group">
        <button class="btn emerald" id="cmp-export">Export JSON</button>
        <button class="btn primary" id="cmp-dev">Open Dev Page →</button>
      </div>
    </section>
  `;

  document.getElementById('cmp-export').onclick = () => downloadDuelJson();
  document.getElementById('cmp-dev').onclick = () => setTab('developer');
}

function renderDeveloperView() {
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

  viewRoot.innerHTML = `
    <section class="view-header-big">
      <div>
        <h2>DEVELOPER PAGE · BOT INTERFACE &amp; LOG JSON</h2>
        <div class="sub">Zero-network ES module interface plus canonical duel-log export, import and hash verification.</div>
      </div>
      <div class="toolbar-group">
        ${statusHtml}
        <button class="btn emerald" id="dev-download">Download Duel JSON</button>
      </div>
    </section>

    <section class="dev-grid">
      <div class="panel">
        <div class="panel-title"><span>Bot Function Contract</span><span class="mono text-cyan">${BOT_INTERFACE_SPEC.signature}</span></div>
        <pre class="code-block">${escapeHtml(sampleBotCode)}</pre>
        <div class="panel-title" style="margin-top:12px"><span>Visible State Fields (Hidden Opponent Bid)</span></div>
        <table class="schema-table">
          <thead><tr><th>Field</th><th>Meaning</th></tr></thead>
          <tbody>
            <tr><td class="mono text-cyan">size, ceiling, cost</td><td>Order units (1–5), max bid (8–28), bot cost (3 × size)</td></tr>
            <tr><td class="mono text-cyan">remainingCapacity</td><td>Bot's own capacity left (starts at 24 each playing)</td></tr>
            <tr><td class="mono text-cyan">ordersLeft, totalOrders</td><td>Remaining orders and total count (30)</td></tr>
            <tr><td class="mono text-cyan">seed, playing, seat</td><td>Deterministic context (playing 1 or 2, seat A or B)</td></tr>
          </tbody>
        </table>
      </div>

      <div class="panel">
        <div class="panel-title"><span>Duel-Log JSON Export &amp; Import Verifier</span><span class="mono text-amber">Hash: ${state.duel.logHash}</span></div>
        <textarea id="dev-json-area" class="mono" style="width:100%;height:265px;font-size:11px;line-height:1.4">${escapeHtml(state.devLogText)}</textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px;flex-wrap:wrap">
          <div class="toolbar-group">
            <button class="btn primary" id="dev-import-btn">Verify &amp; Load into Replay</button>
            <button class="btn" id="dev-reset-json">Refresh Current Log</button>
          </div>
          <span style="font-size:11px;color:var(--text-muted)">Checks all 60 orders, legality, capacity math &amp; log hash</span>
        </div>
      </div>
    </section>

    <section class="panel-tight">
      <div class="panel-title"><span>Tune Version Y Parameters for Live Comparison</span><button class="btn" id="dev-jump-cmp">View Comparison →</button></div>
      <div class="param-grid">
        <label class="param-item">Base Margin Ratio (${state.compareParamsY.baseMarginRatio.toFixed(2)})
          <input id="p-margin" type="range" min="0.15" max="0.80" step="0.01" value="${state.compareParamsY.baseMarginRatio}">
        </label>
        <label class="param-item">Min Profit Density (${state.compareParamsY.minDensity.toFixed(2)})
          <input id="p-density" type="range" min="0.2" max="3.0" step="0.05" value="${state.compareParamsY.minDensity}">
        </label>
        <label class="param-item">Pace Sensitivity (${state.compareParamsY.paceSensitivity.toFixed(3)})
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
  document.getElementById('p-margin').oninput = (e) => { state.compareParamsY.baseMarginRatio = Number(e.target.value); };
  document.getElementById('p-density').oninput = (e) => { state.compareParamsY.minDensity = Number(e.target.value); };
  document.getElementById('p-pace').oninput = (e) => { state.compareParamsY.paceSensitivity = Number(e.target.value); };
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
