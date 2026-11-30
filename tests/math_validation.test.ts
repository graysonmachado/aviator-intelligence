import { describe, expect, it } from 'vitest';
import { runHistoricalBacktest } from '../src/engine/backtester';
import { generateSyntheticDataset } from '../src/engine/dataParser';
import { getGameModel } from '../src/engine/games';
import { createStreamSeed, SeededRandom } from '../src/engine/prng';
import { calculateRiskMetrics, runMonteCarloSimulation } from '../src/engine/simulator';
import { analyzeObservations } from '../src/engine/statistics';
import { createInitialStrategyState, PRESET_STRATEGIES, stepStrategyRound } from '../src/engine/strategy';
import { BacktestRequestSchema, StrategyConfig } from '../src/engine/types';

describe('1. Crash Game Mathematics (Independent Verification)', () => {
  const crash = getGameModel('crash');

  it('matches closed-form win probabilities, EV, and variance across house edges & targets', () => {
    // Independent hand-calculated values:
    // t=2.00, h=0.01 -> p = 0.99/2 = 0.495, EV = -0.01, Var = 0.495 * 0.505 * 4 = 0.9999
    const m1 = crash.calculateTheoreticalMetrics(2.0, { houseEdge: 0.01 });
    expect(m1.winProbability).toBeCloseTo(0.495, 8);
    expect(m1.payoutMultiplier).toBe(2.0);
    expect(m1.expectedValuePerUnit).toBeCloseTo(-0.01, 8);
    expect(m1.variancePerUnit).toBeCloseTo(0.9999, 8);

    // t=1.35, h=0.01 -> p = 0.99/1.35 = 11/15, EV = -0.01, Var = (11/15)*(4/15)*(1.35^2) = 0.3564
    const m2 = crash.calculateTheoreticalMetrics(1.35, { houseEdge: 0.01 });
    expect(m2.winProbability).toBeCloseTo(11 / 15, 8);
    expect(m2.expectedValuePerUnit).toBeCloseTo(-0.01, 8);
    expect(m2.variancePerUnit).toBeCloseTo(0.3564, 8);

    // t=5.00, h=0.04 -> p = 0.96/5 = 0.192, EV = -0.04, Var = 0.192 * 0.808 * 25 = 3.8784
    const m3 = crash.calculateTheoreticalMetrics(5.0, { houseEdge: 0.04 });
    expect(m3.winProbability).toBeCloseTo(0.192, 8);
    expect(m3.expectedValuePerUnit).toBeCloseTo(-0.04, 8);
    expect(m3.variancePerUnit).toBeCloseTo(3.8784, 8);
  });

  it('converges across 100,000 samples to theoretical threshold & instant-bust rates and preserves streak independence', () => {
    const N = 100_000;
    const h = 0.01;
    const rng = new SeededRandom(202601);
    const outcomes: number[] = new Array(N);
    for (let i = 0; i < N; i++) {
      outcomes[i] = crash.sampleOutcome(() => rng.next(), { houseEdge: h }).value;
    }

    const thresholds = [
      { t: 1.2, p: 0.99 / 1.2 },
      { t: 1.5, p: 0.99 / 1.5 },
      { t: 2.0, p: 0.99 / 2.0 },
      { t: 3.0, p: 0.99 / 3.0 },
      { t: 5.0, p: 0.99 / 5.0 },
      { t: 10.0, p: 0.99 / 10.0 },
    ];

    for (const { t, p } of thresholds) {
      const hits = outcomes.filter((v) => v >= t).length;
      const empirical = hits / N;
      const se = Math.sqrt((p * (1 - p)) / N);
      expect(Math.abs(empirical - p)).toBeLessThan(3.5 * se);
    }

    // Instant 1.00x mass = 1 - (1 - h)/1.01
    const p100 = 1 - (1 - h) / 1.01;
    const empirical100 = outcomes.filter((v) => v === 1.0).length / N;
    const se100 = Math.sqrt((p100 * (1 - p100)) / N);
    expect(Math.abs(empirical100 - p100)).toBeLessThan(3.5 * se100);

    // Verify historical losing streaks do not predict next outcome:
    // P(M_i >= 2.0 | M_{i-1} < 2, M_{i-2} < 2, M_{i-3} < 2) === 0.495
    let after3Losses = 0;
    let winsAfter3Losses = 0;
    for (let i = 3; i < N; i++) {
      if (outcomes[i - 1] < 2 && outcomes[i - 2] < 2 && outcomes[i - 3] < 2) {
        after3Losses++;
        if (outcomes[i] >= 2) winsAfter3Losses++;
      }
    }
    const condProb = winsAfter3Losses / after3Losses;
    const condSe = Math.sqrt((0.495 * 0.505) / after3Losses);
    expect(Math.abs(condProb - 0.495)).toBeLessThan(3.5 * condSe);
  });
});

