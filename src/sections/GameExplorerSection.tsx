import React, { useMemo, useState } from 'react';
import { getAllGameDefinitions, getGameModel } from '../engine/games';
import type { GameCategory, GameModelParameters } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import { saveGameModelToFirestore } from '../lib/firestoreStore';
import {
  formatCategoryLabel,
  MetricTile,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function GameExplorerSection() {
  const { user, savedModels, setActiveNav, setReopenConfig } = useResearch();
  const definitions = useMemo(() => getAllGameDefinitions(), []);
  const [selectedCat, setSelectedCat] = useState<GameCategory>('crash');
  const [targetMultiplier, setTargetMultiplier] = useState(2.0);
  const [houseEdge, setHouseEdge] = useState(0.01);
  const [wheelType, setWheelType] = useState<'european' | 'american'>('european');
  const [rouletteBetType, setRouletteBetType] = useState<'red_black' | 'even_odd' | 'dozen' | 'straight'>('red_black');
  const [diceDirection, setDiceDirection] = useState<'over' | 'under'>('under');
  const [diceTarget, setDiceTarget] = useState(49.5);
  const [reelCount, setReelCount] = useState<3 | 5>(3);
  const [deckCount, setDeckCount] = useState(1);
  const [cardTargetRank, setCardTargetRank] = useState(8);
  const [savingMsg, setSavingMsg] = useState<string | null>(null);

  const activeDef = definitions.find((d) => d.category === selectedCat) ?? definitions[0];
  const model = getGameModel(selectedCat);

  const params: Partial<GameModelParameters> = useMemo(
    () => ({
      houseEdge,
      wheelType,
      rouletteBetType,
      diceDirection,
      diceTarget,
      reelCount,
      deckCount,
      cardTargetRank,
    }),
    [houseEdge, wheelType, rouletteBetType, diceDirection, diceTarget, reelCount, deckCount, cardTargetRank]
  );

  const theory = useMemo(
    () => model.calculateTheoreticalMetrics(targetMultiplier, params),
    [model, targetMultiplier, params]
  );

  const handleSaveSnapshot = async () => {
    if (!user) return;
    setSavingMsg(null);
    await saveGameModelToFirestore(user.uid, {
      ...activeDef,
      name: `${activeDef.name} (${(theory.houseEdge * 100).toFixed(2)}% edge)`,
      houseEdge: Number(theory.houseEdge.toFixed(4)),
      theoreticalRtp: Number(theory.theoreticalRtp.toFixed(4)),
      parameters: { ...activeDef.parameters, ...params },
    });
    setSavingMsg('Model snapshot persisted to Cloud Firestore.');
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Game Explorer"
        subtitle="Inspect mathematical models, theoretical RTP, house edge assumptions, and exact payout formulas across all supported game categories."
        action={
          <button
            onClick={() => {
              setReopenConfig({
                gameCategory: selectedCat,
                startingBankroll: 1000,
                roundsPerExperiment: 1000,
                experimentsCount: 50,
                seed: 42,
              });
              setActiveNav('simulation-engine');
            }}
            className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors whitespace-nowrap"
          >
            Simulate Model
          </button>
        }
      />

      <div className="flex flex-wrap gap-2 bg-[#10131A] border border-white/[0.08] p-1.5 rounded-lg w-fit">
        {definitions.map((def) => (
          <button
            key={def.id}
            onClick={() => {
              setSelectedCat(def.category);
              setHouseEdge(def.houseEdge);
              setSavingMsg(null);
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              selectedCat === def.category
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
            }`}
          >
            {formatCategoryLabel(def.category)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-100">{activeDef.name}</h2>
            <div className="mt-1">
              <ProvenanceLine
                items={[
                  'Synthetic Mathematical Model',
                  `Version ${activeDef.version}`,
                  'Independent Round Assumption',
                ]}
              />
            </div>
            <p className="mt-3 text-sm text-slate-400 leading-relaxed">{activeDef.description}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricTile
              label="Win Probability"
              value={`${(theory.winProbability * 100).toFixed(2)}%`}
              subtext="Exact analytical P(win)"
              tone="accent"
            />
            <MetricTile
              label="Payout Multiplier"
              value={`${theory.payoutMultiplier.toFixed(2)}x`}
              subtext="Gross return on win"
            />
            <MetricTile
              label="Expected Value / Unit"
              value={`${(theory.expectedValuePerUnit * 100).toFixed(2)}%`}
              subtext={`House edge: ${(theory.houseEdge * 100).toFixed(2)}%`}
              tone={theory.expectedValuePerUnit >= 0 ? 'positive' : 'negative'}
            />
            <MetricTile
              label="Theoretical RTP"
              value={`${(theory.theoreticalRtp * 100).toFixed(2)}%`}
              subtext={`Variance/unit: ${theory.variancePerUnit.toFixed(2)}`}
            />
          </div>

          <div className="border-t border-white/[0.08] pt-4 space-y-2">
            <h3 className="text-xs font-medium text-slate-300">Mathematical Specification</h3>
            <div className="grid grid-cols-1 gap-2 font-mono text-xs text-slate-300 bg-[#090B0F] border border-white/[0.06] rounded-md p-3">
              <div>
                <span className="text-slate-500">Win Probability: </span>
                {activeDef.formulas.winProbability}
              </div>
              <div>
                <span className="text-slate-500">Expected Value: </span>
                {activeDef.formulas.expectedValue}
              </div>
              <div>
                <span className="text-slate-500">Payout Rule: </span>
                {activeDef.formulas.payoutRule}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">Model Parameter Controls</h3>

          {selectedCat === 'crash' && (
            <>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Target Cash-Out Multiplier (x)</span>
                <input
                  type="number"
                  step="0.05"
                  min={1.01}
                  max={100}
                  value={targetMultiplier}
                  onChange={(e) => setTargetMultiplier(Math.max(1.01, Number(e.target.value) || 1.01))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">House Edge Assumption (%)</span>
                <input
                  type="number"
                  step="0.25"
                  min={0}
                  max={15}
                  value={Number((houseEdge * 100).toFixed(2))}
                  onChange={(e) => setHouseEdge(Math.min(0.15, Math.max(0, Number(e.target.value) / 100)))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>
            </>
          )}

          {selectedCat === 'roulette' && (
            <>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Wheel Type</span>
                <select
                  value={wheelType}
                  onChange={(e) => setWheelType(e.target.value as 'european' | 'american')}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
                >
                  <option value="european">European (Single Zero, 37 pockets)</option>
                  <option value="american">American (Double Zero, 38 pockets)</option>
                </select>
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Bet Structure</span>
                <select
                  value={rouletteBetType}
                  onChange={(e) =>
                    setRouletteBetType(e.target.value as 'red_black' | 'even_odd' | 'dozen' | 'straight')
                  }
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
                >
                  <option value="red_black">Red / Black (2x)</option>
                  <option value="even_odd">Even / Odd (2x)</option>
                  <option value="dozen">Dozen 1-12 (3x)</option>
                  <option value="straight">Straight Single Number (36x)</option>
                </select>
              </label>
            </>
          )}

          {selectedCat === 'dice' && (
            <>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Direction</span>
                <select
                  value={diceDirection}
                  onChange={(e) => setDiceDirection(e.target.value as 'over' | 'under')}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
                >
                  <option value="under">Roll Under Target</option>
                  <option value="over">Roll Over Target</option>
                </select>
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Target Threshold (1.00 - 98.00)</span>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={98}
                  value={diceTarget}
                  onChange={(e) => setDiceTarget(Math.min(98, Math.max(1, Number(e.target.value) || 50)))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">House Edge (%)</span>
                <input
                  type="number"
                  step="0.25"
                  min={0}
                  max={10}
                  value={Number((houseEdge * 100).toFixed(2))}
                  onChange={(e) => setHouseEdge(Math.min(0.1, Math.max(0, Number(e.target.value) / 100)))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>
            </>
          )}

          {selectedCat === 'slots' && (
            <>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Reel Structure</span>
                <select
                  value={reelCount}
                  onChange={(e) => setReelCount(Number(e.target.value) as 3 | 5)}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
                >
                  <option value={3}>3-Reel Weighted Paytable</option>
                  <option value={5}>5-Reel Extended Bonus</option>
                </select>
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Target House Edge (%)</span>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={15}
                  value={Number((houseEdge * 100).toFixed(2))}
                  onChange={(e) => setHouseEdge(Math.min(0.15, Math.max(0.01, Number(e.target.value) / 100)))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>
            </>
          )}

          {selectedCat === 'cards' && (
            <>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Shoe Deck Count (1 - 8)</span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={deckCount}
                  onChange={(e) => setDeckCount(Math.min(8, Math.max(1, Number(e.target.value) || 1)))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>
              <label className="block space-y-1.5 text-xs">
                <span className="text-slate-400">Beat Target Rank (2 - 13)</span>
                <input
                  type="number"
                  min={2}
                  max={13}
                  value={cardTargetRank}
                  onChange={(e) => setCardTargetRank(Math.min(13, Math.max(2, Number(e.target.value) || 8)))}
                  className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>
            </>
          )}

          <button
            onClick={handleSaveSnapshot}
            className="w-full py-2 px-4 text-xs font-medium bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.1] text-slate-200 rounded-md transition-colors"
          >
            Save Parameter Snapshot
          </button>

          {savingMsg && <p className="text-xs text-emerald-400">{savingMsg}</p>}
          <p className="text-xs text-slate-500 leading-relaxed">
            Synthetic game models formalize mathematical assumptions for controlled research; they are never an exact replica of a proprietary platform.
          </p>
        </div>
      </div>

      {savedModels.length > 0 && (
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Saved Custom Model Configurations</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-2 px-3 font-medium">Name</th>
                  <th className="py-2 px-3 font-medium">Category</th>
                  <th className="py-2 px-3 font-medium text-right">House Edge</th>
                  <th className="py-2 px-3 font-medium text-right">Theoretical RTP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                {savedModels.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 px-3 font-sans text-slate-200">{m.name}</td>
                    <td className="py-2 px-3 font-sans text-slate-400">{formatCategoryLabel(m.category)}</td>
                    <td className="py-2 px-3 text-right text-red-400">{(m.houseEdge * 100).toFixed(2)}%</td>
                    <td className="py-2 px-3 text-right text-emerald-400">{(m.theoreticalRtp * 100).toFixed(2)}%</td>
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
