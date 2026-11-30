import { z } from 'zod';

export const GameCategorySchema = z.enum(['crash', 'roulette', 'dice', 'slots', 'cards']);
export type GameCategory = z.infer<typeof GameCategorySchema>;

export const DataProvenanceSchema = z.enum([
  'synthetic',
  'user_imported',
  'publicly_sourced',
  'theoretical_model',
]);
export type DataProvenance = z.infer<typeof DataProvenanceSchema>;

export const StakeModeSchema = z.enum(['fixed', 'percentage']);
export type StakeMode = z.infer<typeof StakeModeSchema>;

export const CashOutModeSchema = z.enum(['fixed', 'variable']);
export type CashOutMode = z.infer<typeof CashOutModeSchema>;

export const ProgressionTypeSchema = z.enum([
  'flat',
  'progressive',
  'reverse_progressive',
  'random_baseline',
]);
export type ProgressionType = z.infer<typeof ProgressionTypeSchema>;

export interface GameModelParameters {
  houseEdge: number; // 0..1 (e.g., 0.01 = 1%)
  maxMultiplier?: number; // Crash cap
  wheelType?: 'european' | 'american'; // Roulette
  rouletteBetType?: 'red_black' | 'even_odd' | 'dozen' | 'straight'; // Roulette
  diceDirection?: 'over' | 'under'; // Dice
  diceTarget?: number; // Dice 0.01..99.98
  reelCount?: number; // Slots 3 or 5
  deckCount?: number; // Cards 1..8
  cardTargetRank?: number; // Cards 2..14 (Ace=14)
}

export interface GameModelDefinition {
  id: string;
  name: string;
  category: GameCategory;
  version: string;
  description: string;
  houseEdge: number;
  theoreticalRtp: number;
  isSynthetic: boolean;
  parameters: GameModelParameters;
  formulas: {
    winProbability: string;
    expectedValue: string;
    payoutRule: string;
  };
}

export interface GameRoundEvaluation {
  outcomeValue: number; // e.g., crash multiplier, roulette pocket, dice roll, slot multiplier, card rank
  outcomeLabel: string;
  won: boolean;
  grossMultiplier: number; // 0 on loss, >=1 on win
  winProbability: number;
  theoreticalEvPerUnit: number;
}

export interface GameModel {
  readonly definition: GameModelDefinition;
  sampleOutcome(rng: () => number, params?: Partial<GameModelParameters>): {
    value: number;
    label: string;
    extra?: Record<string, string | number>;
  };
  evaluateRound(
    rng: () => number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation;
  evaluateObservedOutcome(
    observedValue: number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation;
  calculateTheoreticalMetrics(
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): {
    winProbability: number;
    payoutMultiplier: number;
    expectedValuePerUnit: number;
    houseEdge: number;
    theoreticalRtp: number;
    variancePerUnit: number;
  };
}

export interface DatasetRecord {
  roundId: string;
  value: number;
  timestamp: string;
  label?: string;
  extra?: string;
}

export interface HistogramBin {
  label: string;
  min: number;
  max: number;
  count: number;
  frequency: number;
  expectedFrequency?: number;
}

export interface DatasetStats {
  count: number;
  mean: number;
  median: number;
  mode: number;
  stdDev: number;
  variance: number;
  min: number;
  max: number;
  percentiles: {
    p5: number;
    p10: number;
    p25: number;
    p50: number;
    p75: number;
    p90: number;
    p95: number;
    p99: number;
  };
  ci95Mean: [number, number];
  histogram: HistogramBin[];
  movingAverages: Array<{ index: number; value: number; ma5: number; ma20: number }>;
  lag1Autocorrelation: number;
  runsTestZ: number;
  randomnessAssessment: string;
  outlierCount: number;
  outlierThresholdHigh: number;
  chiSquare?: {
    statistic: number;
    degreesOfFreedom: number;
    pValueApprox: number;
    consistentWithBaseline: boolean;
    note: string;
  };
  crashSpecific?: {
    thresholdRates: Record<string, number>;
    lowMultiplierRate: number; // < 1.20x
    highMultiplierRate: number; // >= 5.00x
    maxConsecutiveBelow2x: number;
    maxConsecutiveAtOrAbove2x: number;
    meanInterArrival2x: number;
    meanInterArrival5x: number;
  };
}

export const StrategyConfigSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  description: z.string().max(600),
  gameCategory: GameCategorySchema,
  version: z.string().min(1).max(32),
  stakeMode: StakeModeSchema,
  baseStake: z.number().positive().max(1_000_000),
  stakePercentage: z.number().positive().max(100),
  cashOutMode: CashOutModeSchema,
  targetMultiplier: z.number().min(1.01).max(10_000),
  variableStep: z.number().min(-50).max(50),
  progressionType: ProgressionTypeSchema,
  progressionFactor: z.number().min(0.1).max(10),
  maxRounds: z.number().int().min(1).max(500_000),
  stopLoss: z.number().min(0).max(10_000_000),
  profitTarget: z.number().min(0).max(100_000_000),
  maxConsecutiveLosses: z.number().int().min(0).max(10_000),
  maxBankrollExposurePct: z.number().positive().max(100),
});

export type StrategyConfig = z.infer<typeof StrategyConfigSchema>;

