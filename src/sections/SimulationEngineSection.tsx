import React, { useEffect, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getAllGameDefinitions } from '../engine/games';
import type { GameCategory, SimulationResultPayload } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import { apiRequest } from '../lib/apiClient';
import { saveSimulationJobAndResult } from '../lib/firestoreStore';
import {
  formatCategoryLabel,
  MetricTile,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

const ROUND_PRESETS = [100, 1000, 10000, 100000];

export function SimulationEngineSection() {
  const {
    user,
    allStrategies,
    datasets,
    settings,
    setActiveJobCount,
    reopenConfig,
    setReopenConfig,
  } = useResearch();

  const gameDefs = useMemo(() => getAllGameDefinitions(), []);
  const [gameCategory, setGameCategory] = useState<GameCategory>('crash');
  const [strategyId, setStrategyId] = useState<string>(allStrategies[0]?.id ?? 'preset-fixed-stake');
  const [startingBankroll, setStartingBankroll] = useState<number>(settings?.defaultBankroll ?? 1000);
  const [roundsPerExperiment, setRoundsPerExperiment] = useState<number>(1000);
  const [experimentsCount, setExperimentsCount] = useState<number>(50);
  const [seed, setSeed] = useState<number>(settings?.defaultSeed ?? 42);
  const [houseEdgePct, setHouseEdgePct] = useState<number>(1.0);
  const [targetMultiplierOverride, setTargetMultiplierOverride] = useState<number>(2.0);
  const [stopLossOverride, setStopLossOverride] = useState<number>(500);
  const [profitTargetOverride, setProfitTargetOverride] = useState<number>(1000);
  const [datasetId, setDatasetId] = useState<string>('');

  const [jobStatus, setJobStatus] = useState<'idle' | 'queued' | 'running' | 'completed' | 'failed'>('idle');
  const [progressPct, setProgressPct] = useState(0);
  const [completedRounds, setCompletedRounds] = useState(0);
  const [totalWorkload, setTotalWorkload] = useState(0);
  const [activeResult, setActiveResult] = useState<SimulationResultPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (reopenConfig) {
      setGameCategory(reopenConfig.gameCategory);
      if (reopenConfig.strategyId) setStrategyId(reopenConfig.strategyId);
      setStartingBankroll(reopenConfig.startingBankroll);
      setRoundsPerExperiment(reopenConfig.roundsPerExperiment);
      setExperimentsCount(reopenConfig.experimentsCount);
      setSeed(reopenConfig.seed);
      setReopenConfig(null);
    }
  }, [reopenConfig, setReopenConfig]);

  const selectedStrategy = useMemo(
    () => allStrategies.find((s) => s.id === strategyId) ?? allStrategies[0],
    [allStrategies, strategyId]
  );

  useEffect(() => {
    if (selectedStrategy) {
      setTargetMultiplierOverride(selectedStrategy.targetMultiplier);
      setStopLossOverride(selectedStrategy.stopLoss);
      setProfitTargetOverride(selectedStrategy.profitTarget);
    }
  }, [selectedStrategy]);

  const activeGameDef = gameDefs.find((g) => g.category === gameCategory) ?? gameDefs[0];

  const handleRunSimulation = async () => {
    if (!user || !selectedStrategy) return;
    setErrorMsg(null);
    setJobStatus('queued');
    setProgressPct(0);
    setCompletedRounds(0);
    const workload = roundsPerExperiment * experimentsCount;
    setTotalWorkload(workload);
    setActiveJobCount((c) => c + 1);

    const payload = {
      gameCategory,
      modelId: activeGameDef.id,
      modelParams: {
        houseEdge: Math.min(0.25, Math.max(0, houseEdgePct / 100)),
      },
      strategy: {
        ...selectedStrategy,
        gameCategory,
        targetMultiplier: Math.max(1.01, targetMultiplierOverride),
        stopLoss: Math.max(0, stopLossOverride),
        profitTarget: Math.max(0, profitTargetOverride),
        maxRounds: roundsPerExperiment,
      },
      startingBankroll,
      roundsPerExperiment,
      experimentsCount,
      seed,
      datasetId,
    };

    try {
      const { jobId } = await apiRequest<{ jobId: string; status: string; totalRounds: number }>(
        '/api/simulate/job',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );

      // Poll async job status until completion
      let done = false;
      while (!done) {
        await new Promise((r) => setTimeout(r, 250));
        const statusRes = await apiRequest<{
          id: string;
          status: 'queued' | 'running' | 'completed' | 'failed';
          totalRounds: number;
          completedRounds: number;
          progressPct: number;
          result?: SimulationResultPayload;
          error?: string;
        }>(`/api/simulate/job/${jobId}`);

        setJobStatus(statusRes.status);
        setCompletedRounds(statusRes.completedRounds);
        setProgressPct(statusRes.progressPct);

        if (statusRes.status === 'completed' && statusRes.result) {
          done = true;
          setActiveResult(statusRes.result);
          await saveSimulationJobAndResult(user.uid, statusRes.result);
        } else if (statusRes.status === 'failed') {
          done = true;
          setErrorMsg(statusRes.error || 'Simulation job failed.');
        }
      }
    } catch (err) {
      setJobStatus('failed');
      setErrorMsg(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setActiveJobCount((c) => Math.max(0, c - 1));
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Monte Carlo Simulation Engine"
        subtitle="Execute reproducible, seeded virtual experiments across independent random streams and inspect exact bankroll distributions."
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Configuration Panel */}
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Experiment Parameters</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Game Model</span>
              <select
                value={gameCategory}
                onChange={(e) => setGameCategory(e.target.value as GameCategory)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                {gameDefs.map((g) => (
                  <option key={g.id} value={g.category}>
                    {formatCategoryLabel(g.category)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Strategy</span>
              <select
                value={strategyId}
                onChange={(e) => setStrategyId(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                {allStrategies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-1.5 text-xs">
            <span className="text-slate-400 block">Rounds per Experiment</span>
            <div className="flex flex-wrap gap-1.5">
              {ROUND_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRoundsPerExperiment(preset)}
                  className={`px-2.5 py-1.5 rounded-md font-mono transition-colors ${
                    roundsPerExperiment === preset
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#090B0F] border border-white/[0.1] text-slate-300 hover:bg-white/[0.05]'
                  }`}
                >
                  {preset.toLocaleString()}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={10}
              max={200000}
              value={roundsPerExperiment}
              onChange={(e) => setRoundsPerExperiment(Math.min(200000, Math.max(10, Number(e.target.value) || 100)))}
              className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100 mt-1"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Independent Experiments</span>
              <input
                type="number"
                min={1}
                max={200}
                value={experimentsCount}
                onChange={(e) => setExperimentsCount(Math.min(200, Math.max(1, Number(e.target.value) || 10)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">PRNG Random Seed</span>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value) || 42)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Starting Virtual Bankroll</span>
              <input
                type="number"
                min={10}
                value={startingBankroll}
                onChange={(e) => setStartingBankroll(Math.max(10, Number(e.target.value) || 1000))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Cash-Out Target (x)</span>
              <input
                type="number"
                min={1.01}
                step="0.05"
                value={targetMultiplierOverride}
                onChange={(e) => setTargetMultiplierOverride(Math.max(1.01, Number(e.target.value) || 2))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Session Stop-Loss</span>
              <input
                type="number"
                min={0}
                value={stopLossOverride}
                onChange={(e) => setStopLossOverride(Math.max(0, Number(e.target.value) || 0))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Session Profit Target</span>
              <input
                type="number"
                min={0}
                value={profitTargetOverride}
                onChange={(e) => setProfitTargetOverride(Math.max(0, Number(e.target.value) || 0))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">House Edge (%)</span>
              <input
                type="number"
                min={0}
                max={20}
                step="0.25"
                value={houseEdgePct}
                onChange={(e) => setHouseEdgePct(Math.min(20, Math.max(0, Number(e.target.value) || 0)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Reference Dataset</span>
              <select
                value={datasetId}
                onChange={(e) => setDatasetId(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                <option value="">None (Pure Model)</option>
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="pt-2 space-y-2 border-t border-white/[0.08]">
            <div className="flex justify-between text-xs font-mono text-slate-400">
              <span>Estimated Workload</span>
              <span>{(roundsPerExperiment * experimentsCount).toLocaleString()} rounds</span>
            </div>
            <button
              onClick={handleRunSimulation}
              disabled={jobStatus === 'queued' || jobStatus === 'running'}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-md transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              {jobStatus === 'queued' || jobStatus === 'running'
                ? 'Running Batch Simulation...'
                : 'Execute Monte Carlo Batch'}
            </button>
          </div>

          {jobStatus !== 'idle' && (
            <div className="space-y-1.5 text-xs font-mono">
              <div className="flex justify-between text-slate-300">
                <span>Status: {jobStatus}</span>
                <span>{progressPct.toFixed(1)}%</span>
              </div>
              <div className="w-full h-1.5 bg-[#090B0F] rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-slate-500 block">
                {completedRounds.toLocaleString()} / {totalWorkload.toLocaleString()} rounds processed
              </span>
            </div>
          )}

          {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
        </div>

        {/* Results Viewport */}
        <div className="xl:col-span-2 space-y-6">
          {!activeResult ? (
            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-12 text-center space-y-2">
              <h3 className="text-sm font-semibold text-slate-200">Ready for Monte Carlo Execution</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Configure your game model, seed, batch size, and virtual bankroll limits on the left to execute reproducible multi-stream experiments.
              </p>
            </div>
          ) : (
            <>
              <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      {activeResult.strategyName} · {activeResult.gameModelName}
                    </h3>
                    <ProvenanceLine
                      items={[
                        `Seed ${activeResult.seed}`,
                        `${activeResult.experimentsCount} experiments`,
                        `${activeResult.roundsPerExperiment.toLocaleString()} rounds/exp`,
                        `Persisted to Firestore`,
                      ]}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <MetricTile
                    label="Mean Final Bankroll"
                    value={activeResult.summary.meanFinalBankroll.toFixed(2)}
                    subtext={`95% CI: [${activeResult.summary.ci95FinalBankroll[0]}, ${activeResult.summary.ci95FinalBankroll[1]}]`}
                    tone={activeResult.summary.meanRoiPct >= 0 ? 'positive' : 'negative'}
                  />
                  <MetricTile
                    label="Median Outcome"
                    value={activeResult.summary.medianFinalBankroll.toFixed(2)}
                    subtext={`ROI: ${activeResult.summary.meanRoiPct >= 0 ? '+' : ''}${activeResult.summary.meanRoiPct.toFixed(2)}%`}
                  />
                  <MetricTile
                    label="Best / Worst"
                    value={`${activeResult.summary.bestFinalBankroll.toFixed(0)} / ${activeResult.summary.worstFinalBankroll.toFixed(0)}`}
                    subtext={`Max DD: -${activeResult.summary.maxDrawdownPct.toFixed(2)}%`}
                  />
                  <MetricTile
                    label="Ruin Probability"
                    value={`${activeResult.summary.ruinProbabilityPct.toFixed(2)}%`}
                    subtext={`Wins: ${activeResult.summary.totalWins.toLocaleString()} · Losses: ${activeResult.summary.totalLosses.toLocaleString()}`}
                    tone={activeResult.summary.ruinProbabilityPct > 25 ? 'negative' : 'neutral'}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-100">Bankroll Percentile Envelope (P10 / Median / P90)</h4>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={activeResult.trajectorySample}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="round" stroke="#64748B" fontSize={10} />
                        <YAxis stroke="#64748B" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#161B24',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Area type="monotone" dataKey="p90Bankroll" name="P90" stroke="#8B5CF6" fill="#8B5CF6" fillOpacity={0.12} />
                        <Area type="monotone" dataKey="medianBankroll" name="Median" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.2} />
                        <Area type="monotone" dataKey="p10Bankroll" name="P10" stroke="#EF4444" fill="#EF4444" fillOpacity={0.08} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-100">Final Bankroll Distribution</h4>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeResult.distributionSample}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={10} />
                        <YAxis stroke="#64748B" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#161B24',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                        />
                        <Bar dataKey="count" name="Experiments" fill="#3B82F6" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
