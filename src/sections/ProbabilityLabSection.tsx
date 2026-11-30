import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getGameModel } from '../engine/games';
import { calculateRiskMetrics } from '../engine/simulator';
import type { GameCategory } from '../engine/types';
import { MetricTile, SectionHeader } from '../components/TerminalPrimitives';

export function ProbabilityLabSection() {
  const [category, setCategory] = useState<GameCategory>('crash');
  const [targetMultiplier, setTargetMultiplier] = useState(2.0);
  const [houseEdgePct, setHouseEdgePct] = useState(1.0);
  const [bankroll, setBankroll] = useState(1000);
  const [stake, setStake] = useState(20);
  const [horizonRounds, setHorizonRounds] = useState(500);
  const [streakLength, setStreakLength] = useState(8);

  // Independent vs dependent (finite shoe) demonstration
  const [decks, setDecks] = useState(1);
  const [removedWinners, setRemovedWinners] = useState(4);

  const model = getGameModel(category);
  const theory = useMemo(
    () => model.calculateTheoreticalMetrics(targetMultiplier, { houseEdge: houseEdgePct / 100 }),
    [model, targetMultiplier, houseEdgePct]
  );

  const risk = useMemo(
    () =>
      calculateRiskMetrics({
        gameCategory: category,
        startingBankroll: bankroll,
        currentBankroll: bankroll,
        stakeAmount: stake,
        targetMultiplier,
        horizonRounds,
        houseEdge: houseEdgePct / 100,
      }),
    [category, bankroll, stake, targetMultiplier, horizonRounds, houseEdgePct]
  );

  const streakLossProbPct = useMemo(() => {
    const q = 1 - theory.winProbability;
    return Math.pow(q, streakLength) * 100;
  }, [theory.winProbability, streakLength]);

  const distributionCurve = useMemo(() => {
    const points: Array<{ target: string; winProbPct: number; evPct: number }> = [];
    const h = houseEdgePct / 100;
    for (let t = 1.1; t <= 10.0; t += 0.45) {
      const m = model.calculateTheoreticalMetrics(t, { houseEdge: h });
      points.push({
        target: `${t.toFixed(2)}x`,
        winProbPct: Number((m.winProbability * 100).toFixed(2)),
        evPct: Number((m.expectedValuePerUnit * 100).toFixed(2)),
      });
    }
    return points;
  }, [model, houseEdgePct]);

  const totalCards = decks * 52;
  const initialHighCards = decks * 20; // 10, J, Q, K, A
  const indepProb = (initialHighCards / totalCards) * 100;
  const depProb =
    ((Math.max(0, initialHighCards - removedWinners)) / Math.max(1, totalCards - removedWinners)) * 100;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Probability Laboratory"
        subtitle="Interactive expected value, house edge, RTP, streak probability, finite-deck conditional probability, and risk-of-ruin calculators."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Model Assumptions</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Game Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as GameCategory)}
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
              <span className="text-slate-400">Target Payout (x)</span>
              <input
                type="number"
                step="0.1"
                min={1.01}
                max={100}
                value={targetMultiplier}
                onChange={(e) => setTargetMultiplier(Math.max(1.01, Number(e.target.value) || 2))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">House Edge (%)</span>
              <input
                type="number"
                step="0.25"
                min={0}
                max={20}
                value={houseEdgePct}
                onChange={(e) => setHouseEdgePct(Math.min(20, Math.max(0, Number(e.target.value) || 0)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Loss Streak k</span>
              <input
                type="number"
                min={1}
                max={50}
                value={streakLength}
                onChange={(e) => setStreakLength(Math.min(50, Math.max(1, Number(e.target.value) || 5)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Virtual Bankroll</span>
              <input
                type="number"
                min={10}
                value={bankroll}
                onChange={(e) => setBankroll(Math.max(10, Number(e.target.value) || 1000))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Virtual Stake</span>
              <input
                type="number"
                min={1}
                value={stake}
                onChange={(e) => setStake(Math.max(1, Number(e.target.value) || 10))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
          </div>
          <label className="block space-y-1 text-xs">
            <span className="text-slate-400">Horizon (Rounds)</span>
            <input
              type="number"
              min={10}
              max={50000}
              value={horizonRounds}
              onChange={(e) => setHorizonRounds(Math.min(50000, Math.max(10, Number(e.target.value) || 500)))}
              className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
            />
          </label>
        </div>

        <div className="lg:col-span-2 space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricTile
              label="Win Probability"
              value={`${(theory.winProbability * 100).toFixed(2)}%`}
              subtext={`Payout: ${theory.payoutMultiplier.toFixed(2)}x`}
              tone="accent"
            />
            <MetricTile
              label="Expected Value"
              value={`${(theory.expectedValuePerUnit * 100).toFixed(2)}%`}
              subtext={`RTP: ${(theory.theoreticalRtp * 100).toFixed(2)}%`}
              tone={theory.expectedValuePerUnit >= 0 ? 'positive' : 'negative'}
            />
            <MetricTile
              label={`${streakLength}-Loss Streak Prob`}
              value={`${streakLossProbPct.toFixed(4)}%`}
              subtext={`Expected max in ${horizonRounds}: ${risk.lossStreakExpectedMax}`}
            />
            <MetricTile
              label="Horizon Risk of Ruin"
              value={`${risk.estimatedRiskOfRuinPct.toFixed(2)}%`}
              subtext={`Horizon SD: ${risk.volatility.toFixed(1)}`}
              tone={risk.estimatedRiskOfRuinPct > 25 ? 'negative' : 'neutral'}
            />
          </div>

          <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Survival / Win Probability vs Target Multiplier
            </h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={distributionCurve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="target" stroke="#64748B" fontSize={10} />
                  <YAxis stroke="#64748B" fontSize={11} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#161B24',
                      border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 6,
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="winProbPct" name="Win Probability %" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Formulas & Independent vs Dependent Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Core Mathematical Formulas</h3>
          <div className="space-y-2 text-xs font-mono text-slate-300 bg-[#090B0F] border border-white/[0.06] rounded-md p-4">
            <div>EV = P(win) * (Payout - 1) - (1 - P(win)) * 1</div>
            <div>RTP = 1 - HouseEdge = P(win) * Payout</div>
            <div>Streak Prob (Independent): P(k losses) = (1 - P(win))^k</div>
            <div>Expected Max Loss Streak (N rounds) ≈ ln(N) / -ln(1 - P(win))</div>
            <div>Model Rule: {model.definition.formulas.winProbability}</div>
          </div>
        </div>

        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">
            Independent vs Dependent Events (Finite-Deck Conditional Probability)
          </h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Decks in Shoe (1 - 8)</span>
              <input
                type="number"
                min={1}
                max={8}
                value={decks}
                onChange={(e) => setDecks(Math.min(8, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Observed High Cards Drawn</span>
              <input
                type="number"
                min={0}
                max={decks * 20}
                value={removedWinners}
                onChange={(e) => setRemovedWinners(Math.min(decks * 20, Math.max(0, Number(e.target.value) || 0)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3 font-mono text-xs tabular-nums">
            <div className="bg-[#090B0F] border border-white/[0.06] rounded-md p-3">
              <span className="text-slate-500 block">Independent (With Replacement)</span>
              <span className="text-lg text-slate-100">{indepProb.toFixed(2)}%</span>
            </div>
            <div className="bg-[#090B0F] border border-white/[0.06] rounded-md p-3">
              <span className="text-slate-500 block">Conditional (Without Replacement)</span>
              <span className="text-lg text-blue-400">{depProb.toFixed(2)}%</span>
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Crash, roulette, and dice rounds are independent: prior streaks never alter the next round&apos;s probability. Conditional shifts occur only in finite without-replacement processes like card shoes.
          </p>
        </div>
      </div>
    </div>
  );
}
