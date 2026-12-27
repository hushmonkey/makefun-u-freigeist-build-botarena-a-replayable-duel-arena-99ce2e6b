// BotArena Replay, Explanation & Log Export/Import Module.
// Handles deterministic JSON serialization, round-trip verification and causal explanations.

import { ARENA_RULES, computeLogHash, resolveOrder } from './engine.js';

export function exportDuelLogJson(duel) {
  return JSON.stringify(duel, null, 2);
}

export function verifyDuelLog(duelLog) {
  if (!duelLog || typeof duelLog !== 'object') {
    return { ok: false, error: 'Log must be a JSON object.' };
  }
  if (duelLog.schema !== 'botarena/duel-log/v1') {
    return { ok: false, error: `Unsupported schema: ${String(duelLog.schema)}` };
  }
  if (!duelLog.playing1 || !duelLog.playing2) {
    return { ok: false, error: 'Missing playing1 or playing2 arrays.' };
  }
  if (duelLog.playing1.playing !== 1 || duelLog.playing2.playing !== 2) {
    return { ok: false, error: 'Expected playing1=1 and playing2=2.' };
  }
  if (
    duelLog.playing1.seatABotId !== duelLog.playing2.seatBBotId ||
    duelLog.playing1.seatBBotId !== duelLog.playing2.seatABotId
  ) {
    return { ok: false, error: 'Game 2 seats must be swapped relative to Game 1.' };
  }
  const checkPlaying = (playing, label) => {
    if (!Array.isArray(playing.entries) || playing.entries.length !== ARENA_RULES.orderCount) {
      return `${label} must contain exactly ${ARENA_RULES.orderCount} orders.`;
    }
    let capA = ARENA_RULES.startCapacity;
    let capB = ARENA_RULES.startCapacity;
    let scoreA = 0;
    let scoreB = 0;
    for (let i = 0; i < playing.entries.length; i += 1) {
      const e = playing.entries[i];
      const o = e?.order;
      if (
        !o ||
        o.id !== i + 1 ||
        !Number.isInteger(o.size) ||
        o.size < ARENA_RULES.minSize ||
        o.size > ARENA_RULES.maxSize ||
        !Number.isInteger(o.ceiling) ||
        o.ceiling < ARENA_RULES.minCeiling ||
        o.ceiling > ARENA_RULES.maxCeiling ||
        o.cost !== o.size * ARENA_RULES.costPerUnit
      ) {
        return `${label} order #${i + 1} has invalid order specification.`;
      }
      const expected = resolveOrder(o, e.rawBidA, e.rawBidB, capA, capB);
      if (
        expected.winnerSeat !== e.winnerSeat ||
        expected.profitA !== e.profitA ||
        expected.profitB !== e.profitB ||
        expected.capAfterA !== e.capAfterA ||
        expected.capAfterB !== e.capAfterB
      ) {
        return `${label} order #${o.id} fails rule verification.`;
      }
      capA = expected.capAfterA;
      capB = expected.capAfterB;
      scoreA += expected.profitA;
      scoreB += expected.profitB;
    }
    if (scoreA !== playing.scoreA || scoreB !== playing.scoreB) {
      return `${label} final score mismatch (recomputed ${scoreA}-${scoreB}).`;
    }
    return null;
  };

  const err1 = checkPlaying(duelLog.playing1, 'Game 1');
  if (err1) return { ok: false, error: err1 };
  const err2 = checkPlaying(duelLog.playing2, 'Game 2');
  if (err2) return { ok: false, error: err2 };

  for (let i = 0; i < ARENA_RULES.orderCount; i += 1) {
    const o1 = duelLog.playing1.entries[i].order;
    const o2 = duelLog.playing2.entries[i].order;
    if (o1.size !== o2.size || o1.ceiling !== o2.ceiling) {
      return { ok: false, error: `Order #${i + 1} differs between Game 1 and Game 2.` };
    }
  }

  if (duelLog.totals) {
    const b1g1 = duelLog.playing1.scoreA;
    const b1g2 = duelLog.playing2.scoreB;
    const b2g1 = duelLog.playing1.scoreB;
    const b2g2 = duelLog.playing2.scoreA;
    const t1 = b1g1 + b1g2;
    const t2 = b2g1 + b2g2;
    const expectedWinner = t1 > t2 ? 'bot1' : t2 > t1 ? 'bot2' : 'draw';
    if (
      duelLog.totals.bot1Total !== t1 ||
      duelLog.totals.bot2Total !== t2 ||
      duelLog.winner !== expectedWinner
    ) {
      return {
        ok: false,
        error: `Totals mismatch: expected ${t1}-${t2} (${expectedWinner}).`,
      };
    }
  }

  const recomputedHash = computeLogHash(duelLog);
  const hashMatches = recomputedHash === duelLog.logHash;
  if (!hashMatches) {
    return {
      ok: false,
      recomputedHash,
      error: `Hash mismatch: expected ${duelLog.logHash}, recomputed ${recomputedHash}.`,
    };
  }
  return { ok: true, recomputedHash, error: null };
}

