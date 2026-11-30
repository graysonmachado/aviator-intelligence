import { getGameModel } from './games';
import { createInitialStrategyState, stepStrategyRound } from './strategy';
import type {
  BacktestRequest,
  BacktestResultPayload,
  GameCategory,
  PartitionMetrics,
  StrategyConfig,
} from './types';

function runPartitionBacktest(
  label: string,
  values: number[],
  startIndex: number,
  endIndex: number,
  category: GameCategory,
  strategy: StrategyConfig,
  startingBankroll: number
): {
  metrics: PartitionMetrics;
  curve: Array<{ index: number; bankroll: number; drawdownPct: number }>;
} {
  const model = getGameModel(category);
  let state = createInitialStrategyState(startingBankroll, strategy);
  let wins = 0;
  let curLossStreak = 0;
  let maxLossStreak = 0;
  const roundReturns: number[] = [];
  const curve: Array<{ index: number; bankroll: number; drawdownPct: number }> = [];

  for (let i = 0; i < values.length; i++) {
    if (state.stopReason !== 'none') {
      break;
    }
    const evaluation = model.evaluateObservedOutcome(values[i], state.currentTargetMultiplier);
    const prevBankroll = state.bankroll;
    const { nextState, netDelta } = stepStrategyRound(
      state,
      strategy,
      evaluation.won,
      evaluation.grossMultiplier
    );
    state = nextState;

    if (prevBankroll > 0) {
      roundReturns.push(netDelta / prevBankroll);
    }

    if (evaluation.won) {
      wins++;
      curLossStreak = 0;
    } else {
      curLossStreak++;
      if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
    }

    const dd =
      state.peakBankroll > 0
        ? ((state.peakBankroll - state.bankroll) / state.peakBankroll) * 100
        : 0;
    curve.push({
      index: startIndex + i + 1,
      bankroll: Number(state.bankroll.toFixed(2)),
      drawdownPct: Number(dd.toFixed(2)),
    });
  }

  const roundsExecuted = state.roundsExecuted;
  const netReturn = state.bankroll - startingBankroll;
  const roiPct = startingBankroll > 0 ? (netReturn / startingBankroll) * 100 : 0;
  const meanRet =
    roundReturns.length > 0 ? roundReturns.reduce((a, b) => a + b, 0) / roundReturns.length : 0;
  const stdRet =
    roundReturns.length > 1
      ? Math.sqrt(
          roundReturns.reduce((a, r) => a + Math.pow(r - meanRet, 2), 0) / (roundReturns.length - 1)
        )
      : 0;
  const sharpeProxy = stdRet > 0 ? (meanRet / stdRet) * Math.sqrt(roundReturns.length) : 0;

  return {
    metrics: {
      label,
      roundsCount: roundsExecuted,
      startIndex,
      endIndex,
      finalBankroll: Number(state.bankroll.toFixed(2)),
      netReturn: Number(netReturn.toFixed(2)),
      roiPct: Number(roiPct.toFixed(2)),
      winRatePct: roundsExecuted > 0 ? Number(((wins / roundsExecuted) * 100).toFixed(2)) : 0,
      maxDrawdownPct: Number(state.maxDrawdownPct.toFixed(2)),
      maxLossStreak,
      sharpeProxy: Number(sharpeProxy.toFixed(3)),
    },
    curve,
  };
}

/**
 * Strict chronological backtester: partitions observations sequentially into
 * Train -> Validation -> Out-of-Sample Test without shuffling or future-data leakage.
 */
