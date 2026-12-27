// BotArena Built-in Deterministic Bots & Public Bot Interface.
// A bot receives the visible order state and returns an integer bid or null (pass).
// No network, no randomness outside deterministic seeded hashing, no eval/new Function.

export const BOT_INTERFACE_SPEC = Object.freeze({
  signature: 'decide(state) => integer | null',
  visibleFields: [
    'seed',
    'playing',
    'seat',
    'orderIndex',
    'orderId',
    'ordersLeft',
    'totalOrders',
    'size',
    'ceiling',
    'cost',
    'remainingCapacity',
    'myScore',
  ],
  bidConstraint: 'cost < bid <= ceiling && remainingCapacity >= size',
  returnSemantics: 'integer bid to compete, or null to pass',
});

export function registerBot(botDef) {
  if (!botDef || typeof botDef.id !== 'string' || typeof botDef.decide !== 'function') {
    throw new Error('Bot must provide string id and decide(state) function');
  }
  const existing = BUILTIN_BOTS.findIndex((b) => b.id === botDef.id);
  if (existing >= 0) BUILTIN_BOTS[existing] = botDef;
  else BUILTIN_BOTS.push(botDef);
  return BUILTIN_BOTS;
}

export function getBotById(id) {
  return BUILTIN_BOTS.find((b) => b.id === id) ?? BUILTIN_BOTS[0];
}