export const SimulationRequestSchema = z.object({
  gameCategory: GameCategorySchema,
  modelId: z.string().min(1).max(128),
  modelParams: z
    .object({
      houseEdge: z.number().min(0).max(0.5).optional(),
      maxMultiplier: z.number().min(2).max(100_000).optional(),
      wheelType: z.enum(['european', 'american']).optional(),
      rouletteBetType: z.enum(['red_black', 'even_odd', 'dozen', 'straight']).optional(),
      diceDirection: z.enum(['over', 'under']).optional(),
      diceTarget: z.number().min(0.5).max(99.5).optional(),
      reelCount: z.number().int().min(3).max(5).optional(),
      deckCount: z.number().int().min(1).max(8).optional(),
      cardTargetRank: z.number().int().min(2).max(14).optional(),
    })
    .optional(),
  strategy: StrategyConfigSchema,
  startingBankroll: z.number().min(10).max(10_000_000),
  roundsPerExperiment: z.number().int().min(1).max(200_000),
  experimentsCount: z.number().int().min(1).max(500),
  seed: z.number().int(),
  datasetId: z.string().max(128).optional(),
});

export type SimulationRequest = z.infer<typeof SimulationRequestSchema>;

export interface SimulationSummary {
  startingBankroll: number;
  meanFinalBankroll: number;
  medianFinalBankroll: number;
  bestFinalBankroll: number;
  worstFinalBankroll: number;
  meanNetReturn: number;
  meanRoiPct: number;
  maxDrawdownAmount: number;
  maxDrawdownPct: number;
  ruinProbabilityPct: number;
  volatilityStdDev: number;
  ci95FinalBankroll: [number, number];
  totalRoundsExecuted: number;
  totalWins: number;
  totalLosses: number;
  winRatePct: number;
  averageMaxLossStreak: number;
  worstLossStreakObserved: number;
  stopLossTriggeredCount: number;
  profitTargetTriggeredCount: number;
}

export interface SimulationTrajectoryPoint {
  round: number;
  medianBankroll: number;
  p10Bankroll: number;
  p90Bankroll: number;
  sampleBankroll: number;
  drawdownPct: number;
}

export interface SimulationResultPayload {
  jobId: string;
  gameCategory: GameCategory;
  gameModelName: string;
  modelVersion: string;
  strategyId: string;
  strategyName: string;
  datasetId: string;
  seed: number;
  roundsPerExperiment: number;
  experimentsCount: number;
  parameters: Record<string, unknown>;
  summary: SimulationSummary;
  trajectorySample: SimulationTrajectoryPoint[];
  distributionSample: HistogramBin[];
  lossStreakDistribution: Array<{ streakLength: number; count: number }>;
}

export const BacktestRequestSchema = z
  .object({
    datasetId: z.string().min(1).max(128),
    datasetName: z.string().min(1).max(160),
    provenance: DataProvenanceSchema,
    gameCategory: GameCategorySchema,
    strategy: StrategyConfigSchema,
    startingBankroll: z.number().min(10).max(10_000_000),
    trainRatio: z.number().min(0.2).max(0.8).default(0.6),
    validationRatio: z.number().min(0.1).max(0.5).default(0.2),
    walkForwardWindows: z.number().int().min(2).max(12).default(4),
    records: z
      .array(
        z.object({
          roundId: z.string(),
          value: z.number(),
          timestamp: z.string(),
        })
      )
      .min(20)
      .max(5000),
  })
  .refine((d) => d.trainRatio + d.validationRatio <= 0.9, {
    message: 'Train + Validation split cannot exceed 90% (at least 10% Out-of-Sample required).',
  });

export type BacktestRequest = z.infer<typeof BacktestRequestSchema>;

export interface PartitionMetrics {
  label: string;
  roundsCount: number;
  startIndex: number;
  endIndex: number;
  finalBankroll: number;
  netReturn: number;
  roiPct: number;
  winRatePct: number;
  maxDrawdownPct: number;
  maxLossStreak: number;
  sharpeProxy: number;
}

export interface BacktestResultPayload {
  datasetId: string;
  datasetName: string;
  provenance: DataProvenance;
  strategyId: string;
  strategyName: string;
  gameCategory: GameCategory;
  splitConfig: {
    trainRatio: number;
    validationRatio: number;
    testRatio: number;
    totalRecords: number;
  };
  trainMetrics: PartitionMetrics;
  validationMetrics: PartitionMetrics;
  outOfSampleMetrics: PartitionMetrics;
  walkForwardWindows: PartitionMetrics[];
  overfittingScore: number; // Difference & divergence between in-sample and out-of-sample
  stabilityIndex: number; // 0..1 consistency across walk-forward windows
  equityCurveSample: Array<{
    index: number;
    partition: 'train' | 'validation' | 'out_of_sample';
    bankroll: number;
    drawdownPct: number;
  }>;
  disclaimer: string;
}

export interface RiskMetrics {
  startingBankroll: number;
  currentBankroll: number;
  netProfitLoss: number;
  maxLossAmount: number;
  maxSessionExposure: number;
  maxDrawdownAmount: number;
  maxDrawdownPct: number;
  estimatedRiskOfRuinPct: number;
  volatility: number;
  lossStreakExpectedMax: number;
  negativeEvWarning: string;
}

export interface ResearchReportSections {
  researchQuestion: string;
  selectedGameModel: string;
  datasetDescription: string;
  experimentAssumptions: string;
  statisticalObservations: string;
  simulationMethodology: string;
  strategyComparison: string;
  riskAnalysis: string;
  confidenceIntervals: string;
  limitations: string;
  conclusions: string;
}