describe('2. Roulette, Dice, Slots & Cards Independent Verification', () => {
  it('validates European (37) and American (38) Roulette bet tables, uniform pockets, EV, and variance', () => {
    const roulette = getGameModel('roulette');

    // Exact textbook formulas
    const euroRed = roulette.calculateTheoreticalMetrics(2, { wheelType: 'european', rouletteBetType: 'red_black' });
    expect(euroRed.winProbability).toBeCloseTo(18 / 37, 8);
    expect(euroRed.expectedValuePerUnit).toBeCloseTo(-1 / 37, 8);
    expect(euroRed.variancePerUnit).toBeCloseTo(1368 / 1369, 8);

    const euroDozen = roulette.calculateTheoreticalMetrics(3, { wheelType: 'european', rouletteBetType: 'dozen' });
    expect(euroDozen.winProbability).toBeCloseTo(12 / 37, 8);
    expect(euroDozen.expectedValuePerUnit).toBeCloseTo(-1 / 37, 8);
    expect(euroDozen.variancePerUnit).toBeCloseTo(2700 / 1369, 8);

    const euroStraight = roulette.calculateTheoreticalMetrics(36, { wheelType: 'european', rouletteBetType: 'straight' });
    expect(euroStraight.winProbability).toBeCloseTo(1 / 37, 8);
    expect(euroStraight.expectedValuePerUnit).toBeCloseTo(-1 / 37, 8);
    expect(euroStraight.variancePerUnit).toBeCloseTo(46656 / 1369, 8);

    const amerRed = roulette.calculateTheoreticalMetrics(2, { wheelType: 'american', rouletteBetType: 'red_black' });
    expect(amerRed.winProbability).toBeCloseTo(18 / 38, 8);
    expect(amerRed.expectedValuePerUnit).toBeCloseTo(-2 / 38, 8);
    expect(amerRed.variancePerUnit).toBeCloseTo(360 / 361, 8);

    // Empirical pocket uniformity check on European wheel (N = 74,000 => 2000 expected per pocket)
    const rng = new SeededRandom(98765);
    const counts = new Array(37).fill(0);
    const N = 74_000;
    for (let i = 0; i < N; i++) {
      const p = roulette.sampleOutcome(() => rng.next(), { wheelType: 'european' }).value;
      counts[p]++;
    }
    expect(counts.reduce((a, b) => a + b, 0)).toBe(N);
    const chi2 = counts.reduce((acc, c) => acc + Math.pow(c - 2000, 2) / 2000, 0);
    // df=36, 99.9% quantile is ~67.99
    expect(chi2).toBeLessThan(68);
  });

  it('validates Dice discrete 10,000-step Over/Under symmetry and empirical convergence', () => {
    const dice = getGameModel('dice');

    // Under 49.50 -> 4950/10000 = 0.495
    const under2x = dice.calculateTheoreticalMetrics(2.0, { diceDirection: 'under', houseEdge: 0.01 });
    expect(under2x.winProbability).toBeCloseTo(0.495, 8);
    expect(under2x.payoutMultiplier).toBe(2.0);
    expect(under2x.expectedValuePerUnit).toBeCloseTo(-0.01, 6);

    // Over implied 2.0x -> snapped to 50.49 -> (9999 - 5049)/10000 = 0.495
    const over2x = dice.calculateTheoreticalMetrics(2.0, { diceDirection: 'over', houseEdge: 0.01 });
    expect(over2x.winProbability).toBeCloseTo(0.495, 8);
    expect(over2x.payoutMultiplier).toBe(2.0);
    expect(over2x.expectedValuePerUnit).toBeCloseTo(-0.01, 6);

    // Non-round multiplier 2.1x under 1% edge -> check empirical win rate matches theoretical winProbability exactly
    const N = 60_000;
    const rng = new SeededRandom(445566);
    const m21 = dice.calculateTheoreticalMetrics(2.1, { diceDirection: 'under', houseEdge: 0.01 });
    let wins = 0;
    let totalGross = 0;
    for (let i = 0; i < N; i++) {
      const res = dice.evaluateRound(() => rng.next(), 2.1, { diceDirection: 'under', houseEdge: 0.01 });
      if (res.won) wins++;
      totalGross += res.grossMultiplier;
    }
    const seP = Math.sqrt((m21.winProbability * (1 - m21.winProbability)) / N);
    expect(Math.abs(wins / N - m21.winProbability)).toBeLessThan(3.5 * seP);
    expect(Math.abs(totalGross / N - 1 - m21.expectedValuePerUnit)).toBeLessThan(0.02);
  });

  it('validates Slots 3-reel and 5-reel combinatorial hit frequency, RTP, and variance', () => {
    const slots = getGameModel('slots');
    // Independent combinatorial hit freq from weights [42,26,18,10,4]/100:
    // 0.42^3 + 0.26^3 + 0.18^3 + 0.10^3 + 0.04^3 + 3*(0.42^2)*(0.58) = 0.405496
    const expectedHitFreq = 0.405496;

    for (const reelCount of [3, 5] as const) {
      const theory = slots.calculateTheoreticalMetrics(1, { houseEdge: 0.04, reelCount });
      expect(theory.winProbability).toBeCloseTo(expectedHitFreq, 6);
      expect(theory.theoreticalRtp).toBeCloseTo(0.96, 4);

      const N = 100_000;
      const rng = new SeededRandom(reelCount === 3 ? 112233 : 332211);
      let hits = 0;
      let sumNet = 0;
      let sumNetSq = 0;
      for (let i = 0; i < N; i++) {
        const res = slots.evaluateRound(() => rng.next(), 1, { houseEdge: 0.04, reelCount });
        if (res.won) hits++;
        const net = res.grossMultiplier - 1;
        sumNet += net;
        sumNetSq += net * net;
      }
      const empHit = hits / N;
      const empRtp = 1 + sumNet / N;
      const empVar = sumNetSq / (N - 1) - Math.pow(sumNet / N, 2);

      const seHit = Math.sqrt((expectedHitFreq * (1 - expectedHitFreq)) / N);
      expect(Math.abs(empHit - expectedHitFreq)).toBeLessThan(3.5 * seHit);

      const seRtp = Math.sqrt(theory.variancePerUnit / N);
      expect(Math.abs(empRtp - theory.theoreticalRtp)).toBeLessThan(3.5 * seRtp);
      expect(Math.abs(empVar - theory.variancePerUnit) / theory.variancePerUnit).toBeLessThan(0.15);
    }
  });

  it('validates Card draw-without-replacement rank distribution and conditional win probability', () => {
    const cards = getGameModel('cards');
    // Beat rank 10 (J, Q, K, A -> 4 out of 13 ranks)
    const m = cards.calculateTheoreticalMetrics(2, { deckCount: 1, cardTargetRank: 10, houseEdge: 0.02 });
    expect(m.winProbability).toBeCloseTo(4 / 13, 8);
    expect(m.payoutMultiplier).toBeCloseTo(3.185, 4);
    expect(m.expectedValuePerUnit).toBeCloseTo(-0.02, 4);

    const N = 65_000;
    const rng = new SeededRandom(556677);
    let wins = 0;
    const rankCounts = new Map<number, number>();
    for (let i = 0; i < N; i++) {
      const r = cards.evaluateRound(() => rng.next(), 2, { deckCount: 1, cardTargetRank: 10, houseEdge: 0.02 });
      if (r.won) wins++;
      rankCounts.set(r.outcomeValue, (rankCounts.get(r.outcomeValue) ?? 0) + 1);
    }
    expect(rankCounts.size).toBe(13);
    for (let rank = 2; rank <= 14; rank++) {
      expect(Math.abs((rankCounts.get(rank) ?? 0) / N - 1 / 13)).toBeLessThan(0.005);
    }
    const se = Math.sqrt(((4 / 13) * (9 / 13)) / N);
    expect(Math.abs(wins / N - 4 / 13)).toBeLessThan(3.5 * se);
  });
});