export function importDuelLogJson(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return { ok: false, duel: null, error: `Invalid JSON: ${err.message}` };
  }
  const check = verifyDuelLog(parsed);
  if (!check.ok) {
    return { ok: false, duel: null, error: check.error };
  }
  return { ok: true, duel: parsed, hash: check.recomputedHash, error: null };
}

function invalidLabel(reason, order, capBefore) {
  switch (reason) {
    case 'pass':
      return 'passed';
    case 'no-capacity':
      return `insufficient capacity (${capBefore} < ${order.size})`;
    case 'at-or-below-cost':
      return `bid ≤ cost (${order.cost})`;
    case 'above-ceiling':
      return `bid > ceiling (${order.ceiling})`;
    case 'non-integer':
      return 'non-integer bid';
    default:
      return 'invalid bid';
  }
}

export function explainOrderOutcome(entry, seatALabel, seatBLabel) {
  const { order, rawBidA, rawBidB, winnerSeat, winningBid, profitA, profitB, outcomeCode } = entry;
  switch (outcomeCode) {
    case 'lower-bid-a':
      return {
        headline: `${seatALabel} wins (+${profitA} pts)`,
        detail: `Lower valid bid (${rawBidA} < ${rawBidB}); spent ${order.size}u cap (cost ${order.cost}).`,
        tag: 'LOWER BID',
        tone: 'a',
      };
    case 'lower-bid-b':
      return {
        headline: `${seatBLabel} wins (+${profitB} pts)`,
        detail: `Lower valid bid (${rawBidB} < ${rawBidA}); spent ${order.size}u cap (cost ${order.cost}).`,
        tag: 'LOWER BID',
        tone: 'b',
      };
    case 'tie-seat-a':
      return {
        headline: `${seatALabel} wins tie-break (+${profitA} pts)`,
        detail: `Equal valid bid (${rawBidA} = ${rawBidB}); fixed Seat A priority awards the order.`,
        tag: 'SEAT A TIE-BREAK',
        tone: 'a',
      };
    case 'tie-seat-b':
      return {
        headline: `${seatBLabel} wins tie-break (+${profitB} pts)`,
        detail: `Equal valid bid (${rawBidA} = ${rawBidB}); fixed Seat B priority awards the order.`,
        tag: 'SEAT B TIE-BREAK',
        tone: 'b',
      };
    case 'only-valid-a':
      return {
        headline: `${seatALabel} wins uncontested (+${profitA} pts)`,
        detail: `Bid ${winningBid}; ${seatBLabel} ${invalidLabel(entry.invalidReasonB, order, entry.capBeforeB)}.`,
        tag: 'ONLY VALID',
        tone: 'a',
      };
    case 'only-valid-b':
      return {
        headline: `${seatBLabel} wins uncontested (+${profitB} pts)`,
        detail: `Bid ${winningBid}; ${seatALabel} ${invalidLabel(entry.invalidReasonA, order, entry.capBeforeA)}.`,
        tag: 'ONLY VALID',
        tone: 'b',
      };
    case 'unfeasible-ceiling':
      return {
        headline: 'Order unclaimed (unfeasible)',
        detail: `Ceiling ${order.ceiling} ≤ cost ${order.cost} (${order.size}u × 3). No valid bid exists.`,
        tag: 'NO VALID BID',
        tone: 'none',
      };
    default:
      return {
        headline: 'Order unclaimed (both invalid/pass)',
        detail: `${seatALabel} ${invalidLabel(entry.invalidReasonA, order, entry.capBeforeA)}; ${seatBLabel} ${invalidLabel(entry.invalidReasonB, order, entry.capBeforeB)}.`,
        tag: 'UNCLAIMED',
        tone: 'none',
      };
  }
}

export function getPlayingSnapshot(duel, playingNumber, orderIndex) {
  const playing = playingNumber === 2 ? duel.playing2 : duel.playing1;
  const idx = Math.max(0, Math.min(playing.entries.length - 1, orderIndex));
  const entry = playing.entries[idx];
  const history = playing.entries.slice(0, idx + 1);
  return {
    playing,
    entry,
    index: idx,
    history,
    scoreA: entry.scoreAfterA,
    scoreB: entry.scoreAfterB,
    capA: entry.capAfterA,
    capB: entry.capAfterB,
    explanation: explainOrderOutcome(entry, `${playing.seatABotName} (A)`, `${playing.seatBBotName} (B)`),
  };
}
