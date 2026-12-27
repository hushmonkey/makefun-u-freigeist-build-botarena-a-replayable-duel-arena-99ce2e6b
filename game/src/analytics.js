// BotArena Round-Robin Leaderboard & Version Comparison Analytics.
// Every league matchup runs both seat orders on identical seeds (3 pts win, 1 pt draw).

import { ARENA_RULES, runDuel } from './engine.js';

export const DEFAULT_LEAGUE_SEEDS = Object.freeze([101, 207, 313, 419, 521, 631, 743, 857, 967, 1087]);
export const DEFAULT_COMPARE_SEEDS = Object.freeze([101, 207, 313, 419, 521, 631]);

export function runRoundRobinLeaderboard(bots, seeds = DEFAULT_LEAGUE_SEEDS) {
  const stats = new Map();
  const matrix = {};

  for (const bot of bots) {
    stats.set(bot.id, {
      id: bot.id,
      name: bot.name,
      tagline: bot.tagline ?? '',
      color: bot.color ?? '#22d3ee',
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      leaguePoints: 0,
      totalScore: 0,
      totalCapUsed: 0,
      totalOrdersWon: 0,
      tieBreakWins: 0,
      capPossible: 0,
    });
    matrix[bot.id] = {};
    for (const opp of bots) {
      matrix[bot.id][opp.id] = { wins: 0, draws: 0, losses: 0, scoreDiff: 0, duels: 0 };
    }
  }

  let totalDuels = 0;
  for (let i = 0; i < bots.length; i += 1) {
    for (let j = i + 1; j < bots.length; j += 1) {
      const b1 = bots[i];
      const b2 = bots[j];
      const s1 = stats.get(b1.id);
      const s2 = stats.get(b2.id);

      for (const seed of seeds) {
        const duel = runDuel(b1, b2, seed);
        totalDuels += 1;

        s1.played += 1;
        s2.played += 1;
        s1.totalScore += duel.totals.bot1Total;
        s2.totalScore += duel.totals.bot2Total;
        s1.totalCapUsed += duel.totals.capUsed1;
        s2.totalCapUsed += duel.totals.capUsed2;
        s1.totalOrdersWon += duel.totals.wins1;
        s2.totalOrdersWon += duel.totals.wins2;
        s1.tieBreakWins +=
          duel.playing1.entries.filter((e) => e.outcomeCode === 'tie-seat-a').length +
          duel.playing2.entries.filter((e) => e.outcomeCode === 'tie-seat-b').length;
        s2.tieBreakWins +=
          duel.playing1.entries.filter((e) => e.outcomeCode === 'tie-seat-b').length +
          duel.playing2.entries.filter((e) => e.outcomeCode === 'tie-seat-a').length;
        s1.capPossible += ARENA_RULES.startCapacity * 2;
        s2.capPossible += ARENA_RULES.startCapacity * 2;

        const diff = duel.totals.bot1Total - duel.totals.bot2Total;
        matrix[b1.id][b2.id].duels += 1;
        matrix[b2.id][b1.id].duels += 1;
        matrix[b1.id][b2.id].scoreDiff += diff;
        matrix[b2.id][b1.id].scoreDiff -= diff;

        if (duel.winner === 'bot1') {
          s1.wins += 1;
          s1.leaguePoints += 3;
          s2.losses += 1;
          matrix[b1.id][b2.id].wins += 1;
          matrix[b2.id][b1.id].losses += 1;
        } else if (duel.winner === 'bot2') {
          s2.wins += 1;
          s2.leaguePoints += 3;
          s1.losses += 1;
          matrix[b2.id][b1.id].wins += 1;
          matrix[b1.id][b2.id].losses += 1;
        } else {
          s1.draws += 1;
          s2.draws += 1;
          s1.leaguePoints += 1;
          s2.leaguePoints += 1;
          matrix[b1.id][b2.id].draws += 1;
          matrix[b2.id][b1.id].draws += 1;
        }
      }
    }
  }

  const rows = Array.from(stats.values())
    .map((s) => ({
      ...s,
      avgScore: s.played > 0 ? s.totalScore / s.played : 0,
      winRate: s.played > 0 ? (s.wins + s.draws * 0.5) / s.played : 0,
      capUtil: s.capPossible > 0 ? s.totalCapUsed / s.capPossible : 0,
    }))
    .sort((a, b) => {
      if (b.leaguePoints !== a.leaguePoints) return b.leaguePoints - a.leaguePoints;
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      return a.name.localeCompare(b.name);
    });

  return {
    rows,
    matrix,
    seeds: [...seeds],
    totalDuels,
    totalPlayings: totalDuels * 2,
  };
}

