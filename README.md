# makefun-u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/hushmonkey/makefun-u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/hushmonkey/makefun-u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** is a complete offline, zero-network browser app where autonomous bot strategies compete in deterministic, replayable sealed-bid delivery-order duels.

## Rules (Sealed-Bid Delivery Orders)
- Exactly **30 delivery orders** per playing; each order has **size 1–5 capacity units** and **price ceiling 8–28 points**.
- Both bots start each playing with **24 capacity units** and face a cost of **3 points per capacity unit** (`cost = 3 * size`).
- On each order, both bots see the order size, price ceiling, and their own remaining capacity, then submit a sealed integer bid or pass (`null`).
- A bid is valid iff it is an integer with **`cost < bid <= ceiling`** and **`remainingCapacity >= size`**.
- The **lowest valid bid wins**. Equal valid bids go to **Seat A** (fixed seat priority, shown throughout the UI). Unfeasible orders or orders with no valid bid go to nobody.
- The winner spends `size` capacity units and earns `bid - cost` points.
- Every 30-order sequence is played **twice with seats swapped** (both bots reset to 24 capacity each playing). Highest combined total wins; equal totals are a draw.

## Screens
1. **Arena (Live Duel)**: Choose Bot 1, Bot 2 (or swap seats `⇄`), and a seed; watch Play/Pause/Step (`Space`, `←`/`→`, `1`/`2`, `0.5×–4×` speed) with sealed-bid comparison ruler (`cost < bid ≤ ceiling`), capacity pips, running profit trajectory SVG (with tie-break diamonds & unfeasible order ticks), clickable 30-order mini timeline, recent order ledger, dual-game swapped summary, seed, and canonical duel-log hash.
2. **Replay**: Reopen any duel from its seed and step order by order across Game 1 and Game 2 (swapped seats, 24u reset), with oversized seed & duel-log hash readout, live re-run determinism verification (`verifyDuelDeterminism`), and exact causal outcome explanations.
3. **Leaderboard**: Round-robin across all 5 built-in deterministic bots (`Marge`, `Vektor`, `Taktik`, `Zufall-fix`, `Sprint`), both seat orders across 5, 10, or 20 seeds, with league points (3 win / 1 draw), W-D-L, average score, tie-break wins, capacity utilization, and a clickable head-to-head matrix.
4. **Version Comparison**: Compare `Taktik v1` vs `Taktik v2` (tunable parameters in Developer page) against the same 3 opponents across 6 or 12 seeds, showing aggregate score delta, per-opponent breakdown, and clickable changed orders that open straight in Replay.
5. **Developer Page**: Bot interface specification, zero-`eval` parameterized custom bot builder (live registration into Arena & Leaderboard), JSON export/copy/file import, and built-in **Tamper Test** powered by `importDuelLogJson` / `verifyDuelLog`.

## Run It

```sh
# Serve game/ locally (Node 22, stdlib only)
node serve.ts --port 8080

# Open in desktop Chrome:
# http://localhost:8080
# Deterministic shot URLs:
#   ?shot=arena&bot1=taktik&bot2=vektor&seed=3682&playing=1&order=18
#   ?shot=replay&bot1=taktik&bot2=vektor&seed=3682&playing=1&order=16
#   ?shot=leaderboard
#   ?shot=compare
#   ?shot=developer

# Generate dossier locally into /tmp/botarena-out
MAKEFUN_OUTPUT_DIR=/tmp/botarena-out node main.ts
```

## Bot Interface & Adding a Bot

Every bot in `game/src/bots.js` implements a pure synchronous function:

```js
export function myBot(state) {
  if (state.remainingCapacity < state.size || state.ceiling <= state.cost) return null;
  const band = state.ceiling - state.cost;
  return Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(state.cost + band * 0.65)));
}
```

Register it with `registerBot({ id, name, tagline, description, color, decide: myBot })` inside `game/src/bots.js`. Visible `state` fields are `seed`, `playing`, `seat`, `orderIndex`, `orderId`, `ordersLeft`, `totalOrders`, `size`, `ceiling`, `cost`, `remainingCapacity`, and `myScore`. No network requests, external libraries, `eval`, or `new Function` are used anywhere.

## License

MIT License — see [LICENSE](LICENSE). Built with zero third-party runtime dependencies.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