export function runHistoricalBacktest(req: BacktestRequest): BacktestResultPayload {
  const indexedRecords = req.records.map((r, idx) => ({
    value: r.value,
    idx,
    ts: Date.parse(r.timestamp),
  }));
  const allValidTimestamps = indexedRecords.every((r) => Number.isFinite(r.ts));
  if (allValidTimestamps) {
    indexedRecords.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.idx - b.idx));
  }

  const n = indexedRecords.length;
  const values = indexedRecords.map((r) => r.value);

  const trainEnd = Math.max(5, Math.floor(n * req.trainRatio));
  const valEnd = Math.max(trainEnd + 5, Math.floor(n * (req.trainRatio + req.validationRatio)));
  const testRatio = Number(Math.max(0.1, 1 - req.trainRatio - req.validationRatio).toFixed(4));

  const trainSlice = values.slice(0, trainEnd);
  const valSlice = values.slice(trainEnd, Math.min(n - 3, valEnd));
  const oosSlice = values.slice(Math.min(n - 3, valEnd));

  const trainRes = runPartitionBacktest(
    'Training Set',
    trainSlice,
    0,
    trainEnd - 1,
    req.gameCategory,
    req.strategy,
    req.startingBankroll
  );
  const valRes = runPartitionBacktest(
    'Validation Set',
    valSlice,
    trainEnd,
    trainEnd + valSlice.length - 1,
    req.gameCategory,
    req.strategy,
    req.startingBankroll
  );
  const oosRes = runPartitionBacktest(
    'Out-of-Sample Test',
    oosSlice,
    trainEnd + valSlice.length,
    n - 1,
    req.gameCategory,
    req.strategy,
    req.startingBankroll
  );

  // Walk-forward non-overlapping chronological windows
  const wfCount = Math.min(req.walkForwardWindows, Math.max(2, Math.floor(n / 10)));
  const windowSize = Math.floor(n / wfCount);
  const walkForwardWindows: PartitionMetrics[] = [];
  for (let w = 0; w < wfCount; w++) {
    const start = w * windowSize;
    const end = w === wfCount - 1 ? n : (w + 1) * windowSize;
    const slice = values.slice(start, end);
    const res = runPartitionBacktest(
      `Window ${w + 1}`,
      slice,
      start,
      end - 1,
      req.gameCategory,
      req.strategy,
      req.startingBankroll
    );
    walkForwardWindows.push(res.metrics);
  }

  // Overfitting score: measures positive bias in Train ROI relative to Out-of-Sample ROI
  const roiGap = Math.max(0, trainRes.metrics.roiPct - oosRes.metrics.roiPct);
  const overfittingScore = Number(Math.min(100, roiGap * 1.5).toFixed(2));

  // Stability index: 1 / (1 + stdev of walk-forward ROIs / 10)
  const wfRois = walkForwardWindows.map((w) => w.roiPct);
  const wfMean = wfRois.reduce((a, b) => a + b, 0) / wfRois.length;
  const wfStd =
    wfRois.length > 1
      ? Math.sqrt(wfRois.reduce((a, r) => a + Math.pow(r - wfMean, 2), 0) / (wfRois.length - 1))
      : 0;
  const stabilityIndex = Number((1 / (1 + wfStd / 15)).toFixed(3));

  const combinedCurve = [
    ...trainRes.curve.map((p) => ({ ...p, partition: 'train' as const })),
    ...valRes.curve.map((p) => ({ ...p, partition: 'validation' as const })),
    ...oosRes.curve.map((p) => ({ ...p, partition: 'out_of_sample' as const })),
  ];

  // Downsample curve to <= 200 points
  const step = Math.max(1, Math.floor(combinedCurve.length / 200));
  const equityCurveSample = combinedCurve.filter((_, idx) => idx % step === 0 || idx === combinedCurve.length - 1);

  return {
    datasetId: req.datasetId,
    datasetName: req.datasetName,
    provenance: req.provenance,
    strategyId: req.strategy.id,
    strategyName: req.strategy.name,
    gameCategory: req.gameCategory,
    splitConfig: {
      trainRatio: req.trainRatio,
      validationRatio: req.validationRatio,
      testRatio,
      totalRecords: n,
    },
    trainMetrics: trainRes.metrics,
    validationMetrics: valRes.metrics,
    outOfSampleMetrics: oosRes.metrics,
    walkForwardWindows,
    overfittingScore,
    stabilityIndex,
    equityCurveSample,
    disclaimer:
      'Historical backtest results evaluate past sequences chronologically with strict out-of-sample separation. They do not predict future random outcomes or guarantee positive returns.',
  };
}
