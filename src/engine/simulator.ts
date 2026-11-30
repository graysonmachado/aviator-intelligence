import { getGameModel } from './games';
import { createStreamSeed, SeededRandom } from './prng';
import { createInitialStrategyState, stepStrategyRound } from './strategy';
import type {
  GameCategory,
  GameModelParameters,
  HistogramBin,
  RiskMetrics,
  SimulationRequest,
  SimulationResultPayload,
  SimulationTrajectoryPoint,
  StrategyConfig,
} from './types';

function computePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const w = idx - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

export function runMonteCarloSimulation(
  req: SimulationRequest,
  jobId = `job_${Date.now()}`,
  onProgress?: (completedRounds: number, totalRounds: number) => void
): SimulationResultPayload {
  const model = getGameModel(req.gameCategory);
  const {
    startingBankroll,
    roundsPerExperiment,
    experimentsCount,
    seed,
    strategy,
    modelParams,
  } = req;

  const totalTargetRounds = roundsPerExperiment * experimentsCount;
  const sampleGridSize = Math.min(120, roundsPerExperiment);
  const sampleStep = Math.max(1, Math.floor(roundsPerExperiment / sampleGridSize));

  // Matrix of sampled bankrolls across experiments for percentile fan chart
  const sampledStepRounds: number[] = [];
  for (let r = sampleStep; r <= roundsPerExperiment; r += sampleStep) {
    sampledStepRounds.push(r);
  }
  if (sampledStepRounds[sampledStepRounds.length - 1] !== roundsPerExperiment) {
    sampledStepRounds.push(roundsPerExperiment);
  }

  const trajectoriesByStep: number[][] = sampledStepRounds.map(() => []);
  const firstExpTrajectory: number[] = [];
  const firstExpDrawdowns: number[] = [];

  const finalBankrolls: number[] = [];
  const maxDrawdownAmounts: number[] = [];
  const maxDrawdownPcts: number[] = [];
  const maxLossStreaks: number[] = [];
  const lossStreakHistogram = new Map<number, number>();

  let totalRoundsExecuted = 0;
  let totalWins = 0;
  let totalLosses = 0;
  let ruinedCount = 0;
  let stopLossTriggeredCount = 0;
  let profitTargetTriggeredCount = 0;

  for (let exp = 0; exp < experimentsCount; exp++) {
    const streamSeed = createStreamSeed(seed, exp);
    const rng = new SeededRandom(streamSeed);
    const baselineRng = new SeededRandom(createStreamSeed(seed + 7919, exp));

    let state = createInitialStrategyState(startingBankroll, strategy);
    let expMaxLossStreak = 0;
    let curLossStreak = 0;
    let nextSampleIdx = 0;

    for (let round = 1; round <= roundsPerExperiment; round++) {
      if (state.stopReason !== 'none') {
        break;
      }

      const evaluation = model.evaluateRound(
        () => rng.next(),
        state.currentTargetMultiplier,
        modelParams
      );

      const { nextState } = stepStrategyRound(
        state,
        strategy,
        evaluation.won,
        evaluation.grossMultiplier,
        () => baselineRng.next()
      );
      state = nextState;
      totalRoundsExecuted++;

      if (evaluation.won) {
        totalWins++;
        if (curLossStreak > 0) {
          lossStreakHistogram.set(curLossStreak, (lossStreakHistogram.get(curLossStreak) ?? 0) + 1);
          curLossStreak = 0;
        }
      } else {
        totalLosses++;
        curLossStreak++;
        if (curLossStreak > expMaxLossStreak) {
          expMaxLossStreak = curLossStreak;
        }
      }

      while (nextSampleIdx < sampledStepRounds.length && round >= sampledStepRounds[nextSampleIdx]) {
        trajectoriesByStep[nextSampleIdx].push(state.bankroll);
        if (exp === 0) {
          firstExpTrajectory.push(state.bankroll);
          const dd =
            state.peakBankroll > 0
              ? ((state.peakBankroll - state.bankroll) / state.peakBankroll) * 100
              : 0;
          firstExpDrawdowns.push(Number(dd.toFixed(2)));
        }
        nextSampleIdx++;
      }
    }

    if (curLossStreak > 0) {
      lossStreakHistogram.set(curLossStreak, (lossStreakHistogram.get(curLossStreak) ?? 0) + 1);
    }

    // Fill remaining sample points if stopped early
    while (nextSampleIdx < sampledStepRounds.length) {
      trajectoriesByStep[nextSampleIdx].push(state.bankroll);
      if (exp === 0) {
        firstExpTrajectory.push(state.bankroll);
        firstExpDrawdowns.push(Number(state.maxDrawdownPct.toFixed(2)));
      }
      nextSampleIdx++;
    }

    finalBankrolls.push(state.bankroll);
    maxDrawdownAmounts.push(state.maxDrawdownAmount);
    maxDrawdownPcts.push(state.maxDrawdownPct);
    maxLossStreaks.push(expMaxLossStreak);

    if (state.bankroll < 0.01 || state.stopReason === 'bankroll_exhausted') {
      ruinedCount++;
    }
    if (state.stopReason === 'stop_loss') {
      stopLossTriggeredCount++;
    }
    if (state.stopReason === 'profit_target') {
      profitTargetTriggeredCount++;
    }

    if (onProgress && (exp % Math.max(1, Math.floor(experimentsCount / 10)) === 0 || exp === experimentsCount - 1)) {
      onProgress((exp + 1) * roundsPerExperiment, totalTargetRounds);
    }
  }

  const sortedFinals = [...finalBankrolls].sort((a, b) => a - b);
  const meanFinal = finalBankrolls.reduce((a, b) => a + b, 0) / experimentsCount;
  const medianFinal = computePercentile(sortedFinals, 50);
  const bestFinal = sortedFinals[sortedFinals.length - 1] ?? startingBankroll;
  const worstFinal = sortedFinals[0] ?? startingBankroll;

  const varianceFinal =
    experimentsCount > 1
      ? finalBankrolls.reduce((acc, v) => acc + Math.pow(v - meanFinal, 2), 0) / (experimentsCount - 1)
      : 0;
  const volatilityStdDev = Math.sqrt(varianceFinal);
  const se = volatilityStdDev / Math.sqrt(experimentsCount);
  const ci95FinalBankroll: [number, number] = [
    Number((meanFinal - 1.96 * se).toFixed(2)),
    Number((meanFinal + 1.96 * se).toFixed(2)),
  ];

  const maxDrawdownAmount = Math.max(...maxDrawdownAmounts, 0);
  const maxDrawdownPct = Math.max(...maxDrawdownPcts, 0);
  const meanNetReturn = meanFinal - startingBankroll;
  const meanRoiPct = (meanNetReturn / startingBankroll) * 100;

  // Build trajectory fan chart
  const trajectorySample: SimulationTrajectoryPoint[] = sampledStepRounds.map((roundNum, idx) => {
    const vals = [...trajectoriesByStep[idx]].sort((a, b) => a - b);
    return {
      round: roundNum,
      medianBankroll: Number(computePercentile(vals, 50).toFixed(2)),
      p10Bankroll: Number(computePercentile(vals, 10).toFixed(2)),
      p90Bankroll: Number(computePercentile(vals, 90).toFixed(2)),
      sampleBankroll: Number((firstExpTrajectory[idx] ?? startingBankroll).toFixed(2)),
      drawdownPct: Number((firstExpDrawdowns[idx] ?? 0).toFixed(2)),
    };
  });

  // Final bankroll histogram
  const binCount = 10;
  const minBin = worstFinal;
  const maxBin = Math.max(bestFinal, minBin + 1);
  const binWidth = (maxBin - minBin) / binCount;
  const distributionSample: HistogramBin[] = [];
  for (let b = 0; b < binCount; b++) {
    const lo = minBin + b * binWidth;
    const hi = b === binCount - 1 ? maxBin + 1e-6 : minBin + (b + 1) * binWidth;
    const count = finalBankrolls.filter((v) => v >= lo && v < hi).length;
    distributionSample.push({
      label: `${Math.round(lo)}-${Math.round(lo + binWidth)}`,
      min: Number(lo.toFixed(2)),
      max: Number((lo + binWidth).toFixed(2)),
      count,
      frequency: Number((count / experimentsCount).toFixed(4)),
    });
  }

  const lossStreakDistribution = Array.from(lossStreakHistogram.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(0, 20)
    .map(([streakLength, count]) => ({ streakLength, count }));

  return {
    jobId,
    gameCategory: req.gameCategory,
    gameModelName: model.definition.name,
    modelVersion: model.definition.version,
    strategyId: strategy.id,
    strategyName: strategy.name,
    datasetId: req.datasetId ?? '',
    seed,
    roundsPerExperiment,
    experimentsCount,
    parameters: {
      startingBankroll,
      modelParams: modelParams ?? model.definition.parameters,
      strategy,
    },
    summary: {
      startingBankroll,
      meanFinalBankroll: Number(meanFinal.toFixed(2)),
      medianFinalBankroll: Number(medianFinal.toFixed(2)),
      bestFinalBankroll: Number(bestFinal.toFixed(2)),
      worstFinalBankroll: Number(worstFinal.toFixed(2)),
      meanNetReturn: Number(meanNetReturn.toFixed(2)),
      meanRoiPct: Number(meanRoiPct.toFixed(3)),
      maxDrawdownAmount: Number(maxDrawdownAmount.toFixed(2)),
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      ruinProbabilityPct: Number(((ruinedCount / experimentsCount) * 100).toFixed(2)),
      volatilityStdDev: Number(volatilityStdDev.toFixed(2)),
      ci95FinalBankroll,
      totalRoundsExecuted,
      totalWins,
      totalLosses,
      winRatePct:
        totalRoundsExecuted > 0 ? Number(((totalWins / totalRoundsExecuted) * 100).toFixed(2)) : 0,
      averageMaxLossStreak: Number(
        (maxLossStreaks.reduce((a, b) => a + b, 0) / experimentsCount).toFixed(2)
      ),
      worstLossStreakObserved: Math.max(...maxLossStreaks, 0),
      stopLossTriggeredCount,
      profitTargetTriggeredCount,
    },
    trajectorySample,
    distributionSample,
    lossStreakDistribution,
  };
}

export function compareStrategiesSimulation(params: {
  gameCategory: GameCategory;
  modelParams?: Partial<GameModelParameters>;
  strategies: StrategyConfig[];
  startingBankroll: number;
  roundsPerExperiment: number;
  experimentsCount: number;
  seed: number;
}) {
  const model = getGameModel(params.gameCategory);
  return params.strategies.map((strategy) => {
    const result = runMonteCarloSimulation({
      gameCategory: params.gameCategory,
      modelId: model.definition.id,
      modelParams: params.modelParams,
      strategy,
      startingBankroll: params.startingBankroll,
      roundsPerExperiment: params.roundsPerExperiment,
      experimentsCount: params.experimentsCount,
      seed: params.seed,
    });
    return {
      strategyId: strategy.id,
      strategyName: strategy.name,
      summary: result.summary,
    };
  });
}

function standardNormalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const poly =
    d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - poly : poly;
}

