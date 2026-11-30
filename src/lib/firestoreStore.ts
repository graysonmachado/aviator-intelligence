import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type {
  BacktestResultPayload,
  DataProvenance,
  DatasetRecord,
  DatasetStats,
  GameCategory,
  GameModelDefinition,
  ResearchReportSections,
  SimulationResultPayload,
  StrategyConfig,
} from '../engine/types';
import { db, handleFirestoreError, OperationType } from './firebase';

export function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  const rand = Math.random().toString(36).slice(2, 9);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export interface StoredDataset {
  id: string;
  ownerId: string;
  name: string;
  gameCategory: GameCategory;
  provenance: DataProvenance;
  recordCount: number;
  validCount: number;
  missingCount: number;
  duplicateCount: number;
  invalidCount: number;
  summaryStats: DatasetStats;
  records: DatasetRecord[];
  createdAt?: unknown;
}

export interface StoredStrategy extends StrategyConfig {
  ownerId: string;
  isPreset: boolean;
  experimentCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoredSimulationResult extends SimulationResultPayload {
  id: string;
  ownerId: string;
  aiInterpretation: string;
  createdAt?: unknown;
}

export interface StoredBacktestResult extends BacktestResultPayload {
  id: string;
  ownerId: string;
  createdAt?: unknown;
}

export interface StoredObservation {
  id: string;
  ownerId: string;
  gameCategory: GameCategory;
  source: 'manual' | 'public_import' | 'uploaded_file' | 'synthetic_stream';
  value: number;
  label: string;
  observedAt: string;
  createdAt?: unknown;
}

export interface StoredAiMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  toolCalls?: Array<{ name: string; args: Record<string, unknown>; resultSummary?: string }>;
}

export interface StoredAiSession {
  id: string;
  ownerId: string;
  title: string;
  gameCategory: GameCategory | 'multi';
  messages: StoredAiMessage[];
  citedExperimentIds: string[];
  citedDatasetIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoredReport {
  id: string;
  ownerId: string;
  title: string;
  researchQuestion: string;
  gameCategory: GameCategory | 'multi';
  gameModelName: string;
  datasetId: string;
  datasetName: string;
  experimentId: string;
  sections: ResearchReportSections;
  createdAt?: unknown;
}

export interface StoredSystemSettings {
  ownerId: string;
  defaultCurrencyLabel: string;
  defaultBankroll: number;
  defaultSeed: number;
  maxBatchRounds: number;
  enforceRiskLimits: boolean;
  defaultStopLossPct: number;
  confirmLargeBatches: boolean;
  updatedAt?: unknown;
}

export interface StoredGameModel extends GameModelDefinition {
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export async function ensureUserProfileAndSettings(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: (user.email || 'researcher@aviator.local').slice(0, 256),
        displayName: (user.displayName || 'Quantitative Researcher').slice(0, 120),
        photoURL: (user.photoURL || '').slice(0, 512),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: (user.displayName || 'Quantitative Researcher').slice(0, 120),
        photoURL: (user.photoURL || '').slice(0, 512),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }

  const settingsPath = `system_settings/${user.uid}`;
  try {
    const settingsRef = doc(db, 'system_settings', user.uid);
    const sSnap = await getDoc(settingsRef);
    if (!sSnap.exists()) {
      await setDoc(settingsRef, {
        ownerId: user.uid,
        defaultCurrencyLabel: 'Virtual Credits',
        defaultBankroll: 1000,
        defaultSeed: 42,
        maxBatchRounds: 100000,
        enforceRiskLimits: true,
        defaultStopLossPct: 50,
        confirmLargeBatches: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, settingsPath);
  }
}

export function subscribeOwnerCollection<T>(
  collectionName: string,
  ownerId: string,
  onData: (items: T[]) => void,
  orderField = 'createdAt'
): Unsubscribe {
  const q = query(
    collection(db, collectionName),
    where('ownerId', '==', ownerId),
    orderBy(orderField, 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
      onData(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, collectionName);
    }
  );
}

export function subscribeSystemSettings(
  ownerId: string,
  onData: (settings: StoredSystemSettings | null) => void
): Unsubscribe {
  const ref = doc(db, 'system_settings', ownerId);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as StoredSystemSettings) : null);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `system_settings/${ownerId}`);
    }
  );
}