function deterministicHash(seed, playing, orderId, seat) {
  let h = (Number(seed) ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (playing * 37), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (orderId * 131), 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (seat === 'A' ? 17 : 53), 0x27d4eb2d) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function clampValid(bid, cost, ceiling) {
  const minBid = cost + 1;
  if (ceiling < minBid) return null;
  return Math.max(minBid, Math.min(ceiling, Math.round(bid)));
}

export function sprintBot(state) {
  if (state.remainingCapacity < state.size || state.ceiling <= state.cost) return null;
  const band = state.ceiling - state.cost;
  if (band <= 1) return state.cost + 1;
  // Aggressive low bidder: wins volume with tight margin above cost.
  const margin = band >= 10 ? 2 : 1;
  return clampValid(state.cost + margin, state.cost, state.ceiling);
}

export function margeBot(state) {
  if (state.remainingCapacity < state.size || state.ceiling <= state.cost) return null;
  const band = state.ceiling - state.cost;
  const density = band / state.size;
  // Protects margin per unit: skips low-ceiling, low-density orders early.
  if (state.ordersLeft > 6 && density < 1.8) return null;
  const targetRatio = state.ordersLeft <= 5 ? 0.52 : 0.74;
  return clampValid(state.cost + band * targetRatio, state.cost, state.ceiling);
}

export function taktikBot(state) {
  if (state.remainingCapacity < state.size || state.ceiling <= state.cost) return null;
  const band = state.ceiling - state.cost;
  const density = band / state.size;
  const expectedPace = (state.ordersLeft / state.totalOrders) * state.startCapacity;
  const surplus = state.remainingCapacity - expectedPace;

  // Skip weak orders while plenty of orders remain and capacity isn't overloaded.
  if (state.ordersLeft > 8 && density < 1.2 && surplus < 4) return null;

  let ratio = 0.42;
  if (surplus > 3) ratio -= 0.14;
  else if (surplus < -3) ratio += 0.2;
  if (state.ordersLeft <= 6 && state.remainingCapacity >= state.size) ratio -= 0.12;
  if (density >= 3.2) ratio -= 0.08;
  ratio = Math.max(0.18, Math.min(0.78, ratio));

  return clampValid(state.cost + Math.max(1, band * ratio), state.cost, state.ceiling);
}

export function vektorBot(state) {
  if (state.remainingCapacity < state.size || state.ceiling <= state.cost) return null;
  const band = state.ceiling - state.cost;
  const density = band / state.size;
  const reserveRatio = state.remainingCapacity / state.startCapacity;
  const phase = 1 - state.ordersLeft / state.totalOrders;

  // High-efficiency density filter: protects scarce capacity for high yield per unit.
  const minDensity = phase < 0.7 ? (reserveRatio < 0.45 ? 2.4 : 1.5) : 0.7;
  if (density < minDensity && state.ordersLeft > 4) return null;

  let marginShare = 0.36;
  if (density >= 4.0) marginShare = 0.28;
  else if (density >= 2.5) marginShare = 0.38;
  else marginShare = 0.5;

  if (phase > 0.75) marginShare -= 0.1;
  return clampValid(state.cost + Math.max(1, band * marginShare), state.cost, state.ceiling);
}

export function zufallFixBot(state) {
  if (state.remainingCapacity < state.size || state.ceiling <= state.cost) return null;
  const r1 = deterministicHash(state.seed, state.playing, state.orderId, state.seat);
  const r2 = deterministicHash(state.seed + 13, state.playing, state.orderId, state.seat);
  if (r1 < 0.12 && state.ordersLeft > 5) return null;
  const minBid = state.cost + 1;
  const span = state.ceiling - minBid + 1;
  return minBid + Math.floor(r2 * span);
}

export function createParameterizedBot(config) {
  const {
    id,
    name,
    baseMarginRatio = 0.4,
    minDensity = 1.4,
    paceSensitivity = 0.03,
    endgameOrders = 6,
    endgameDiscount = 0.12,
    skipLowCeiling = true,
  } = config;

  return {
    id,
    name,
    description: config.description ?? 'Parameterized deterministic bot',
    color: config.color ?? '#22d3ee',
    params: {
      baseMarginRatio,
      minDensity,
      paceSensitivity,
      endgameOrders,
      endgameDiscount,
      skipLowCeiling,
    },
    decide(state) {
      if (state.remainingCapacity < state.size || state.ceiling <= state.cost) return null;
      const band = state.ceiling - state.cost;
      const density = band / state.size;
      const expectedCap = (state.ordersLeft / state.totalOrders) * state.startCapacity;
      const capDelta = state.remainingCapacity - expectedCap;

      if (skipLowCeiling && state.ordersLeft > endgameOrders && density < minDensity && capDelta < 5) {
        return null;
      }

      let ratio = baseMarginRatio - capDelta * paceSensitivity;
      if (state.ordersLeft <= endgameOrders) ratio -= endgameDiscount;
      if (density >= 3.5) ratio -= 0.06;
      ratio = Math.max(0.12, Math.min(0.88, ratio));

      return clampValid(state.cost + Math.max(1, band * ratio), state.cost, state.ceiling);
    },
  };
}

export const BUILTIN_BOTS = [
  {
    id: 'taktik',
    name: 'Taktik',
    tagline: 'Adaptive pace',
    description: 'Balances remaining capacity against orders left; tightens in surplus, widens when scarce.',
    color: '#22d3ee',
    decide: taktikBot,
  },
  {
    id: 'vektor',
    name: 'Vektor',
    tagline: 'Density optimizer',
    description: 'Filters orders by profit-per-capacity unit and preserves capacity for premium ceilings.',
    color: '#10b981',
    decide: vektorBot,
  },
  {
    id: 'sprint',
    name: 'Sprint',
    tagline: 'Volume low-bid',
    description: 'Always bids just above cost (+1 to +2) to sweep early volume.',
    color: '#f59e0b',
    decide: sprintBot,
  },
  {
    id: 'marge',
    name: 'Marge',
    tagline: 'High margin',
    description: 'Holds out for large profit spreads and bids near the upper ceiling band.',
    color: '#a78bfa',
    decide: margeBot,
  },
  {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    tagline: 'Seeded PRNG',
    description: 'Deterministic pseudo-random bidder driven purely by seed, playing, order ID and seat.',
    color: '#fb7185',
    decide: zufallFixBot,
  },
];

export const BOT_VERSION_PRESETS = {
  taktikV1: createParameterizedBot({
    id: 'taktik-v1',
    name: 'Taktik v1',
    description: 'Initial heuristic (0.48 margin, low density filter 1.2, rushes early).',
    color: '#94a3b8',
    baseMarginRatio: 0.48,
    minDensity: 1.2,
    paceSensitivity: 0.025,
    endgameOrders: 6,
    endgameDiscount: 0.12,
    skipLowCeiling: true,
  }),
  taktikV2: createParameterizedBot({
    id: 'taktik-v2',
    name: 'Taktik v2',
    description: 'Capacity-patient curve (0.76 margin, strict 2.4 density floor, late closeout).',
    color: '#22d3ee',
    baseMarginRatio: 0.76,
    minDensity: 2.4,
    paceSensitivity: 0.012,
    endgameOrders: 4,
    endgameDiscount: 0.15,
    skipLowCeiling: true,
  }),
};

export function validateBotConfig(config) {
  if (!config || typeof config.name !== 'string' || !config.name.trim()) {
    return { ok: false, error: 'Bot name is required.' };
  }
  const margin = Number(config.baseMarginRatio);
  const density = Number(config.minDensity);
  const pace = Number(config.paceSensitivity);
  if (!Number.isFinite(margin) || margin < 0.05 || margin > 0.95) {
    return { ok: false, error: 'Base margin ratio must be between 0.05 and 0.95.' };
  }
  if (!Number.isFinite(density) || density < 0 || density > 5) {
    return { ok: false, error: 'Min density must be between 0.0 and 5.0.' };
  }
  if (!Number.isFinite(pace) || pace < 0 || pace > 0.1) {
    return { ok: false, error: 'Pace sensitivity must be between 0.00 and 0.10.' };
  }
  return { ok: true, error: null };
}

export function removeCustomBot(id) {
  const coreIds = new Set(['taktik', 'vektor', 'sprint', 'marge', 'zufall-fix']);
  if (coreIds.has(id)) return false;
  const idx = BUILTIN_BOTS.findIndex((b) => b.id === id);
  if (idx < 0) return false;
  BUILTIN_BOTS.splice(idx, 1);
  return true;
}