export function calculateRiskMetrics(params: {
  gameCategory: GameCategory;
  startingBankroll: number;
  currentBankroll: number;
  stakeAmount: number;
  targetMultiplier: number;
  horizonRounds: number;
  houseEdge?: number;
}): RiskMetrics {
  const model = getGameModel(params.gameCategory);
  const theory = model.calculateTheoreticalMetrics(params.targetMultiplier, {
    houseEdge: params.houseEdge,
  });

  const stakeRatio = Math.min(1, params.stakeAmount / Math.max(1, params.startingBankroll));
  const units = Math.max(0, Math.floor(params.currentBankroll / Math.max(0.01, params.stakeAmount)));

  // Analytical finite-horizon Risk of Ruin with absorbing lower barrier at 0 via Reflection Principle
  const p = theory.winProbability;
  const q = 1 - p;
  const meanStep = theory.expectedValuePerUnit * params.stakeAmount;
  const varStep = Math.max(1e-9, theory.variancePerUnit) * params.stakeAmount * params.stakeAmount;
  const stdStep = Math.sqrt(varStep);
  const horizonStd = stdStep * Math.sqrt(params.horizonRounds);

  let probRuin = 0;
  if (params.currentBankroll <= 0) {
    probRuin = 1;
  } else if (units <= 1) {
    probRuin = q;
  } else if (horizonStd > 0) {
    const b0 = params.currentBankroll;
    const n = params.horizonRounds;
    const z1 = (-b0 - meanStep * n) / horizonStd;
    const z2 = (-b0 + meanStep * n) / horizonStd;
    const p1 = standardNormalCdf(z1);

    // Evaluate exp(-2 * mu * b0 / varStep) * Phi(z2) safely without overflow
    const logExponent = (-2 * meanStep * b0) / varStep;
    let p2 = 0;
    if (z2 >= -5) {
      const boundedExp = Math.exp(Math.min(50, logExponent));
      p2 = boundedExp * standardNormalCdf(z2);
    } else {
      // Mills ratio identity: exp(-2*mu*b0/varStep) * exp(-z2^2/2) === exp(-z1^2/2)
      const absZ2 = Math.abs(z2);
      const millsApprox = 1 / absZ2 - 1 / (absZ2 * absZ2 * absZ2);
      p2 = (0.3989422804014327 * Math.exp((-z1 * z1) / 2)) * Math.max(0, millsApprox);
    }
    probRuin = Math.min(1, Math.max(0, p1 + p2));
  } else {
    probRuin = params.currentBankroll + meanStep * params.horizonRounds <= 0 ? 1 : 0;
  }

  const estimatedRiskOfRuinPct = Number((probRuin * 100).toFixed(2));

  // Schilling (1990) asymptotic expected longest losing streak over N rounds
  const lossStreakExpectedMax =
    q > 0 && q < 1
      ? Math.max(
          1,
          Math.round(
            (Math.log(Math.max(1, params.horizonRounds * p)) + 0.5772156649) / -Math.log(q) - 0.5
          )
        )
      : 1;

  const netProfitLoss = params.currentBankroll - params.startingBankroll;
  const maxDrawdownAmount = Math.max(0, params.startingBankroll - params.currentBankroll);
  const maxDrawdownPct =
    params.startingBankroll > 0 ? (maxDrawdownAmount / params.startingBankroll) * 100 : 0;

  return {
    startingBankroll: params.startingBankroll,
    currentBankroll: params.currentBankroll,
    netProfitLoss: Number(netProfitLoss.toFixed(2)),
    maxLossAmount: Number(maxDrawdownAmount.toFixed(2)),
    maxSessionExposure: Number((stakeRatio * 100).toFixed(2)),
    maxDrawdownAmount: Number(maxDrawdownAmount.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    estimatedRiskOfRuinPct,
    volatility: Number(horizonStd.toFixed(2)),
    lossStreakExpectedMax,
    negativeEvWarning:
      theory.expectedValuePerUnit < 0
        ? `Expected value is ${(theory.expectedValuePerUnit * 100).toFixed(2)}% per unit wagered. Lowering stake size reduces variance and drawdown speed, but does not turn negative expected value positive.`
        : 'Expected value is non-negative under the selected theoretical parameters.',
  };
}