describe('3. Monte Carlo Convergence, Bankroll Mechanics & Absorbing-Barrier Risk of Ruin', () => {
  it('converges across 100,000 simulated rounds to exact Crash negative EV, win rate, and variance', () => {
    const flatStrategy: StrategyConfig = {
      ...PRESET_STRATEGIES[0],
      baseStake: 10,
      targetMultiplier: 2.0,
      stopLoss: 0,
      profitTarget: 0,
      maxRounds: 1000,
      maxConsecutiveLosses: 0,
      maxBankrollExposurePct: 100,
    };
    const sim = runMonteCarloSimulation({
      gameCategory: 'crash',
      modelId: 'crash-aviator-v1',
      modelParams: { houseEdge: 0.01 },
      strategy: flatStrategy,
      startingBankroll: 10000,
      roundsPerExperiment: 1000,
      experimentsCount: 100,
      seed: 777,
    });

    // Independent theory for 1000 rounds at stake=10, p=0.495, EV=-0.01/unit:
    // Expected net return per experiment = -0.01 * 10 * 1000 = -100 -> Mean final = 9900
    // Per-round variance = 0.9999 * 100 = 99.99 -> 1000-round SD = sqrt(99990) = 316.21
    // SE over 100 experiments = 31.62
    expect(sim.summary.totalRoundsExecuted).toBe(100_000);
    expect(Math.abs(sim.summary.meanFinalBankroll - 9900)).toBeLessThan(3.5 * 31.62);
    expect(Math.abs(sim.summary.winRatePct - 49.5)).toBeLessThan(0.6);
    expect(Math.abs(sim.summary.volatilityStdDev - 316.21)).toBeLessThan(70);
  });

  it('matches Reflection-Principle absorbing-barrier Risk of Ruin against flat-stake Monte Carlo', () => {
    // Setup where ruin occurs frequently (~45%): B0=500, stake=50, N=200, Crash 2x (h=0.01)
    const theoryRisk = calculateRiskMetrics({
      gameCategory: 'crash',
      startingBankroll: 500,
      currentBankroll: 500,
      stakeAmount: 50,
      targetMultiplier: 2.0,
      horizonRounds: 200,
      houseEdge: 0.01,
    });

    // Run 500 independent flat-stake experiments with no exposure cap & no stop-loss
    const strat: StrategyConfig = {
      ...PRESET_STRATEGIES[0],
      baseStake: 50,
      targetMultiplier: 2.0,
      stopLoss: 0,
      profitTarget: 0,
      maxRounds: 200,
      maxConsecutiveLosses: 0,
      maxBankrollExposurePct: 100,
    };
    const sim = runMonteCarloSimulation({
      gameCategory: 'crash',
      modelId: 'crash-aviator-v1',
      modelParams: { houseEdge: 0.01 },
      strategy: strat,
      startingBankroll: 500,
      roundsPerExperiment: 200,
      experimentsCount: 500,
      seed: 9191,
    });

    // Without Reflection Principle, terminal P(B_N <= 0) was ~18%;
    // With Reflection Principle, hitting probability is ~35-40% (close to discrete random walk ruin).
    expect(theoryRisk.estimatedRiskOfRuinPct).toBeGreaterThan(25);
    expect(Math.abs(theoryRisk.estimatedRiskOfRuinPct - sim.summary.ruinProbabilityPct)).toBeLessThan(8);
  });

  it('updates random_baseline target multipliers cleanly across rounds', () => {
    const strat = PRESET_STRATEGIES.find((s) => s.progressionType === 'random_baseline')!;
    const rng = new SeededRandom(123);
    const s0 = createInitialStrategyState(1000, strat);
    const step1 = stepStrategyRound(s0, strat, true, s0.currentTargetMultiplier, () => rng.next());
    expect(step1.targetUsed).toBe(strat.targetMultiplier);
    expect(step1.nextState.currentTargetMultiplier).toBeGreaterThanOrEqual(1.2);
    expect(step1.nextState.currentTargetMultiplier).toBeLessThanOrEqual(5.0);
    expect(step1.nextState.currentTargetMultiplier).not.toBe(strat.targetMultiplier);
  });

  it('produces independent deterministic stream seeds across experiments', () => {
    const seeds = new Set<number>();
    for (let i = 0; i < 200; i++) {
      seeds.add(createStreamSeed(42, i));
    }
    expect(seeds.size).toBe(200);
  });
});

