import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { PRESET_STRATEGIES } from '../engine/strategy';
import type { GameCategory, StrategyConfig } from '../engine/types';
import { auth, googleProvider } from '../lib/firebase';
import {
  ensureUserProfileAndSettings,
  StoredAiSession,
  StoredBacktestResult,
  StoredDataset,
  StoredGameModel,
  StoredObservation,
  StoredReport,
  StoredSimulationResult,
  StoredSystemSettings,
  subscribeOwnerCollection,
  subscribeSystemSettings,
} from '../lib/firestoreStore';

export type NavSection =
  | 'overview'
  | 'game-explorer'
  | 'data-lab'
  | 'live-monitor'
  | 'ai-researcher'
  | 'strategy-lab'
  | 'simulation-engine'
  | 'backtesting'
  | 'probability-lab'
  | 'risk-management'
  | 'reports'
  | 'settings';

export interface ReopenSimulationConfig {
  gameCategory: GameCategory;
  strategyId?: string;
  startingBankroll: number;
  roundsPerExperiment: number;
  experimentsCount: number;
  seed: number;
}

interface ResearchContextValue {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  datasets: StoredDataset[];
  customStrategies: StrategyConfig[];
  allStrategies: StrategyConfig[];
  experiments: StoredSimulationResult[];
  backtests: StoredBacktestResult[];
  observations: StoredObservation[];
  aiSessions: StoredAiSession[];
  reports: StoredReport[];
  savedModels: StoredGameModel[];
  settings: StoredSystemSettings | null;
  activeJobCount: number;
  setActiveJobCount: React.Dispatch<React.SetStateAction<number>>;
  reopenConfig: ReopenSimulationConfig | null;
  setReopenConfig: (cfg: ReopenSimulationConfig | null) => void;
}

const ResearchContext = createContext<ResearchContextValue | null>(null);

export function ResearchProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<NavSection>('overview');

  const [datasets, setDatasets] = useState<StoredDataset[]>([]);
  const [customStrategies, setCustomStrategies] = useState<StrategyConfig[]>([]);
  const [experiments, setExperiments] = useState<StoredSimulationResult[]>([]);
  const [backtests, setBacktests] = useState<StoredBacktestResult[]>([]);
  const [observations, setObservations] = useState<StoredObservation[]>([]);
  const [aiSessions, setAiSessions] = useState<StoredAiSession[]>([]);
  const [reports, setReports] = useState<StoredReport[]>([]);
  const [savedModels, setSavedModels] = useState<StoredGameModel[]>([]);
  const [settings, setSettings] = useState<StoredSystemSettings | null>(null);
  const [activeJobCount, setActiveJobCount] = useState(0);
  const [reopenConfig, setReopenConfig] = useState<ReopenSimulationConfig | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await ensureUserProfileAndSettings(nextUser);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Failed to initialize user profile.');
        }
      } else {
        setDatasets([]);
        setCustomStrategies([]);
        setExperiments([]);
        setBacktests([]);
        setObservations([]);
        setAiSessions([]);
        setReports([]);
        setSavedModels([]);
        setSettings(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    const unsubs = [
      subscribeOwnerCollection<StoredDataset>('datasets', uid, setDatasets),
      subscribeOwnerCollection<StrategyConfig>('strategies', uid, setCustomStrategies),
      subscribeOwnerCollection<StoredSimulationResult>('simulation_results', uid, setExperiments),
      subscribeOwnerCollection<StoredBacktestResult>('backtest_results', uid, setBacktests),
      subscribeOwnerCollection<StoredObservation>('observations', uid, setObservations),
      subscribeOwnerCollection<StoredAiSession>('ai_research_sessions', uid, setAiSessions, 'updatedAt'),
      subscribeOwnerCollection<StoredReport>('reports', uid, setReports),
      subscribeOwnerCollection<StoredGameModel>('game_models', uid, setSavedModels),
      subscribeSystemSettings(uid, setSettings),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user]);

  const allStrategies = useMemo(() => {
    return [...customStrategies, ...PRESET_STRATEGIES];
  }, [customStrategies]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    }
  };

  const signOutUser = async () => {
    await signOut(auth);
  };

  return (
    <ResearchContext.Provider
      value={{
        user,
        authReady,
        authError,
        signInWithGoogle,
        signOutUser,
        activeNav,
        setActiveNav,
        datasets,
        customStrategies,
        allStrategies,
        experiments,
        backtests,
        observations,
        aiSessions,
        reports,
        savedModels,
        settings,
        activeJobCount,
        setActiveJobCount,
        reopenConfig,
        setReopenConfig,
      }}
    >
      {children}
    </ResearchContext.Provider>
  );
}

export function useResearch() {
  const ctx = useContext(ResearchContext);
  if (!ctx) {
    throw new Error('useResearch must be used inside ResearchProvider');
  }
  return ctx;
}
