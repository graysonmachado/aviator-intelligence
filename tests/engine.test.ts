import { describe, expect, it } from 'vitest';
import { runHistoricalBacktest } from '../src/engine/backtester';
import { generateSyntheticDataset, parseCsvOrJsonDataset } from '../src/engine/dataParser';
import { getGameModel } from '../src/engine/games';
import { createStreamSeed, SeededRandom } from '../src/engine/prng';
import { runMonteCarloSimulation } from '../src/engine/simulator';
import { analyzeObservations } from '../src/engine/statistics';
import {
  createInitialStrategyState,
  PRESET_STRATEGIES,
  stepStrategyRound,
} from '../src/engine/strategy';
import {
  BacktestRequestSchema,
  SimulationRequestSchema,
  StrategyConfigSchema,
} from '../src/engine/types';

describe('Multi-Game Probability & Expected Value Calculations', () => {
  it('computes exact Crash win probability, payout, and negative EV', () => {
    const crash = getGameModel('crash');
    const m = crash.calculateTheoreticalMetrics(2.0, { houseEdge: 0.01 });
    expect(m.winProbability).toBeCloseTo(0.495, 5);
    expect(m.payoutMultiplier).toBe(2.0);
    expect(m.expectedValuePerUnit).toBeCloseTo(-0.01, 5);
    expect(m.theoreticalRtp).toBeCloseTo(0.99, 5);
  });

  it('computes exact European and American Roulette probabilities and house edge', () => {
    const roulette = getGameModel('roulette');
    const euro = roulette.calculateTheoreticalMetrics(2.0, {
      wheelType: 'european',
      rouletteBetType: 'red_black',
    });
    expect(euro.winProbability).toBeCloseTo(18 / 37, 6);
    expect(euro.houseEdge).toBeCloseTo(1 / 37, 6);

    const amer = roulette.calculateTheoreticalMetrics(2.0, {
      wheelType: 'american',
      rouletteBetType: 'red_black',
    });
    expect(amer.winProbability).toBeCloseTo(18 / 38, 6);
    expect(amer.houseEdge).toBeCloseTo(2 / 38, 6);
  });

  it('computes exact Dice Over/Under payout and EV', () => {
    const dice = getGameModel('dice');
    const m = dice.calculateTheoreticalMetrics(2.0, {
      diceDirection: 'under',
      diceTarget: 49.5,
      houseEdge: 0.01,
    });
    expect(m.winProbability).toBeCloseTo(0.495, 5);
    expect(m.payoutMultiplier).toBeCloseTo(2.0, 4);
    expect(m.expectedValuePerUnit).toBeCloseTo(-0.01, 4);
  });

  it('computes exact Slots combinatorial RTP and Cards conditional probability', () => {
    const slots = getGameModel('slots');
    const sMetrics = slots.calculateTheoreticalMetrics(1, { houseEdge: 0.04 });
    expect(sMetrics.theoreticalRtp).toBeCloseTo(0.96, 4);
    expect(sMetrics.winProbability).toBeGreaterThan(0);

    const cards = getGameModel('cards');
    const cMetrics = cards.calculateTheoreticalMetrics(2, {
      deckCount: 2,
      cardTargetRank: 8,
      houseEdge: 0.02,
    });
    // Ranks 9,10,J,Q,K,A = 6 out of 13
    expect(cMetrics.winProbability).toBeCloseTo(6 / 13, 5);
    expect(cMetrics.expectedValuePerUnit).toBeCloseTo(-0.02, 3);
  });
});

describe('Virtual Bankroll, Strategy Mechanics & Stop-Loss', () => {
  it('applies fixed stake updates and tracks maximum drawdown accurately', () => {
    const strat = { ...PRESET_STRATEGIES[0], baseStake: 50, stopLoss: 0, profitTarget: 0 };
    let state = createInitialStrategyState(1000, strat);

    // Loss (-50 -> 950, DD = 5%)
    state = stepStrategyRound(state, strat, false, 0).nextState;
    expect(state.bankroll).toBe(950);
    expect(state.maxDrawdownAmount).toBe(50);
    expect(state.maxDrawdownPct).toBeCloseTo(5, 2);

    // Loss (-50 -> 900, DD = 10%)
    state = stepStrategyRound(state, strat, false, 0).nextState;
    expect(state.bankroll).toBe(900);
    expect(state.maxDrawdownAmount).toBe(100);
    expect(state.maxDrawdownPct).toBeCloseTo(10, 2);

    // Win at 2x (+50 -> 950, max DD stays 100)
    state = stepStrategyRound(state, strat, true, 2.0).nextState;
    expect(state.bankroll).toBe(950);
    expect(state.maxDrawdownAmount).toBe(100);
  });

  it('applies percentage stake sizing dynamically', () => {
    const strat = {
      ...PRESET_STRATEGIES[3],
      stakeMode: 'percentage' as const,
      stakePercentage: 10,
      maxBankrollExposurePct: 50,
    };
    const state = createInitialStrategyState(1000, strat);
    const step1 = stepStrategyRound(state, strat, false, 0);
    expect(step1.stakeUsed).toBe(100);
    expect(step1.nextState.bankroll).toBe(900);

    const step2 = stepStrategyRound(step1.nextState, strat, false, 0);
    expect(step2.stakeUsed).toBe(90);
    expect(step2.nextState.bankroll).toBe(810);
  });

  it('triggers virtual stop-loss immediately when threshold is breached', () => {
    const strat = { ...PRESET_STRATEGIES[0], baseStake: 100, stopLoss: 200 };
    let state = createInitialStrategyState(1000, strat);
    state = stepStrategyRound(state, strat, false, 0).nextState;
    expect(state.stopReason).toBe('none');
    state = stepStrategyRound(state, strat, false, 0).nextState;
    expect(state.bankroll).toBe(800);
    expect(state.stopReason).toBe('stop_loss');
  });
});