export async function saveDatasetToFirestore(params: {
  ownerId: string;
  name: string;
  gameCategory: GameCategory;
  provenance: DataProvenance;
  records: DatasetRecord[];
  validCount: number;
  missingCount: number;
  duplicateCount: number;
  invalidCount: number;
  stats: DatasetStats;
  fileName: string;
  format: 'csv' | 'json' | 'synthetic';
  fileSizeBytes: number;
}): Promise<string> {
  const datasetId = makeSafeId('ds');
  const boundedRecords = params.records.slice(0, 1000).map((r) => ({
    roundId: r.roundId.slice(0, 64),
    value: r.value,
    timestamp: r.timestamp.slice(0, 64),
    ...(r.label ? { label: r.label.slice(0, 64) } : {}),
  }));

  // Strip movingAverages if huge to ensure doc stays well below 1MB
  const compactStats = {
    ...params.stats,
    movingAverages: params.stats.movingAverages.slice(0, 150),
  };

  try {
    await setDoc(doc(db, 'datasets', datasetId), {
      id: datasetId,
      ownerId: params.ownerId,
      name: params.name.slice(0, 160),
      gameCategory: params.gameCategory,
      provenance: params.provenance,
      recordCount: boundedRecords.length,
      validCount: params.validCount,
      missingCount: params.missingCount,
      duplicateCount: params.duplicateCount,
      invalidCount: params.invalidCount,
      summaryStats: compactStats,
      records: boundedRecords,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `datasets/${datasetId}`);
  }

  const importId = makeSafeId('imp');
  try {
    await setDoc(doc(db, 'dataset_imports', importId), {
      id: importId,
      ownerId: params.ownerId,
      datasetId,
      fileName: params.fileName.slice(0, 180),
      format: params.format,
      fileSizeBytes: Math.min(10485760, Math.max(0, Math.round(params.fileSizeBytes))),
      provenance: params.provenance,
      totalRows: params.validCount + params.missingCount + params.duplicateCount + params.invalidCount,
      validRows: params.validCount,
      missingRows: params.missingCount,
      duplicateRows: params.duplicateCount,
      invalidRows: params.invalidCount,
      status: 'completed',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `dataset_imports/${importId}`);
  }

  return datasetId;
}

export async function deleteOwnedDocument(collectionName: string, docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${docId}`);
  }
}

export async function saveStrategyToFirestore(
  ownerId: string,
  strategy: StrategyConfig,
  isPreset = false
): Promise<string> {
  const strategyId = makeSafeId('strat');
  try {
    await setDoc(doc(db, 'strategies', strategyId), {
      ...strategy,
      id: strategyId,
      ownerId,
      name: strategy.name.slice(0, 120),
      description: strategy.description.slice(0, 600),
      version: strategy.version.slice(0, 32),
      isPreset,
      experimentCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `strategies/${strategyId}`);
  }
  return strategyId;
}

export async function saveGameModelToFirestore(
  ownerId: string,
  model: GameModelDefinition
): Promise<string> {
  const modelId = makeSafeId('gm');
  try {
    await setDoc(doc(db, 'game_models', modelId), {
      id: modelId,
      ownerId,
      name: model.name.slice(0, 120),
      category: model.category,
      version: model.version.slice(0, 32),
      description: model.description.slice(0, 600),
      houseEdge: model.houseEdge,
      theoreticalRtp: model.theoreticalRtp,
      parameters: model.parameters,
      isSynthetic: model.isSynthetic,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `game_models/${modelId}`);
  }
  return modelId;
}

export async function saveSimulationJobAndResult(
  ownerId: string,
  result: SimulationResultPayload,
  aiInterpretation = ''
): Promise<string> {
  const jobId = makeSafeId('job');
  const resultId = makeSafeId('sim');

  try {
    await setDoc(doc(db, 'simulation_jobs', jobId), {
      id: jobId,
      ownerId,
      gameCategory: result.gameCategory,
      modelName: result.gameModelName.slice(0, 120),
      strategyName: result.strategyName.slice(0, 120),
      status: 'completed',
      totalRounds: result.roundsPerExperiment * result.experimentsCount,
      completedRounds: result.roundsPerExperiment * result.experimentsCount,
      experimentsCount: result.experimentsCount,
      seed: result.seed,
      progressPct: 100,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `simulation_jobs/${jobId}`);
  }

  try {
    await setDoc(doc(db, 'simulation_results', resultId), {
      id: resultId,
      ownerId,
      jobId,
      gameCategory: result.gameCategory,
      gameModelName: result.gameModelName.slice(0, 120),
      modelVersion: result.modelVersion.slice(0, 32),
      strategyId: result.strategyId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      strategyName: result.strategyName.slice(0, 120),
      datasetId: result.datasetId
        ? result.datasetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
        : '',
      parameters: result.parameters,
      seed: result.seed,
      roundsPerExperiment: result.roundsPerExperiment,
      experimentsCount: result.experimentsCount,
      summary: result.summary,
      trajectorySample: result.trajectorySample.slice(0, 200),
      distributionSample: result.distributionSample.slice(0, 50),
      aiInterpretation: aiInterpretation.slice(0, 8000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `simulation_results/${resultId}`);
  }

  return resultId;
}

export async function saveBacktestResultToFirestore(
  ownerId: string,
  result: BacktestResultPayload
): Promise<string> {
  const backtestId = makeSafeId('bt');
  try {
    await setDoc(doc(db, 'backtest_results', backtestId), {
      id: backtestId,
      ownerId,
      datasetId: result.datasetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      datasetName: result.datasetName.slice(0, 160),
      provenance: result.provenance,
      strategyId: result.strategyId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      strategyName: result.strategyName.slice(0, 120),
      gameCategory: result.gameCategory,
      splitConfig: result.splitConfig,
      trainMetrics: result.trainMetrics,
      validationMetrics: result.validationMetrics,
      outOfSampleMetrics: result.outOfSampleMetrics,
      walkForwardWindows: result.walkForwardWindows.slice(0, 20),
      overfittingScore: result.overfittingScore,
      stabilityIndex: result.stabilityIndex,
      equityCurveSample: result.equityCurveSample.slice(0, 200),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `backtest_results/${backtestId}`);
  }
  return backtestId;
}

export async function saveObservationToFirestore(params: {
  ownerId: string;
  gameCategory: GameCategory;
  source: 'manual' | 'public_import' | 'uploaded_file' | 'synthetic_stream';
  value: number;
  label: string;
}): Promise<string> {
  const obsId = makeSafeId('obs');
  try {
    await setDoc(doc(db, 'observations', obsId), {
      id: obsId,
      ownerId: params.ownerId,
      gameCategory: params.gameCategory,
      source: params.source,
      value: params.value,
      label: params.label.slice(0, 80),
      observedAt: new Date().toISOString().slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `observations/${obsId}`);
  }
  return obsId;
}

export async function saveOrUpdateAiSession(params: {
  ownerId: string;
  sessionId?: string;
  title: string;
  gameCategory: GameCategory | 'multi';
  messages: StoredAiMessage[];
  citedExperimentIds: string[];
  citedDatasetIds: string[];
}): Promise<string> {
  const id = params.sessionId || makeSafeId('ai');
  const boundedMessages = params.messages.slice(-100).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 10000),
    timestamp: m.timestamp,
    ...(m.toolCalls ? { toolCalls: m.toolCalls.slice(0, 10) } : {}),
  }));

  try {
    if (!params.sessionId) {
      await setDoc(doc(db, 'ai_research_sessions', id), {
        id,
        ownerId: params.ownerId,
        title: params.title.slice(0, 160),
        gameCategory: params.gameCategory,
        messages: boundedMessages,
        citedExperimentIds: params.citedExperimentIds.slice(0, 50),
        citedDatasetIds: params.citedDatasetIds.slice(0, 50),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'ai_research_sessions', id), {
        title: params.title.slice(0, 160),
        gameCategory: params.gameCategory,
        messages: boundedMessages,
        citedExperimentIds: params.citedExperimentIds.slice(0, 50),
        citedDatasetIds: params.citedDatasetIds.slice(0, 50),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ai_research_sessions/${id}`);
  }
  return id;
}