describe('4. Backtesting Chronological Ordering, Leakage Prevention & Overfitting Detection', () => {
  it('prevents future-data leakage even if imported records arrive in reverse timestamp order', () => {
    const syn = generateSyntheticDataset({ category: 'crash', count: 100, seed: 303 });
    const asc = runHistoricalBacktest({
      datasetId: 'ds_asc',
      datasetName: 'Ascending',
      provenance: 'synthetic',
      gameCategory: 'crash',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 1000,
      trainRatio: 0.6,
      validationRatio: 0.2,
      walkForwardWindows: 4,
      records: syn.records.map((r) => ({ roundId: r.roundId, value: r.value, timestamp: r.timestamp })),
    });

    const reversedRecords = [...syn.records]
      .reverse()
      .map((r) => ({ roundId: r.roundId, value: r.value, timestamp: r.timestamp }));
    const rev = runHistoricalBacktest({
      datasetId: 'ds_rev',
      datasetName: 'Reversed Input',
      provenance: 'synthetic',
      gameCategory: 'crash',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 1000,
      trainRatio: 0.6,
      validationRatio: 0.2,
      walkForwardWindows: 4,
      records: reversedRecords,
    });

    expect(rev.trainMetrics).toEqual(asc.trainMetrics);
    expect(rev.validationMetrics).toEqual(asc.validationMetrics);
    expect(rev.outOfSampleMetrics).toEqual(asc.outOfSampleMetrics);
    expect(rev.walkForwardWindows).toEqual(asc.walkForwardWindows);
  });

  it('flags positive overfittingScore when training outperforms out-of-sample and rejects train+val > 0.90', () => {
    // Construct 100 chronological points: first 80 win at 2x (value=3.0), last 20 lose (value=1.1)
    const records = Array.from({ length: 100 }, (_, i) => ({
      roundId: `r_${i + 1}`,
      value: i < 80 ? 3.0 : 1.1,
      timestamp: new Date(1_700_000_000_000 + i * 60_000).toISOString(),
    }));
    const bt = runHistoricalBacktest({
      datasetId: 'ds_overfit',
      datasetName: 'Overfit Test',
      provenance: 'synthetic',
      gameCategory: 'crash',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 1000,
      trainRatio: 0.6,
      validationRatio: 0.2,
      walkForwardWindows: 4,
      records,
    });

    expect(bt.trainMetrics.roiPct).toBeGreaterThan(0);
    expect(bt.outOfSampleMetrics.roiPct).toBeLessThan(0);
    expect(bt.overfittingScore).toBeGreaterThan(50);
    expect(bt.stabilityIndex).toBeLessThan(0.5);

    const invalidSplit = BacktestRequestSchema.safeParse({
      datasetId: 'ds_bad_split',
      datasetName: 'Bad Split',
      provenance: 'synthetic',
      gameCategory: 'crash',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 1000,
      trainRatio: 0.7,
      validationRatio: 0.3,
      records,
    });
    expect(invalidSplit.success).toBe(false);
  });
});

