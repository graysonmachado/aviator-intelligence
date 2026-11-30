import type { StrategyConfig } from './types';

export interface StrategyRoundState {
  bankroll: number;
  startingBankroll: number;
  currentStake: number;
  currentTargetMultiplier: number;
  consecutiveLosses: number;
  consecutiveWins: number;
  roundsExecuted: number;
  peakBankroll: number;
  maxDrawdownAmount: number;
  maxDrawdownPct: number;
  stopReason: 'none' | 'bankroll_exhausted' | 'stop_loss' | 'profit_target' | 'max_consecutive_losses' | 'max_rounds';
}

export function createInitialStrategyState(
  startingBankroll: number,
  strategy: StrategyConfig
): StrategyRoundState {
  return {
    bankroll: startingBankroll,
    startingBankroll,
    currentStake: computeInitialStake(startingBankroll, strategy),
    currentTargetMultiplier: strategy.targetMultiplier,
    consecutiveLosses: 0,
    consecutiveWins: 0,
    roundsExecuted: 0,
    peakBankroll: startingBankroll,
    maxDrawdownAmount: 0,
    maxDrawdownPct: 0,
    stopReason: 'none',
  };
}

export function computeInitialStake(bankroll: number, strategy: StrategyConfig): number {
  const raw =
    strategy.stakeMode === 'percentage'
      ? (bankroll * strategy.stakePercentage) / 100
      : strategy.baseStake;
  const maxAllowed = (bankroll * strategy.maxBankrollExposurePct) / 100;
  return Math.max(0.01, Math.min(bankroll, maxAllowed, raw));
}

export function checkStopConditions(
  state: StrategyRoundState,
  strategy: StrategyConfig
): StrategyRoundState['stopReason'] {
  if (state.bankroll < 0.01) return 'bankroll_exhausted';
  if (state.roundsExecuted >= strategy.maxRounds) return 'max_rounds';

  const netChange = state.bankroll - state.startingBankroll;
  if (strategy.stopLoss > 0 && -netChange >= strategy.stopLoss) {
    return 'stop_loss';
  }
  if (strategy.profitTarget > 0 && netChange >= strategy.profitTarget) {
    return 'profit_target';
  }
  if (
    strategy.maxConsecutiveLosses > 0 &&
    state.consecutiveLosses >= strategy.maxConsecutiveLosses
  ) {
    return 'max_consecutive_losses';
  }
  return 'none';
}

export function stepStrategyRound(
  state: StrategyRoundState,
  strategy: StrategyConfig,
  won: boolean,
  grossMultiplier: number,
  rngForRandomBaseline?: () => number
): {
  stakeUsed: number;
  targetUsed: number;
  netDelta: number;
  nextState: StrategyRoundState;
} {
  const maxAllowedByExposure = (state.bankroll * strategy.maxBankrollExposurePct) / 100;
  let stakeUsed = Math.min(state.bankroll, maxAllowedByExposure, state.currentStake);
  if (strategy.stakeMode === 'percentage' && strategy.progressionType === 'flat') {
    stakeUsed = Math.min(state.bankroll, maxAllowedByExposure, (state.bankroll * strategy.stakePercentage) / 100);
  }
  stakeUsed = Math.max(0, Number(stakeUsed.toFixed(4)));

  const targetUsed = state.currentTargetMultiplier;

  const netDelta = won ? stakeUsed * (grossMultiplier - 1) : -stakeUsed;
  const nextBankroll = Math.max(0, Number((state.bankroll + netDelta).toFixed(4)));
  const nextPeak = Math.max(state.peakBankroll, nextBankroll);
  const drawdownAmt = Math.max(0, nextPeak - nextBankroll);
  const drawdownPct = nextPeak > 0 ? (drawdownAmt / nextPeak) * 100 : 0;

  const nextConsecLosses = won ? 0 : state.consecutiveLosses + 1;
  const nextConsecWins = won ? state.consecutiveWins + 1 : 0;

  // Next stake calculation
  let nextStake = computeInitialStake(nextBankroll, strategy);
  if (strategy.progressionType === 'progressive') {
    nextStake = won
      ? computeInitialStake(nextBankroll, strategy)
      : Math.min(
          nextBankroll,
          (nextBankroll * strategy.maxBankrollExposurePct) / 100,
          stakeUsed * strategy.progressionFactor
        );
  } else if (strategy.progressionType === 'reverse_progressive') {
    nextStake = won
      ? Math.min(
          nextBankroll,
          (nextBankroll * strategy.maxBankrollExposurePct) / 100,
          stakeUsed * strategy.progressionFactor
        )
      : computeInitialStake(nextBankroll, strategy);
  } else if (strategy.progressionType === 'random_baseline' && rngForRandomBaseline) {
    const randPct = 0.5 + rngForRandomBaseline() * 4.5;
    nextStake = Math.min(
      nextBankroll,
      (nextBankroll * strategy.maxBankrollExposurePct) / 100,
      (nextBankroll * randPct) / 100
    );
  }

  // Cash-out target adjustment for next round
  let nextTarget = strategy.targetMultiplier;
  if (strategy.progressionType === 'random_baseline' && rngForRandomBaseline) {
    nextTarget = Number((1.2 + rngForRandomBaseline() * 3.8).toFixed(2));
  } else if (strategy.cashOutMode === 'variable') {
    const step = strategy.variableStep;
    nextTarget = won
      ? strategy.targetMultiplier
      : Math.max(1.05, Math.min(100, state.currentTargetMultiplier + step));
  }

  const nextState: StrategyRoundState = {
    bankroll: nextBankroll,
    startingBankroll: state.startingBankroll,
    currentStake: Math.max(0.01, Number(nextStake.toFixed(4))),
    currentTargetMultiplier: Number(nextTarget.toFixed(3)),
    consecutiveLosses: nextConsecLosses,
    consecutiveWins: nextConsecWins,
    roundsExecuted: state.roundsExecuted + 1,
    peakBankroll: nextPeak,
    maxDrawdownAmount: Math.max(state.maxDrawdownAmount, drawdownAmt),
    maxDrawdownPct: Math.max(state.maxDrawdownPct, drawdownPct),
    stopReason: 'none',
  };

  nextState.stopReason = checkStopConditions(nextState, strategy);

  return {
    stakeUsed,
    targetUsed,
    netDelta: Number(netDelta.toFixed(4)),
    nextState,
  };
}

