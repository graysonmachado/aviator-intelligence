import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { PRESET_STRATEGIES } from '../engine/strategy';
import type { GameCategory, StrategyConfig } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import { deleteOwnedDocument, saveStrategyToFirestore } from '../lib/firestoreStore';
import {
  formatCategoryLabel,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function StrategyLabSection() {
  const { user, customStrategies, allStrategies, experiments, setActiveNav, setReopenConfig } = useResearch();

  const [name, setName] = useState('Custom Fractional Threshold');
  const [description, setDescription] = useState(
    'Research configuration testing fractional exposure with strict stop-loss limits.'
  );
  const [gameCategory, setGameCategory] = useState<GameCategory>('crash');
  const [stakeMode, setStakeMode] = useState<'fixed' | 'percentage'>('percentage');
  const [baseStake, setBaseStake] = useState(10);
  const [stakePercentage, setStakePercentage] = useState(2);
  const [cashOutMode, setCashOutMode] = useState<'fixed' | 'variable'>('fixed');
  const [targetMultiplier, setTargetMultiplier] = useState(2.0);
  const [variableStep, setVariableStep] = useState(0);
  const [progressionType, setProgressionType] = useState<
    'flat' | 'progressive' | 'reverse_progressive' | 'random_baseline'
  >('flat');
  const [progressionFactor, setProgressionFactor] = useState(1.5);
  const [maxRounds, setMaxRounds] = useState(1000);
  const [stopLoss, setStopLoss] = useState(400);
  const [profitTarget, setProfitTarget] = useState(1000);
  const [maxConsecutiveLosses, setMaxConsecutiveLosses] = useState(15);
  const [maxBankrollExposurePct, setMaxBankrollExposurePct] = useState(20);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const experimentCountByStrategy = useMemo(() => {
    const map = new Map<string, number>();
    for (const exp of experiments) {
      map.set(exp.strategyName, (map.get(exp.strategyName) ?? 0) + 1);
    }
    return map;
  }, [experiments]);

  const loadPresetIntoEditor = (s: StrategyConfig) => {
    setName(`${s.name} (Copy)`);
    setDescription(s.description);
    setGameCategory(s.gameCategory);
    setStakeMode(s.stakeMode);
    setBaseStake(s.baseStake);
    setStakePercentage(s.stakePercentage);
    setCashOutMode(s.cashOutMode);
    setTargetMultiplier(s.targetMultiplier);
    setVariableStep(s.variableStep);
    setProgressionType(s.progressionType);
    setProgressionFactor(s.progressionFactor);
    setMaxRounds(s.maxRounds);
    setStopLoss(s.stopLoss);
    setProfitTarget(s.profitTarget);
    setMaxConsecutiveLosses(s.maxConsecutiveLosses);
    setMaxBankrollExposurePct(s.maxBankrollExposurePct);
  };

  const handleSaveStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setMsg(null);
    try {
      await saveStrategyToFirestore(user.uid, {
        id: 'temp',
        name,
        description,
        gameCategory,
        version: '1.0.0',
        stakeMode,
        baseStake,
        stakePercentage,
        cashOutMode,
        targetMultiplier,
        variableStep,
        progressionType,
        progressionFactor,
        maxRounds,
        stopLoss,
        profitTarget,
        maxConsecutiveLosses,
        maxBankrollExposurePct,
      });
      setMsg(`Strategy "${name}" saved to Cloud Firestore.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Strategy Laboratory"
        subtitle="Build, version, and configure virtual staking and cash-out hypotheses. No strategy alters underlying game expected value."
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <form
          onSubmit={handleSaveStrategy}
          className="xl:col-span-2 bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-100">Visual Strategy Editor</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Strategy Name</span>
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Target Game Category</span>
              <select
                value={gameCategory}
                onChange={(e) => setGameCategory(e.target.value as GameCategory)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
              >
                <option value="crash">Crash</option>
                <option value="roulette">Roulette</option>
                <option value="dice">Dice</option>
                <option value="slots">Slots</option>
                <option value="cards">Card Games</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-400">Hypothesis Description</span>
            <textarea
              rows={2}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
            />
          </label>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Stake Mode</span>
              <select
                value={stakeMode}
                onChange={(e) => setStakeMode(e.target.value as 'fixed' | 'percentage')}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                <option value="fixed">Fixed Virtual Stake</option>
                <option value="percentage">Percentage Bankroll</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Base Stake (Credits)</span>
              <input
                type="number"
                min={0.5}
                step="0.5"
                value={baseStake}
                onChange={(e) => setBaseStake(Math.max(0.5, Number(e.target.value) || 1))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Stake % Bankroll</span>
              <input
                type="number"
                min={0.1}
                max={100}
                step="0.1"
                value={stakePercentage}
                onChange={(e) => setStakePercentage(Math.min(100, Math.max(0.1, Number(e.target.value) || 1)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Target Multiplier (x)</span>
              <input
                type="number"
                min={1.01}
                step="0.05"
                value={targetMultiplier}
                onChange={(e) => setTargetMultiplier(Math.max(1.01, Number(e.target.value) || 1.5))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Cash-Out Mode</span>
              <select
                value={cashOutMode}
                onChange={(e) => setCashOutMode(e.target.value as 'fixed' | 'variable')}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                <option value="fixed">Fixed Multiplier</option>
                <option value="variable">Variable Step</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Variable Step</span>
              <input
                type="number"
                step="0.05"
                value={variableStep}
                onChange={(e) => setVariableStep(Number(e.target.value) || 0)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Progression Rule</span>
              <select
                value={progressionType}
                onChange={(e) =>
                  setProgressionType(
                    e.target.value as 'flat' | 'progressive' | 'reverse_progressive' | 'random_baseline'
                  )
                }
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                <option value="flat">Flat</option>
                <option value="progressive">Progressive (on loss)</option>
                <option value="reverse_progressive">Reverse Progressive</option>
                <option value="random_baseline">Random Baseline</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Progression Factor</span>
              <input
                type="number"
                min={0.5}
                max={5}
                step="0.1"
                value={progressionFactor}
                onChange={(e) => setProgressionFactor(Math.min(5, Math.max(0.5, Number(e.target.value) || 1)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
          </div>

          <div className="border-t border-white/[0.08] pt-3 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Session Round Limit</span>
              <input
                type="number"
                min={1}
                value={maxRounds}
                onChange={(e) => setMaxRounds(Math.max(1, Number(e.target.value) || 1000))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Virtual Stop-Loss</span>
              <input
                type="number"
                min={0}
                value={stopLoss}
                onChange={(e) => setStopLoss(Math.max(0, Number(e.target.value) || 0))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Virtual Profit Target</span>
              <input
                type="number"
                min={0}
                value={profitTarget}
                onChange={(e) => setProfitTarget(Math.max(0, Number(e.target.value) || 0))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Max Consec Losses</span>
              <input
                type="number"
                min={0}
                value={maxConsecutiveLosses}
                onChange={(e) => setMaxConsecutiveLosses(Math.max(0, Number(e.target.value) || 0))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Max Exposure %</span>
              <input
                type="number"
                min={1}
                max={100}
                value={maxBankrollExposurePct}
                onChange={(e) => setMaxBankrollExposurePct(Math.min(100, Math.max(1, Number(e.target.value) || 10)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500">
              All strategies are saved strictly for virtual simulation and mathematical comparison.
            </span>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Custom Strategy'}
            </button>
          </div>
          {msg && <p className="text-xs text-emerald-400">{msg}</p>}
        </form>

        {/* Preset Strategies Quick Loader */}
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Preset Research Strategies</h2>
          <div className="divide-y divide-white/[0.06]">
            {PRESET_STRATEGIES.map((preset) => (
              <div key={preset.id} className="py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">{preset.name}</span>
                  <button
                    onClick={() => loadPresetIntoEditor(preset)}
                    className="text-xs text-blue-400 hover:text-blue-300 whitespace-nowrap"
                  >
                    Load in Editor
                  </button>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{preset.description}</p>
                <ProvenanceLine
                  items={[
                    preset.stakeMode === 'fixed'
                      ? `${preset.baseStake} credits`
                      : `${preset.stakePercentage}% bankroll`,
                    `${preset.targetMultiplier}x target`,
                    preset.progressionType.replace('_', ' '),
                  ]}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Saved Custom & Preset Directory */}
      <div className="bg-[#10131A] border border-white/[0.08] rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-white/[0.08]">
          <h3 className="text-sm font-semibold text-slate-100">
            Active Strategy Library ({customStrategies.length} custom · {PRESET_STRATEGIES.length} presets)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-slate-400">
                <th className="py-2.5 px-4 font-medium">Strategy Name</th>
                <th className="py-2.5 px-4 font-medium">Game</th>
                <th className="py-2.5 px-4 font-medium">Stake Sizing</th>
                <th className="py-2.5 px-4 font-medium text-right">Target</th>
                <th className="py-2.5 px-4 font-medium text-right">Experiments</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
              {allStrategies.map((s) => {
                const isCustom = customStrategies.some((c) => c.id === s.id);
                return (
                  <tr key={s.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-sans font-medium text-slate-200">{s.name}</td>
                    <td className="py-2.5 px-4 font-sans text-slate-400">
                      {formatCategoryLabel(s.gameCategory)}
                    </td>
                    <td className="py-2.5 px-4 font-sans text-slate-300">
                      {s.stakeMode === 'fixed' ? `${s.baseStake} fixed` : `${s.stakePercentage}%`} ·{' '}
                      {s.progressionType.replace('_', ' ')}
                    </td>
                    <td className="py-2.5 px-4 text-right text-blue-400">
                      {s.targetMultiplier.toFixed(2)}x
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-300">
                      {experimentCountByStrategy.get(s.name) ?? 0}
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-3 font-sans">
                      <button
                        onClick={() => {
                          setReopenConfig({
                            gameCategory: s.gameCategory,
                            strategyId: s.id,
                            startingBankroll: 1000,
                            roundsPerExperiment: s.maxRounds,
                            experimentsCount: 50,
                            seed: 42,
                          });
                          setActiveNav('simulation-engine');
                        }}
                        className="text-blue-400 hover:text-blue-300"
                      >
                        Simulate
                      </button>
                      {isCustom && (
                        <button
                          onClick={() => void deleteOwnedDocument('strategies', s.id)}
                          className="text-slate-500 hover:text-red-400 inline-flex items-center"
                          aria-label={`Delete ${s.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
