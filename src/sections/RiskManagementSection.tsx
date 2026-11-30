import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { calculateRiskMetrics } from '../engine/simulator';
import type { GameCategory } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import {
  EmptyStatePanel,
  MetricTile,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function RiskManagementSection() {
  const { experiments, setActiveNav } = useResearch();
  const [selectedExpId, setSelectedExpId] = useState('');
  const [simCategory, setSimCategory] = useState<GameCategory>('crash');
  const [startingBankroll, setStartingBankroll] = useState(1000);
  const [currentBankroll, setCurrentBankroll] = useState(850);
  const [stakeAmount, setStakeAmount] = useState(25);
  const [targetMultiplier, setTargetMultiplier] = useState(2.0);
  const [horizonRounds, setHorizonRounds] = useState(500);

  const activeExp = useMemo(
    () => experiments.find((e) => e.id === selectedExpId) ?? experiments[0] ?? null,
    [experiments, selectedExpId]
  );

  const liveRisk = useMemo(
    () =>
      calculateRiskMetrics({
        gameCategory: simCategory,
        startingBankroll,
        currentBankroll,
        stakeAmount,
        targetMultiplier,
        horizonRounds,
      }),
    [simCategory, startingBankroll, currentBankroll, stakeAmount, targetMultiplier, horizonRounds]
  );

  const exposureByStrategy = useMemo(() => {
    return experiments.slice(0, 10).map((e) => ({
      name: e.strategyName,
      drawdownPct: e.summary?.maxDrawdownPct ?? 0,
      ruinProbPct: e.summary?.ruinProbabilityPct ?? 0,
      volatility: e.summary?.volatilityStdDev ?? 0,
      worstLossStreak: e.summary?.worstLossStreakObserved ?? 0,
      stopLossTriggers: e.summary?.stopLossTriggeredCount ?? 0,
    }));
  }, [experiments]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Risk Management"
        subtitle="Audit virtual bankroll drawdown, risk of ruin, loss-streak distributions, and stop-condition behavior. Lowering risk never creates positive expected value."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Virtual Risk Parameters</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Game Model</span>
              <select
                value={simCategory}
                onChange={(e) => setSimCategory(e.target.value as GameCategory)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                <option value="crash">Crash</option>
                <option value="roulette">Roulette</option>
                <option value="dice">Dice</option>
                <option value="slots">Slots</option>
                <option value="cards">Card Games</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Target (x)</span>
              <input
                type="number"
                step="0.1"
                min={1.01}
                value={targetMultiplier}
                onChange={(e) => setTargetMultiplier(Math.max(1.01, Number(e.target.value) || 2))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Starting Bankroll</span>
              <input
                type="number"
                min={10}
                value={startingBankroll}
                onChange={(e) => setStartingBankroll(Math.max(10, Number(e.target.value) || 1000))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Remaining Bankroll</span>
              <input
                type="number"
                min={0}
                value={currentBankroll}
                onChange={(e) => setCurrentBankroll(Math.max(0, Number(e.target.value) || 0))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Session Stake</span>
              <input
                type="number"
                min={1}
                value={stakeAmount}
                onChange={(e) => setStakeAmount(Math.max(1, Number(e.target.value) || 10))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Horizon Rounds</span>
              <input
                type="number"
                min={10}
                value={horizonRounds}
                onChange={(e) => setHorizonRounds(Math.max(10, Number(e.target.value) || 500))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
          </div>
          <div className="bg-[#090B0F] border border-white/[0.06] rounded-md p-3 text-xs text-slate-300 leading-relaxed">
            {liveRisk.negativeEvWarning}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricTile
              label="Remaining / Start"
              value={`${liveRisk.currentBankroll.toFixed(0)} / ${liveRisk.startingBankroll.toFixed(0)}`}
              subtext={`Net: ${liveRisk.netProfitLoss >= 0 ? '+' : ''}${liveRisk.netProfitLoss}`}
              tone={liveRisk.netProfitLoss >= 0 ? 'positive' : 'negative'}
            />
            <MetricTile
              label="Max Session Exposure"
              value={`${liveRisk.maxSessionExposure.toFixed(2)}%`}
              subtext={`Drawdown: -${liveRisk.maxDrawdownPct.toFixed(2)}%`}
            />
            <MetricTile
              label="Estimated Risk of Ruin"
              value={`${liveRisk.estimatedRiskOfRuinPct.toFixed(2)}%`}
              subtext={`Over ${horizonRounds} rounds`}
              tone={liveRisk.estimatedRiskOfRuinPct > 25 ? 'negative' : 'neutral'}
            />
            <MetricTile
              label="Horizon Volatility"
              value={liveRisk.volatility.toFixed(1)}
              subtext={`Expected max streak: ${liveRisk.lossStreakExpectedMax}`}
            />
          </div>

          {activeExp && activeExp.lossStreakDistribution && activeExp.lossStreakDistribution.length > 0 ? (
            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">Observed Loss Streak Distribution</h3>
                <select
                  value={activeExp.id}
                  onChange={(e) => setSelectedExpId(e.target.value)}
                  className="bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-1 text-xs text-slate-200"
                >
                  {experiments.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.strategyName} (Seed {ex.seed})
                    </option>
                  ))}
                </select>
              </div>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activeExp.lossStreakDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="streakLength" stroke="#64748B" fontSize={11} />
                    <YAxis stroke="#64748B" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#161B24',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 6,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="count" name="Streak Occurrences" fill="#EF4444" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <EmptyStatePanel
              title="Run a simulation to inspect empirical loss streaks"
              description="Empirical loss-streak distributions and stop-loss trigger telemetry populate directly from your completed Monte Carlo runs."
              actionLabel="Open Simulation Engine"
              onAction={() => setActiveNav('simulation-engine')}
            />
          )}
        </div>
      </div>

      {exposureByStrategy.length > 0 && (
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-white/[0.08]">
            <h3 className="text-sm font-semibold text-slate-100">Exposure & Stop-Condition Telemetry by Strategy</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Strategy</th>
                  <th className="py-2.5 px-4 font-medium text-right">Max Drawdown</th>
                  <th className="py-2.5 px-4 font-medium text-right">Ruin Probability</th>
                  <th className="py-2.5 px-4 font-medium text-right">Volatility (SD)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Worst Loss Streak</th>
                  <th className="py-2.5 px-4 font-medium text-right">Stop-Loss Triggers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                {exposureByStrategy.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-4 font-sans text-slate-200">{row.name}</td>
                    <td className="py-2.5 px-4 text-right text-red-400">-{row.drawdownPct.toFixed(2)}%</td>
                    <td className="py-2.5 px-4 text-right text-slate-300">{row.ruinProbPct.toFixed(2)}%</td>
                    <td className="py-2.5 px-4 text-right text-slate-300">{row.volatility.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right text-slate-300">{row.worstLossStreak}</td>
                    <td className="py-2.5 px-4 text-right text-slate-300">{row.stopLossTriggers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
