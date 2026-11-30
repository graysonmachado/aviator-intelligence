import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getAllGameDefinitions } from '../engine/games';
import { useResearch } from '../context/ResearchContext';
import {
  EmptyStatePanel,
  formatCategoryLabel,
  MetricTile,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function OverviewSection() {
  const { experiments, datasets, savedModels, activeJobCount, setActiveNav } = useResearch();

  const metrics = useMemo(() => {
    const totalExperiments = experiments.length;
    const totalRounds = experiments.reduce(
      (acc, e) => acc + (e.summary?.totalRoundsExecuted ?? e.roundsPerExperiment * e.experimentsCount),
      0
    );
    const totalModels = getAllGameDefinitions().length + savedModels.length;

    let bestStrategyName = '—';
    let bestRoi = -Infinity;
    let sumRoi = 0;
    let maxDrawdownPct = 0;
    let sumVol = 0;

    for (const exp of experiments) {
      const roi = exp.summary?.meanRoiPct ?? 0;
      sumRoi += roi;
      if (roi > bestRoi) {
        bestRoi = roi;
        bestStrategyName = exp.strategyName;
      }
      if ((exp.summary?.maxDrawdownPct ?? 0) > maxDrawdownPct) {
        maxDrawdownPct = exp.summary?.maxDrawdownPct ?? 0;
      }
      sumVol += exp.summary?.volatilityStdDev ?? 0;
    }

    const avgRoi = totalExperiments > 0 ? sumRoi / totalExperiments : 0;
    const avgVol = totalExperiments > 0 ? sumVol / totalExperiments : 0;

    return {
      totalExperiments,
      totalRounds,
      totalModels,
      bestStrategyName,
      bestRoi: totalExperiments > 0 ? bestRoi : 0,
      avgRoi,
      maxDrawdownPct,
      avgVol,
      totalDatasets: datasets.length,
    };
  }, [experiments, datasets, savedModels]);

  const latestExperiment = experiments[0] ?? null;

  const strategyComparisonData = useMemo(() => {
    const map = new Map<string, { name: string; sumRoi: number; count: number }>();
    for (const exp of experiments) {
      const prev = map.get(exp.strategyName) ?? { name: exp.strategyName, sumRoi: 0, count: 0 };
      prev.sumRoi += exp.summary?.meanRoiPct ?? 0;
      prev.count += 1;
      map.set(exp.strategyName, prev);
    }
    return Array.from(map.values())
      .map((v) => ({
        name: v.name.length > 20 ? `${v.name.slice(0, 18)}…` : v.name,
        avgRoiPct: Number((v.sumRoi / v.count).toFixed(2)),
      }))
      .slice(0, 8);
  }, [experiments]);

  const winLossData = useMemo(() => {
    const wins = experiments.reduce((acc, e) => acc + (e.summary?.totalWins ?? 0), 0);
    const losses = experiments.reduce((acc, e) => acc + (e.summary?.totalLosses ?? 0), 0);
    return [
      { outcome: 'Wins', count: wins, color: '#10B981' },
      { outcome: 'Losses', count: losses, color: '#EF4444' },
    ];
  }, [experiments]);

  const categoryComparisonData = useMemo(() => {
    const map = new Map<string, { category: string; count: number; sumRoi: number }>();
    for (const exp of experiments) {
      const label = formatCategoryLabel(exp.gameCategory);
      const prev = map.get(label) ?? { category: label, count: 0, sumRoi: 0 };
      prev.count += 1;
      prev.sumRoi += exp.summary?.meanRoiPct ?? 0;
      map.set(label, prev);
    }
    return Array.from(map.values()).map((c) => ({
      category: c.category,
      experiments: c.count,
      avgRoiPct: Number((c.sumRoi / c.count).toFixed(2)),
    }));
  }, [experiments]);

  const latestDatasetHistogram = useMemo(() => {
    return datasets[0]?.summaryStats?.histogram ?? latestExperiment?.distributionSample ?? [];
  }, [datasets, latestExperiment]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Overview"
        subtitle="Real-time research telemetry across saved Monte Carlo experiments, datasets, and mathematical models."
        action={
          <button
            onClick={() => setActiveNav('simulation-engine')}
            className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors whitespace-nowrap"
          >
            New Simulation
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <MetricTile
          label="Total Simulation Experiments"
          value={metrics.totalExperiments.toLocaleString()}
          subtext={`Active jobs: ${activeJobCount}`}
          tone="accent"
        />
        <MetricTile
          label="Virtual Rounds Analysed"
          value={metrics.totalRounds.toLocaleString()}
          subtext={`${metrics.totalModels} game models · ${metrics.totalDatasets} datasets`}
        />
        <MetricTile
          label="Best Tested Strategy"
          value={metrics.totalExperiments > 0 ? `${metrics.bestRoi >= 0 ? '+' : ''}${metrics.bestRoi.toFixed(2)}%` : '—'}
          subtext={metrics.bestStrategyName}
          tone={metrics.totalExperiments === 0 ? 'neutral' : metrics.bestRoi >= 0 ? 'positive' : 'negative'}
        />
        <MetricTile
          label="Average Simulated ROI"
          value={metrics.totalExperiments > 0 ? `${metrics.avgRoi >= 0 ? '+' : ''}${metrics.avgRoi.toFixed(2)}%` : '—'}
          subtext={`Avg volatility: ${metrics.avgVol.toFixed(1)}`}
          tone={metrics.totalExperiments === 0 ? 'neutral' : metrics.avgRoi >= 0 ? 'positive' : 'negative'}
        />
        <MetricTile
          label="Max Historical Drawdown"
          value={metrics.totalExperiments > 0 ? `-${metrics.maxDrawdownPct.toFixed(2)}%` : '—'}
          subtext="Peak-to-trough virtual decline"
          tone={metrics.totalExperiments === 0 ? 'neutral' : 'negative'}
        />
      </div>

      {experiments.length === 0 ? (
        <EmptyStatePanel
          title="No simulation experiments recorded yet"
          description="AVIATOR INTELLIGENCE computes all dashboard metrics and charts exclusively from your actual simulation experiments and validated datasets. Start your first reproducible Monte Carlo experiment or import a dataset in Data Laboratory to populate this terminal."
          actionLabel="Start First Experiment"
          onAction={() => setActiveNav('simulation-engine')}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">Virtual Bankroll Over Time</h2>
                <ProvenanceLine
                  items={[
                    latestExperiment.strategyName,
                    `Seed ${latestExperiment.seed}`,
                  ]}
                />
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={latestExperiment.trajectorySample}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="round" stroke="#64748B" fontSize={11} />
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
                    <Area
                      type="monotone"
                      dataKey="p90Bankroll"
                      name="P90 Virtual Bankroll"
                      stroke="#8B5CF6"
                      fill="#8B5CF6"
                      fillOpacity={0.12}
                    />
                    <Area
                      type="monotone"
                      dataKey="medianBankroll"
                      name="Median Virtual Bankroll"
                      stroke="#3B82F6"
                      fill="#3B82F6"
                      fillOpacity={0.2}
                    />
                    <Area
                      type="monotone"
                      dataKey="p10Bankroll"
                      name="P10 Virtual Bankroll"
                      stroke="#EF4444"
                      fill="#EF4444"
                      fillOpacity={0.08}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">Drawdown Profile (Latest Run)</h2>
                <span className="text-xs font-mono text-slate-400">Peak-to-trough %</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={latestExperiment.trajectorySample}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="round" stroke="#64748B" fontSize={11} />
                    <YAxis stroke="#64748B" fontSize={11} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#161B24',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 6,
                        fontSize: 12,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="drawdownPct"
                      name="Drawdown %"
                      stroke="#EF4444"
                      fill="#EF4444"
                      fillOpacity={0.18}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">Strategy Performance Comparison (Avg ROI %)</h2>
                <span className="text-xs font-mono text-slate-400">{strategyComparisonData.length} strategies</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={strategyComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="name" stroke="#64748B" fontSize={10} />
                    <YAxis stroke="#64748B" fontSize={11} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#161B24',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 6,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="avgRoiPct" name="Avg Simulated ROI %">
                      {strategyComparisonData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.avgRoiPct >= 0 ? '#10B981' : '#EF4444'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  {datasets[0] ? 'Latest Dataset Multiplier / Outcome Distribution' : 'Final Bankroll Distribution'}
                </h2>
                <span className="text-xs font-mono text-slate-400">
                  {datasets[0] ? datasets[0].name : latestExperiment.strategyName}
                </span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={latestDatasetHistogram}>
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
                    <Bar dataKey="count" name="Observations" fill="#3B82F6" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">Aggregate Win / Loss Round Distribution</h2>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={winLossData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis type="number" stroke="#64748B" fontSize={11} />
                    <YAxis type="category" dataKey="outcome" stroke="#64748B" fontSize={11} width={60} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#161B24',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 6,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="count" name="Total Rounds">
                      {winLossData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">Game Category Comparison</h2>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="category" stroke="#64748B" fontSize={11} />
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
                    <Bar dataKey="experiments" name="Experiments" fill="#8B5CF6" />
                    <Bar dataKey="avgRoiPct" name="Avg ROI %" fill="#3B82F6" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bg-[#10131A] border border-white/[0.08] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Recent Simulation Experiments</h2>
              <button
                onClick={() => setActiveNav('reports')}
                className="text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
              >
                View Full Library
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-slate-400">
                    <th className="py-2.5 px-4 font-medium">Strategy</th>
                    <th className="py-2.5 px-4 font-medium">Game Category</th>
                    <th className="py-2.5 px-4 font-medium text-right">Seed</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total Rounds</th>
                    <th className="py-2.5 px-4 font-medium text-right">Mean ROI</th>
                    <th className="py-2.5 px-4 font-medium text-right">Max Drawdown</th>
                    <th className="py-2.5 px-4 font-medium text-right">Ruin Prob</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                  {experiments.slice(0, 6).map((exp) => {
                    const roi = exp.summary?.meanRoiPct ?? 0;
                    return (
                      <tr key={exp.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4 font-sans font-medium text-slate-200">
                          {exp.strategyName}
                        </td>
                        <td className="py-2.5 px-4 font-sans text-slate-400">
                          {formatCategoryLabel(exp.gameCategory)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-400">{exp.seed}</td>
                        <td className="py-2.5 px-4 text-right text-slate-300">
                          {(exp.roundsPerExperiment * exp.experimentsCount).toLocaleString()}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right ${
                            roi >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {roi >= 0 ? '+' : ''}
                          {roi.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-4 text-right text-red-400">
                          -{(exp.summary?.maxDrawdownPct ?? 0).toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-300">
                          {(exp.summary?.ruinProbabilityPct ?? 0).toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
