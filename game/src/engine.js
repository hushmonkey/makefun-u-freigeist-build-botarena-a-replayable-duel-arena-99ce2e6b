// BotArena Core Duel Engine — deterministic sealed-bid delivery order rules.
// Every duel runs 30 orders twice with seats swapped (24 capacity per bot each playing).
// Valid bids satisfy: cost < bid <= ceiling and remainingCapacity >= size (cost = 3 * size).
// Lowest valid bid wins; equal valid bids go to Seat A (fixed seat priority).

export const ARENA_RULES = Object.freeze({
  discipline: 'sealed-bid-delivery-orders',
  orderCount: 30,
  startCapacity: 24,
  costPerUnit: 3,
  minSize: 1,
  maxSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  seatTieBreak: 'A',
  playingsPerDuel: 2,
});

export function createSeededRng(seed) {
  let state = (Number(seed) >>> 0) || 0x9e3779b9;
  return function nextFloat() {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeSeed(raw) {
  const n = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(n)) return 4207;
  return Math.max(0, Math.min(2147483647, Math.abs(n) | 0));
}

export function generateOrders(seed) {
  const s = normalizeSeed(seed);
  const rng = createSeededRng(Math.imul(s ^ 0x85ebca6b, 0xc2b2ae35) >>> 0);
  const orders = [];
  for (let i = 0; i < ARENA_RULES.orderCount; i += 1) {
    const size =
      ARENA_RULES.minSize +
      Math.floor(rng() * (ARENA_RULES.maxSize - ARENA_RULES.minSize + 1));
    const ceiling =
      ARENA_RULES.minCeiling +
      Math.floor(rng() * (ARENA_RULES.maxCeiling - ARENA_RULES.minCeiling + 1));
    const cost = size * ARENA_RULES.costPerUnit;
    orders.push({
      id: i + 1,
      size,
      ceiling,
      cost,
      feasible: ceiling > cost,
    });
  }
  return orders;
}

export function validateBid(rawBid, order, remainingCapacity) {
  if (rawBid === null || rawBid === undefined) {
    return { valid: false, bid: null, reason: 'pass' };
  }
  if (typeof rawBid !== 'number' || !Number.isInteger(rawBid)) {
    return { valid: false, bid: null, reason: 'non-integer' };
  }
  if (remainingCapacity < order.size) {
    return { valid: false, bid: rawBid, reason: 'no-capacity' };
  }
  if (rawBid <= order.cost) {
    return { valid: false, bid: rawBid, reason: 'at-or-below-cost' };
  }
  if (rawBid > order.ceiling) {
    return { valid: false, bid: rawBid, reason: 'above-ceiling' };
  }
  return { valid: true, bid: rawBid, reason: 'ok' };
}

export function resolveOrder(order, rawBidA, rawBidB, capA, capB) {
  const checkA = validateBid(rawBidA, order, capA);
  const checkB = validateBid(rawBidB, order, capB);
  const feasible = order.ceiling > order.cost;

  let winnerSeat = null;
  let winningBid = null;
  let profitA = 0;
  let profitB = 0;
  let capAfterA = capA;
  let capAfterB = capB;
  let outcomeCode = 'no-valid-bid';

  if (checkA.valid && checkB.valid) {
    if (checkA.bid < checkB.bid) {
      winnerSeat = 'A';
      winningBid = checkA.bid;
      profitA = winningBid - order.cost;
      capAfterA = capA - order.size;
      outcomeCode = 'lower-bid-a';
    } else if (checkB.bid < checkA.bid) {
      winnerSeat = 'B';
      winningBid = checkB.bid;
      profitB = winningBid - order.cost;
      capAfterB = capB - order.size;
      outcomeCode = 'lower-bid-b';
    } else {
      winnerSeat = ARENA_RULES.seatTieBreak;
      winningBid = checkA.bid;
      if (winnerSeat === 'A') {
        profitA = winningBid - order.cost;
        capAfterA = capA - order.size;
        outcomeCode = 'tie-seat-a';
      } else {
        profitB = winningBid - order.cost;
        capAfterB = capB - order.size;
        outcomeCode = 'tie-seat-b';
      }
    }
  } else if (checkA.valid) {
    winnerSeat = 'A';
    winningBid = checkA.bid;
    profitA = winningBid - order.cost;
    capAfterA = capA - order.size;
    outcomeCode = 'only-valid-a';
  } else if (checkB.valid) {
    winnerSeat = 'B';
    winningBid = checkB.bid;
    profitB = winningBid - order.cost;
    capAfterB = capB - order.size;
    outcomeCode = 'only-valid-b';
  } else if (!feasible) {
    outcomeCode = 'unfeasible-ceiling';
  } else {
    outcomeCode = 'no-valid-bid';
  }

  return {
    order,
    rawBidA: rawBidA ?? null,
    rawBidB: rawBidB ?? null,
    validA: checkA.valid,
    validB: checkB.valid,
    invalidReasonA: checkA.valid ? null : checkA.reason,
    invalidReasonB: checkB.valid ? null : checkB.reason,
    capBeforeA: capA,
    capBeforeB: capB,
    capAfterA,
    capAfterB,
    winnerSeat,
    winningBid,
    profitA,
    profitB,
    outcomeCode,
  };
}

function safeCallBot(bot, state) {
  try {
    const out = bot.decide(state);
    if (out === null || out === undefined) return null;
    if (typeof out === 'number' && Number.isFinite(out)) return Math.trunc(out);
    return null;
  } catch {
    return null;
  }
}

export function runPlaying(orders, botSeatA, botSeatB, seed, playingNumber) {
  let capA = ARENA_RULES.startCapacity;
  let capB = ARENA_RULES.startCapacity;
  let scoreA = 0;
  let scoreB = 0;
  let winsA = 0;
  let winsB = 0;
  const entries = [];

  for (let i = 0; i < orders.length; i += 1) {
    const order = orders[i];
    const ordersLeft = orders.length - i;
    const baseState = {
      seed,
      playing: playingNumber,
      orderIndex: i,
      orderId: order.id,
      ordersLeft,
      totalOrders: orders.length,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      costPerUnit: ARENA_RULES.costPerUnit,
      startCapacity: ARENA_RULES.startCapacity,
      seatTieBreak: ARENA_RULES.seatTieBreak,
    };

    const rawBidA = safeCallBot(botSeatA, {
      ...baseState,
      seat: 'A',
      remainingCapacity: capA,
      myScore: scoreA,
    });
    const rawBidB = safeCallBot(botSeatB, {
      ...baseState,
      seat: 'B',
      remainingCapacity: capB,
      myScore: scoreB,
    });

    const resolved = resolveOrder(order, rawBidA, rawBidB, capA, capB);
    capA = resolved.capAfterA;
    capB = resolved.capAfterB;
    scoreA += resolved.profitA;
    scoreB += resolved.profitB;
    if (resolved.winnerSeat === 'A') winsA += 1;
    if (resolved.winnerSeat === 'B') winsB += 1;

    entries.push({
      ...resolved,
      scoreAfterA: scoreA,
      scoreAfterB: scoreB,
      seatABotId: botSeatA.id,
      seatBBotId: botSeatB.id,
    });
  }

  return {
    playing: playingNumber,
    seatABotId: botSeatA.id,
    seatABotName: botSeatA.name,
    seatBBotId: botSeatB.id,
    seatBBotName: botSeatB.name,
    scoreA,
    scoreB,
    capUsedA: ARENA_RULES.startCapacity - capA,
    capUsedB: ARENA_RULES.startCapacity - capB,
    capLeftA: capA,
    capLeftB: capB,
    winsA,
    winsB,
    unclaimed: orders.length - winsA - winsB,
    entries,
  };
}

function fnv1aUpdate(hash, str) {
  let h = hash >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function canonicalDuelPayload(duel) {
  const serializePlaying = (p) => [
    p.playing,
    p.seatABotId,
    p.seatBBotId,
    p.entries.map((e) => [
      e.order.id,
      e.order.size,
      e.order.ceiling,
      e.rawBidA,
      e.rawBidB,
      e.winnerSeat,
      e.winningBid,
      e.profitA,
      e.profitB,
      e.capAfterA,
      e.capAfterB,
    ]),
  ];
  return JSON.stringify({
    v: 1,
    seed: duel.seed,
    bot1: duel.bot1Id,
    bot2: duel.bot2Id,
    rules: ARENA_RULES,
    p1: serializePlaying(duel.playing1),
    p2: serializePlaying(duel.playing2),
  });
}

export function computeLogHash(duel) {
  const payload = canonicalDuelPayload(duel);
  const h1 = fnv1aUpdate(0x811c9dc5, payload);
  const h2 = fnv1aUpdate(0x9e3779b9, payload.split('').reverse().join(''));
  const combined = ((h1 ^ Math.imul(h2, 0x85ebca6b)) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return combined;
}

export function runDuel(bot1, bot2, seed) {
  const cleanSeed = normalizeSeed(seed);
  const orders = generateOrders(cleanSeed);
  // Game 1: bot1 in Seat A, bot2 in Seat B
  const playing1 = runPlaying(orders, bot1, bot2, cleanSeed, 1);
  // Game 2: seats swapped — bot2 in Seat A, bot1 in Seat B
  const playing2 = runPlaying(orders, bot2, bot1, cleanSeed, 2);

  const bot1Game1 = playing1.scoreA;
  const bot1Game2 = playing2.scoreB;
  const bot2Game1 = playing1.scoreB;
  const bot2Game2 = playing2.scoreA;
  const total1 = bot1Game1 + bot1Game2;
  const total2 = bot2Game1 + bot2Game2;
  const winner = total1 > total2 ? 'bot1' : total2 > total1 ? 'bot2' : 'draw';

  const duel = {
    schema: 'botarena/duel-log/v1',
    seed: cleanSeed,
    rules: { ...ARENA_RULES },
    bot1Id: bot1.id,
    bot1Name: bot1.name,
    bot2Id: bot2.id,
    bot2Name: bot2.name,
    orders,
    playing1,
    playing2,
    totals: {
      bot1Game1,
      bot1Game2,
      bot1Total: total1,
      bot2Game1,
      bot2Game2,
      bot2Total: total2,
      capUsed1: playing1.capUsedA + playing2.capUsedB,
      capUsed2: playing1.capUsedB + playing2.capUsedA,
      wins1: playing1.winsA + playing2.winsB,
      wins2: playing1.winsB + playing2.winsA,
    },
    winner,
    logHash: '',
  };
  duel.logHash = computeLogHash(duel);
  return duel;
}

export function countRuleOutcomes(playing) {
  const counts = {
    lowerBid: 0,
    tieBreak: 0,
    onlyValid: 0,
    unfeasible: 0,
    noValidBid: 0,
  };
  for (const e of playing.entries) {
    if (e.outcomeCode === 'lower-bid-a' || e.outcomeCode === 'lower-bid-b') counts.lowerBid += 1;
    else if (e.outcomeCode === 'tie-seat-a' || e.outcomeCode === 'tie-seat-b') counts.tieBreak += 1;
    else if (e.outcomeCode === 'only-valid-a' || e.outcomeCode === 'only-valid-b') counts.onlyValid += 1;
    else if (e.outcomeCode === 'unfeasible-ceiling') counts.unfeasible += 1;
    else counts.noValidBid += 1;
  }
  return counts;
}

export function verifyDuelDeterminism(duel, bot1, bot2) {
  const replayed = runDuel(bot1, bot2, duel.seed);
  const hashMatches = replayed.logHash === duel.logHash;
  const totalsMatch =
    replayed.totals.bot1Total === duel.totals.bot1Total &&
    replayed.totals.bot2Total === duel.totals.bot2Total &&
    replayed.winner === duel.winner;
  return {
    deterministic: hashMatches && totalsMatch,
    hashMatches,
    totalsMatch,
    originalHash: duel.logHash,
    replayedHash: replayed.logHash,
  };
}
