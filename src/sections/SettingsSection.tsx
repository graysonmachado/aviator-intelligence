import React, { useEffect, useState } from 'react';
import { useResearch } from '../context/ResearchContext';
import { updateSystemSettingsInFirestore } from '../lib/firestoreStore';
import { SectionHeader } from '../components/TerminalPrimitives';

export function SettingsSection() {
  const { user, settings, signOutUser } = useResearch();
  const [defaultCurrencyLabel, setDefaultCurrencyLabel] = useState('Virtual Credits');
  const [defaultBankroll, setDefaultBankroll] = useState(1000);
  const [defaultSeed, setDefaultSeed] = useState(42);
  const [maxBatchRounds, setMaxBatchRounds] = useState(100000);
  const [enforceRiskLimits, setEnforceRiskLimits] = useState(true);
  const [defaultStopLossPct, setDefaultStopLossPct] = useState(50);
  const [confirmLargeBatches, setConfirmLargeBatches] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setDefaultCurrencyLabel(settings.defaultCurrencyLabel);
      setDefaultBankroll(settings.defaultBankroll);
      setDefaultSeed(settings.defaultSeed);
      setMaxBatchRounds(settings.maxBatchRounds);
      setEnforceRiskLimits(settings.enforceRiskLimits);
      setDefaultStopLossPct(settings.defaultStopLossPct);
      setConfirmLargeBatches(settings.confirmLargeBatches);
    }
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setMsg(null);
    try {
      await updateSystemSettingsInFirestore(user.uid, {
        defaultCurrencyLabel,
        defaultBankroll,
        defaultSeed,
        maxBatchRounds,
        enforceRiskLimits,
        defaultStopLossPct,
        confirmLargeBatches,
      });
      setMsg('Research defaults saved to Cloud Firestore.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Settings"
        subtitle="Configure default virtual bankroll units, PRNG seeds, batch limits, and risk safeguards."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleSave}
          className="lg:col-span-2 bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-100">Simulation & Virtual Risk Defaults</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Virtual Bankroll Unit Label</span>
              <input
                type="text"
                maxLength={40}
                value={defaultCurrencyLabel}
                onChange={(e) => setDefaultCurrencyLabel(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Default Virtual Bankroll</span>
              <input
                type="number"
                min={10}
                value={defaultBankroll}
                onChange={(e) => setDefaultBankroll(Math.max(10, Number(e.target.value) || 1000))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Default PRNG Seed</span>
              <input
                type="number"
                value={defaultSeed}
                onChange={(e) => setDefaultSeed(Number(e.target.value) || 42)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Max Batch Rounds Cap</span>
              <input
                type="number"
                min={100}
                max={500000}
                value={maxBatchRounds}
                onChange={(e) => setMaxBatchRounds(Math.min(500000, Math.max(100, Number(e.target.value) || 100000)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Default Stop-Loss (%)</span>
              <input
                type="number"
                min={1}
                max={100}
                value={defaultStopLossPct}
                onChange={(e) => setDefaultStopLossPct(Math.min(100, Math.max(1, Number(e.target.value) || 50)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
              />
            </label>
          </div>

          <div className="space-y-2.5 pt-2 text-xs">
            <label className="flex items-center gap-2.5 text-slate-300">
              <input
                type="checkbox"
                checked={enforceRiskLimits}
                onChange={(e) => setEnforceRiskLimits(e.target.checked)}
              />
              <span>Enforce virtual stop-loss and maximum exposure safeguards in simulations</span>
            </label>
            <label className="flex items-center gap-2.5 text-slate-300">
              <input
                type="checkbox"
                checked={confirmLargeBatches}
                onChange={(e) => setConfirmLargeBatches(e.target.checked)}
              />
              <span>Require explicit execution summary for large multi-stream Monte Carlo batches</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
          {msg && <p className="text-xs text-emerald-400">{msg}</p>}
        </form>

        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Researcher Account & Scope</h2>
          <div className="space-y-1 text-xs">
            <div className="text-slate-200 font-medium">{user?.displayName || 'Researcher'}</div>
            <div className="text-slate-400 font-mono">{user?.email}</div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            AVIATOR INTELLIGENCE is strictly a mathematical research and virtual simulation terminal. It never connects to real-money platforms, processes payments, or claims to predict independent random outcomes.
          </p>
          <button
            onClick={() => void signOutUser()}
            className="px-4 py-2 text-xs font-medium bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.1] text-slate-200 rounded-md"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