export async function saveReportToFirestore(
  ownerId: string,
  report: Omit<StoredReport, 'id' | 'ownerId' | 'createdAt'>
): Promise<string> {
  const reportId = makeSafeId('rep');
  const sanitizeSection = (val: string | undefined) => String(val ?? '').slice(0, 8000);
  const safeDatasetId = report.datasetId
    ? report.datasetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
    : '';
  const safeExperimentId = report.experimentId
    ? report.experimentId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
    : '';
  try {
    await setDoc(doc(db, 'reports', reportId), {
      id: reportId,
      ownerId,
      title: report.title.slice(0, 180),
      researchQuestion: report.researchQuestion.slice(0, 600),
      gameCategory: report.gameCategory,
      gameModelName: report.gameModelName.slice(0, 120),
      datasetId: safeDatasetId,
      datasetName: report.datasetName.slice(0, 160),
      experimentId: safeExperimentId,
      sections: {
        researchQuestion: sanitizeSection(report.sections.researchQuestion),
        selectedGameModel: sanitizeSection(report.sections.selectedGameModel),
        datasetDescription: sanitizeSection(report.sections.datasetDescription),
        experimentAssumptions: sanitizeSection(report.sections.experimentAssumptions),
        statisticalObservations: sanitizeSection(report.sections.statisticalObservations),
        simulationMethodology: sanitizeSection(report.sections.simulationMethodology),
        strategyComparison: sanitizeSection(report.sections.strategyComparison),
        riskAnalysis: sanitizeSection(report.sections.riskAnalysis),
        confidenceIntervals: sanitizeSection(report.sections.confidenceIntervals),
        limitations: sanitizeSection(report.sections.limitations),
        conclusions: sanitizeSection(report.sections.conclusions),
      },
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
  }
  return reportId;
}

export async function updateSystemSettingsInFirestore(
  ownerId: string,
  settings: Omit<StoredSystemSettings, 'ownerId' | 'updatedAt'>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'system_settings', ownerId), {
      defaultCurrencyLabel: settings.defaultCurrencyLabel.slice(0, 40),
      defaultBankroll: settings.defaultBankroll,
      defaultSeed: Math.round(settings.defaultSeed),
      maxBatchRounds: Math.round(settings.maxBatchRounds),
      enforceRiskLimits: settings.enforceRiskLimits,
      defaultStopLossPct: settings.defaultStopLossPct,
      confirmLargeBatches: settings.confirmLargeBatches,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `system_settings/${ownerId}`);
  }
}