describe('Monte Carlo Reproducibility & Independent Streams', () => {
  it('produces identical results for identical seeds and different results for different seeds', () => {
    const baseReq = {
      gameCategory: 'crash' as const,
      modelId: 'crash-aviator-v1',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 1000,
      roundsPerExperiment: 200,
      experimentsCount: 25,
      seed: 1337,
    };

    const runA = runMonteCarloSimulation(baseReq);
    const runB = runMonteCarloSimulation(baseReq);
    const runC = runMonteCarloSimulation({ ...baseReq, seed: 9999 });

    expect(runA.summary).toEqual(runB.summary);
    expect(runA.trajectorySample).toEqual(runB.trajectorySample);
    expect(runA.summary.meanFinalBankroll).not.toBe(runC.summary.meanFinalBankroll);
  });

  it('derives distinct deterministic stream seeds per experiment', () => {
    const s0 = createStreamSeed(42, 0);
    const s1 = createStreamSeed(42, 1);
    expect(s0).not.toBe(s1);
    const r0 = new SeededRandom(s0).next();
    const r0Copy = new SeededRandom(createStreamSeed(42, 0)).next();
    expect(r0).toBe(r0Copy);
  });
});

describe('Historical Data Parsing, Missing Data & Statistics', () => {
  it('parses CSV datasets and filters missing, duplicate, and invalid records', () => {
    const csv = [
      'roundId,multiplier,timestamp',
      'r1,1.45,2026-01-01T00:00:00Z',
      'r2,,2026-01-01T00:01:00Z',
      'r1,2.50,2026-01-01T00:02:00Z',
      'r3,0.50,2026-01-01T00:03:00Z',
      'r4,3.20,2026-01-01T00:04:00Z',
      'r5,2.10,2026-01-01T00:05:00Z',
    ].join('\n');

    const parsed = parseCsvOrJsonDataset(csv, 'csv', 'crash');
    expect(parsed.totalRows).toBe(6);
    expect(parsed.validCount).toBe(3);
    expect(parsed.missingCount).toBe(1);
    expect(parsed.duplicateCount).toBe(1);
    expect(parsed.invalidCount).toBe(1);
    expect(parsed.stats.mean).toBeCloseTo((1.45 + 3.2 + 2.1) / 3, 3);
  });

  it('computes statistical diagnostics on synthetic crash observations', () => {
    const syn = generateSyntheticDataset({ category: 'crash', count: 200, seed: 77 });
    const stats = analyzeObservations(
      syn.records.map((r) => r.value),
      'crash'
    );
    expect(stats.count).toBe(200);
    expect(stats.histogram.length).toBe(7);
    expect(stats.chiSquare).toBeDefined();
    expect(stats.crashSpecific).toBeDefined();
  });
});

describe('Chronological Out-of-Sample Backtesting', () => {
  it('partitions strictly chronologically with non-overlapping train/val/OOS indices', () => {
    const syn = generateSyntheticDataset({ category: 'crash', count: 120, seed: 101 });
    const bt = runHistoricalBacktest({
      datasetId: 'ds_test',
      datasetName: 'Test Dataset',
      provenance: 'synthetic',
      gameCategory: 'crash',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 1000,
      trainRatio: 0.6,
      validationRatio: 0.2,
      walkForwardWindows: 4,
      records: syn.records.map((r) => ({
        roundId: r.roundId,
        value: r.value,
        timestamp: r.timestamp,
      })),
    });

    expect(bt.trainMetrics.endIndex).toBeLessThan(bt.validationMetrics.startIndex);
    expect(bt.validationMetrics.endIndex).toBeLessThan(bt.outOfSampleMetrics.startIndex);
    expect(bt.walkForwardWindows.length).toBe(4);
    expect(bt.stabilityIndex).toBeGreaterThan(0);
    expect(bt.stabilityIndex).toBeLessThanOrEqual(1);
  });
});

describe('Zod Schema & Tool-Call Validation', () => {
  it('rejects invalid simulation workloads and invalid strategy configurations', () => {
    const badStrategy = StrategyConfigSchema.safeParse({
      ...PRESET_STRATEGIES[0],
      targetMultiplier: 0.5, // invalid < 1.01
    });
    expect(badStrategy.success).toBe(false);

    const badSim = SimulationRequestSchema.safeParse({
      gameCategory: 'crash',
      modelId: 'crash-aviator-v1',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 5, // invalid < 10
      roundsPerExperiment: 100,
      experimentsCount: 10,
      seed: 42,
    });
    expect(badSim.success).toBe(false);

    const badBacktest = BacktestRequestSchema.safeParse({
      datasetId: 'ds_1',
      datasetName: 'Too Small',
      provenance: 'synthetic',
      gameCategory: 'crash',
      strategy: PRESET_STRATEGIES[0],
      startingBankroll: 1000,
      records: [{ roundId: '1', value: 2.0, timestamp: '2026-01-01' }], // < 20 min
    });
    expect(badBacktest.success).toBe(false);
  });
});