export const PRESET_STRATEGIES: StrategyConfig[] = [
  {
    id: 'preset-fixed-stake',
    name: 'Fixed Stake (Baseline 2.00x)',
    description: 'Constant virtual unit stake targeting a 2.00x threshold with flat exposure.',
    gameCategory: 'crash',
    version: '1.0.0',
    stakeMode: 'fixed',
    baseStake: 10,
    stakePercentage: 1,
    cashOutMode: 'fixed',
    targetMultiplier: 2.0,
    variableStep: 0,
    progressionType: 'flat',
    progressionFactor: 1,
    maxRounds: 1000,
    stopLoss: 500,
    profitTarget: 1000,
    maxConsecutiveLosses: 0,
    maxBankrollExposurePct: 25,
  },
  {
    id: 'preset-conservative-cashout',
    name: 'Conservative Cash-Out (1.35x)',
    description: 'High hit-frequency low-multiplier threshold (1.35x) to study drawdown frequency under 1% house edge.',
    gameCategory: 'crash',
    version: '1.0.0',
    stakeMode: 'fixed',
    baseStake: 10,
    stakePercentage: 1,
    cashOutMode: 'fixed',
    targetMultiplier: 1.35,
    variableStep: 0,
    progressionType: 'flat',
    progressionFactor: 1,
    maxRounds: 1000,
    stopLoss: 400,
    profitTarget: 600,
    maxConsecutiveLosses: 12,
    maxBankrollExposurePct: 20,
  },
  {
    id: 'preset-aggressive-cashout',
    name: 'Aggressive Cash-Out (5.00x)',
    description: 'Heavy-tail target (5.00x) exhibiting high variance and extended losing streaks.',
    gameCategory: 'crash',
    version: '1.0.0',
    stakeMode: 'fixed',
    baseStake: 10,
    stakePercentage: 1,
    cashOutMode: 'fixed',
    targetMultiplier: 5.0,
    variableStep: 0,
    progressionType: 'flat',
    progressionFactor: 1,
    maxRounds: 1000,
    stopLoss: 600,
    profitTarget: 2000,
    maxConsecutiveLosses: 35,
    maxBankrollExposurePct: 25,
  },
  {
    id: 'preset-percentage-bankroll',
    name: 'Percentage Bankroll (2% Fractional)',
    description: 'Dynamic fractional sizing at 2% of remaining virtual bankroll per round.',
    gameCategory: 'crash',
    version: '1.0.0',
    stakeMode: 'percentage',
    baseStake: 10,
    stakePercentage: 2,
    cashOutMode: 'fixed',
    targetMultiplier: 2.0,
    variableStep: 0,
    progressionType: 'flat',
    progressionFactor: 1,
    maxRounds: 1000,
    stopLoss: 500,
    profitTarget: 1500,
    maxConsecutiveLosses: 0,
    maxBankrollExposurePct: 10,
  },
  {
    id: 'preset-progressive-stake',
    name: 'Progressive Stake (2.0x Loss Step, Capped)',
    description: 'Research model doubling stake after losses up to bankroll exposure cap; demonstrates tail-risk ruin mechanics.',
    gameCategory: 'crash',
    version: '1.0.0',
    stakeMode: 'fixed',
    baseStake: 5,
    stakePercentage: 0.5,
    cashOutMode: 'fixed',
    targetMultiplier: 2.0,
    variableStep: 0,
    progressionType: 'progressive',
    progressionFactor: 2.0,
    maxRounds: 1000,
    stopLoss: 600,
    profitTarget: 1000,
    maxConsecutiveLosses: 8,
    maxBankrollExposurePct: 25,
  },
  {
    id: 'preset-reverse-progressive',
    name: 'Reverse Progressive Stake (1.5x Win Step)',
    description: 'Increases virtual stake by 1.5x following wins and resets to base stake on loss.',
    gameCategory: 'crash',
    version: '1.0.0',
    stakeMode: 'fixed',
    baseStake: 10,
    stakePercentage: 1,
    cashOutMode: 'fixed',
    targetMultiplier: 1.8,
    variableStep: 0,
    progressionType: 'reverse_progressive',
    progressionFactor: 1.5,
    maxRounds: 1000,
    stopLoss: 500,
    profitTarget: 1200,
    maxConsecutiveLosses: 15,
    maxBankrollExposurePct: 20,
  },
  {
    id: 'preset-random-baseline',
    name: 'Random Baseline (Stochastic Benchmark)',
    description: 'Control benchmark choosing randomized stake fractions and target multipliers each round.',
    gameCategory: 'crash',
    version: '1.0.0',
    stakeMode: 'percentage',
    baseStake: 10,
    stakePercentage: 2,
    cashOutMode: 'variable',
    targetMultiplier: 2.2,
    variableStep: 0.1,
    progressionType: 'random_baseline',
    progressionFactor: 1,
    maxRounds: 1000,
    stopLoss: 500,
    profitTarget: 1000,
    maxConsecutiveLosses: 0,
    maxBankrollExposurePct: 15,
  },
];