describe('5. Statistical Engine Independent Reference Verification', () => {
  it('matches hand-computed mean, median, mode, variance, SD, percentiles, and 95% CI', () => {
    // Classic sample: [2, 4, 4, 4, 5, 5, 7, 9]
    // n=8, sum=40, mean=5.0, median=(4+5)/2=4.5, mode=4.0
    // sqDiffs = 9+1+1+1+0+0+4+16 = 32 -> sample variance = 32/7 = 4.57142857, sd = 2.1380899
    // se = 2.1380899 / sqrt(8) = 0.7559289 -> CI95 = [5 - 1.96*0.7559289, 5 + 1.96*0.7559289] = [3.5184, 6.4816]
    const sample = [9, 2, 5, 4, 7, 4, 5, 4];
    const stats = analyzeObservations(sample, 'dice');

    expect(stats.count).toBe(8);
    expect(stats.mean).toBe(5);
    expect(stats.median).toBe(4.5);
    expect(stats.mode).toBe(4);
    expect(stats.variance).toBeCloseTo(32 / 7, 4);
    expect(stats.stdDev).toBeCloseTo(Math.sqrt(32 / 7), 4);
    expect(stats.ci95Mean[0]).toBeCloseTo(3.5184, 3);
    expect(stats.ci95Mean[1]).toBeCloseTo(6.4816, 3);
    expect(stats.percentiles.p25).toBeCloseTo(4, 4);
    expect(stats.percentiles.p50).toBeCloseTo(4.5, 4);
    expect(stats.percentiles.p75).toBeCloseTo(5.5, 4);
  });

  it('matches hand-computed lag-1 autocorrelation, runs test signs, and Chi-square baseline acceptance/rejection', () => {
    // Monotonic increasing [1, 2, 3, 4, 5]: mean=3, den=10, num=(-2)(-1)+(-1)(0)+0(1)+1(2)=4 -> r1 = 0.4
    const mono = analyzeObservations([1, 2, 3, 4, 5], 'dice');
    expect(mono.lag1Autocorrelation).toBeCloseTo(0.4, 4);

    // Clustered [1,1,1,1,10,10,10,10]: 2 runs (expected 5), strong negative runsTestZ
    const clustered = analyzeObservations([1, 1, 1, 1, 10, 10, 10, 10], 'dice');
    expect(clustered.runsTestZ).toBeLessThan(-2.0);

    // Alternating [1,10,1,10,1,10,1,10]: 8 runs (expected 5), strong positive runsTestZ
    const alternating = analyzeObservations([1, 10, 1, 10, 1, 10, 1, 10], 'dice');
    expect(alternating.runsTestZ).toBeGreaterThan(2.0);

    // Chi-square: fair 1000-point synthetic crash sample should be consistent with 1% baseline
    const syn = generateSyntheticDataset({ category: 'crash', count: 1000, seed: 8080, houseEdge: 0.01 });
    expect(syn.stats.chiSquare).toBeDefined();
    expect(syn.stats.chiSquare!.consistentWithBaseline).toBe(true);
    expect(syn.stats.chiSquare!.pValueApprox).toBeGreaterThanOrEqual(0.05);

    // Skewed bust-only crash sample (100 rounds all 1.01x) must reject baseline strongly
    const skewed = analyzeObservations(new Array(100).fill(1.01), 'crash');
    expect(skewed.chiSquare).toBeDefined();
    expect(skewed.chiSquare!.consistentWithBaseline).toBe(false);
    expect(skewed.chiSquare!.pValueApprox).toBeLessThan(0.001);
  });
});