export function diffDuelOrders(duelX, duelY, opponentName, seed, opponentId = null) {
  const changes = [];
  const inspect = (pX, pY, playingNum, isBotSeatA) => {
    for (let i = 0; i < pX.entries.length; i += 1) {
      const ex = pX.entries[i];
      const ey = pY.entries[i];
      const xBid = isBotSeatA ? ex.rawBidA : ex.rawBidB;
      const yBid = isBotSeatA ? ey.rawBidA : ey.rawBidB;
      const xWon = ex.winnerSeat === (isBotSeatA ? 'A' : 'B');
      const yWon = ey.winnerSeat === (isBotSeatA ? 'A' : 'B');
      const xProfit = isBotSeatA ? ex.profitA : ex.profitB;
      const yProfit = isBotSeatA ? ey.profitA : ey.profitB;

      if (xWon !== yWon || xProfit !== yProfit) {
        changes.push({
          seed,
          opponentId,
          opponentName,
          playing: playingNum,
          seat: isBotSeatA ? 'A' : 'B',
          orderId: ex.order.id,
          size: ex.order.size,
          ceiling: ex.order.ceiling,
          cost: ex.order.cost,
          bidX: xBid,
          bidY: yBid,
          wonX: xWon,
          wonY: yWon,
          profitX: xProfit,
          profitY: yProfit,
          delta: yProfit - xProfit,
          hashX: duelX.logHash,
          hashY: duelY.logHash,
        });
      }
    }
  };
  inspect(duelX.playing1, duelY.playing1, 1, true);
  inspect(duelX.playing2, duelY.playing2, 2, false);
  return changes;
}

export function compareBotVersions(versionX, versionY, opponents, seeds = DEFAULT_COMPARE_SEEDS) {
  const byOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;
  let drawsX = 0;
  let drawsY = 0;
  let lossesX = 0;
  let lossesY = 0;

  for (const opp of opponents) {
    let oppX = 0;
    let oppY = 0;
    let oppWinsX = 0;
    let oppWinsY = 0;
    let oppChanged = 0;

    for (const seed of seeds) {
      const duelX = runDuel(versionX, opp, seed);
      const duelY = runDuel(versionY, opp, seed);

      oppX += duelX.totals.bot1Total;
      oppY += duelY.totals.bot1Total;
      totalX += duelX.totals.bot1Total;
      totalY += duelY.totals.bot1Total;

      if (duelX.winner === 'bot1') { winsX += 1; oppWinsX += 1; }
      else if (duelX.winner === 'draw') drawsX += 1;
      else lossesX += 1;

      if (duelY.winner === 'bot1') { winsY += 1; oppWinsY += 1; }
      else if (duelY.winner === 'draw') drawsY += 1;
      else lossesY += 1;

      const diffs = diffDuelOrders(duelX, duelY, opp.name, seed, opp.id);
      oppChanged += diffs.length;
      changedOrders.push(...diffs);
    }

    byOpponent.push({
      opponentId: opp.id,
      opponentName: opp.name,
      opponentColor: opp.color ?? '#94a3b8',
      scoreX: oppX,
      scoreY: oppY,
      delta: oppY - oppX,
      winsX: oppWinsX,
      winsY: oppWinsY,
      changedCount: oppChanged,
      duels: seeds.length,
    });
  }

  const improvedOrders = changedOrders.filter((c) => c.delta > 0).length;
  const regressedOrders = changedOrders.filter((c) => c.delta < 0).length;

  return {
    versionX: { id: versionX.id, name: versionX.name, totalScore: totalX, wins: winsX, draws: drawsX, losses: lossesX },
    versionY: { id: versionY.id, name: versionY.name, totalScore: totalY, wins: winsY, draws: drawsY, losses: lossesY },
    scoreDelta: totalY - totalX,
    winDelta: winsY - winsX,
    totalDuels: opponents.length * seeds.length,
    seeds: [...seeds],
    byOpponent,
    changedOrders,
    improvedOrders,
    regressedOrders,
  };
}

export const DEFAULT_LEAGUE_SEEDS_EXT = Object.freeze([
  101, 207, 313, 419, 521, 631, 743, 857, 967, 1087,
  1201, 1327, 1451, 1579, 1699, 1811, 1933, 2063, 2179, 2297,
]);
export const DEFAULT_COMPARE_SEEDS_EXT = Object.freeze([
  101, 207, 313, 419, 521, 631, 743, 857, 967, 1087, 1201, 1327,
]);
