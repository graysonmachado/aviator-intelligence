import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BacktestResultPayload } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import { apiRequest } from '../lib/apiClient';
import { saveBacktestResultToFirestore } from '../lib/firestoreStore';
import {
  EmptyStatePanel,
  formatProvenanceLabel,
  MetricTile,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function BacktestingSection() {
  const { user, datasets, allStrategies, backtests, setActiveNav } = useResearch();
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? '');
  const [strategyId, setStrategyId] = useState(allStrategies[0]?.id ?? 'preset-fixed-stake');
  const [startingBankroll, setStartingBankroll] = useState(1000);
  const [trainRatio, setTrainRatio] = useState(0.6);
  const [validationRatio, setValidationRatio] = useState(0.2);
  const [walkForwardWindows, setWalkForwardWindows] = useState(4);
  const [running, setRunning] = useState(false);
  const [activeResult, setActiveResult] = useState<BacktestResultPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedDataset = useMemo(
    () => datasets.find((d) => d.id === datasetId) ?? datasets[0] ?? null,
    [datasets, datasetId]
  );

  const selectedStrategy = useMemo(
    () => allStrategies.find((s) => s.id === strategyId) ?? allStrategies[0],
    [allStrategies, strategyId]
  );

  const handleRunBacktest = async () => {
    if (!user || !selectedDataset || !selectedStrategy) return;
    setRunning(true);
    setErrorMsg(null);
    try {
      const { result } = await apiRequest<{ result: BacktestResultPayload }>('/api/backtest/run', {
        method: 'POST',
        body: JSON.stringify({
          datasetId: selectedDataset.id,
          datasetName: selectedDataset.name,
          provenance: selectedDataset.provenance,
          gameCategory: selectedDataset.gameCategory,
          strategy: {
            ...selectedStrategy,
            gameCategory: selectedDataset.gameCategory,
          },
          startingBankroll,
          trainRatio,
          validationRatio,
          walkForwardWindows,
          records: selectedDataset.records.map((r) => ({
            roundId: r.roundId,
            value: r.value,
            timestamp: r.timestamp,
          })),
        }),
      });
      setActiveResult(result);
      await saveBacktestResultToFirestore(user.uid, result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backtest execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const displayResult = activeResult ?? backtests[0] ?? null;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Backtesting"
        subtitle="Evaluate strategies strictly chronologically across Training, Validation, Out-of-Sample, and Walk-Forward partitions without future-data leakage."
      />

      {datasets.length === 0 ? (
        <EmptyStatePanel
          title="No historical or synthetic datasets available"
          description="Historical backtesting requires at least 20 ordered observations. Import a dataset or generate a synthetic sequence in Data Laboratory first."
          actionLabel="Open Data Laboratory"
          onAction={() => setActiveNav('data-lab')}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Chronological Split Configuration</h2>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Evaluation Dataset</span>
              <select
                value={selectedDataset?.id ?? ''}
                onChange={(e) => setDatasetId(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
              >
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.recordCount} obs · {formatProvenanceLabel(d.provenance)})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Strategy</span>
              <select
                value={strategyId}
                onChange={(e) => setStrategyId(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
              >
                {allStrategies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">Virtual Bankroll</span>
                <input
                  type="number"
                  min={10}
                  value={startingBankroll}
                  onChange={(e) => setStartingBankroll(Math.max(10, Number(e.target.value) || 1000))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Walk-Forward Windows</span>
                <input
                  type="number"
                  min={2}
                  max={10}
                  value={walkForwardWindows}
                  onChange={(e) => setWalkForwardWindows(Math.min(10, Math.max(2, Number(e.target.value) || 4)))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Train Split (%)</span>
                <input
                  type="number"
                  min={30}
                  max={70}
                  value={Math.round(trainRatio * 100)}
                  onChange={(e) => {
                    const nextTrain = Math.min(0.7, Math.max(0.3, Number(e.target.value) / 100));
                    setTrainRatio(nextTrain);
                    if (nextTrain + validationRatio > 0.9) {
                      setValidationRatio(Number((0.9 - nextTrain).toFixed(2)));
                    }
                  }}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Validation Split (%)</span>
                <input
                  type="number"
                  min={10}
                  max={Math.round((0.9 - trainRatio) * 100)}
                  value={Math.round(validationRatio * 100)}
                  onChange={(e) => {
                    const maxVal = Number((0.9 - trainRatio).toFixed(2));
                    setValidationRatio(Math.min(maxVal, Math.max(0.1, Number(e.target.value) / 100)));
                  }}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
                />
              </label>
            </div>
            <p className="text-xs font-mono text-slate-400">
              Out-of-Sample Test Allocation: {Math.max(5, Math.round((1 - trainRatio - validationRatio) * 100))}%
            </p>
            <button
              onClick={handleRunBacktest}
              disabled={running}
              className="w-full py-2.5 px-4 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-md transition-colors"
            >
              {running ? 'Running Chronological Backtest...' : 'Run Out-of-Sample Backtest'}
            </button>
            {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
            <p className="text-xs text-slate-500 leading-relaxed">
              Backtesting replays past sequences strictly in chronological order; it is mathematically distinct from Monte Carlo forward sampling and never guarantees future outcomes.
            </p>
          </div>

          <div className="xl:col-span-2 space-y-6">
            {displayResult && (
              <>
                <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      {displayResult.strategyName} on {displayResult.datasetName}
                    </h3>
                    <ProvenanceLine
                      items={[
                        formatProvenanceLabel(displayResult.provenance),
                        `${displayResult.splitConfig.totalRecords} records`,
                        'Chronological Train / Val / OOS',
                      ]}
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <MetricTile
                      label="Train ROI"
                      value={`${displayResult.trainMetrics.roiPct >= 0 ? '+' : ''}${displayResult.trainMetrics.roiPct}%`}
                      subtext={`${displayResult.trainMetrics.roundsCount} rounds`}
                      tone={displayResult.trainMetrics.roiPct >= 0 ? 'positive' : 'negative'}
                    />
                    <MetricTile
                      label="Validation ROI"
                      value={`${displayResult.validationMetrics.roiPct >= 0 ? '+' : ''}${displayResult.validationMetrics.roiPct}%`}
                      subtext={`${displayResult.validationMetrics.roundsCount} rounds`}
                      tone={displayResult.validationMetrics.roiPct >= 0 ? 'positive' : 'negative'}
                    />
                    <MetricTile
                      label="Out-of-Sample ROI"
                      value={`${displayResult.outOfSampleMetrics.roiPct >= 0 ? '+' : ''}${displayResult.outOfSampleMetrics.roiPct}%`}
                      subtext={`${displayResult.outOfSampleMetrics.roundsCount} rounds`}
                      tone={displayResult.outOfSampleMetrics.roiPct >= 0 ? 'positive' : 'negative'}
                    />
                    <MetricTile
                      label="Overfitting Risk"
                      value={`${displayResult.overfittingScore.toFixed(1)}`}
                      subtext={displayResult.overfittingScore > 15 ? 'Divergence detected' : 'Low train-OOS gap'}
                      tone={displayResult.overfittingScore > 15 ? 'negative' : 'neutral'}
                    />
                    <MetricTile
                      label="Stability Index"
                      value={displayResult.stabilityIndex.toFixed(3)}
                      subtext="Walk-forward consistency (0-1)"
                    />
                  </div>
                </div>

                <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-100">Chronological Equity Curve</h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={displayResult.equityCurveSample}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="index" stroke="#64748B" fontSize={10} />
                        <YAxis stroke="#64748B" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#161B24',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                        />
                        <Line type="monotone" dataKey="bankroll" name="Virtual Bankroll" stroke="#3B82F6" dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-[#10131A] border border-white/[0.08] rounded-lg overflow-hidden">
                  <div className="px-5 py-3 border-b border-white/[0.08]">
                    <h4 className="text-sm font-semibold text-slate-100">Walk-Forward Validation Windows</h4>
                  </div>
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-slate-400">
                        <th className="py-2 px-4 font-medium">Window</th>
                        <th className="py-2 px-4 font-medium text-right">Rounds</th>
                        <th className="py-2 px-4 font-medium text-right">Win Rate</th>
                        <th className="py-2 px-4 font-medium text-right">ROI %</th>
                        <th className="py-2 px-4 font-medium text-right">Max Drawdown</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                      {displayResult.walkForwardWindows.map((w) => (
                        <tr key={w.label}>
                          <td className="py-2 px-4 font-sans text-slate-200">{w.label}</td>
                          <td className="py-2 px-4 text-right text-slate-300">{w.roundsCount}</td>
                          <td className="py-2 px-4 text-right text-slate-300">{w.winRatePct}%</td>
                          <td
                            className={`py-2 px-4 text-right ${
                              w.roiPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {w.roiPct >= 0 ? '+' : ''}
                            {w.roiPct}%
                          </td>
                          <td className="py-2 px-4 text-right text-red-400">-{w.maxDrawdownPct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
