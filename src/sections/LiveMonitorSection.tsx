import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Plus, Upload } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getGameModel } from '../engine/games';
import { SeededRandom } from '../engine/prng';
import type { GameCategory } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import { saveObservationToFirestore } from '../lib/firestoreStore';
import {
  formatCategoryLabel,
  MetricTile,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function LiveMonitorSection() {
  const { user, observations } = useResearch();
  const [category, setCategory] = useState<GameCategory>('crash');
  const [manualValue, setManualValue] = useState('2.15');
  const [threshold, setThreshold] = useState(2.0);
  const [streaming, setStreaming] = useState(false);
  const [streamItems, setStreamItems] = useState<
    Array<{ id: string; value: number; label: string; source: 'synthetic_stream'; observedAt: string }>
  >([]);
  const rngRef = useRef<SeededRandom>(new SeededRandom(Date.now()));

  useEffect(() => {
    if (!streaming) return;
    const model = getGameModel(category);
    const interval = setInterval(() => {
      const sample = model.sampleOutcome(() => rngRef.current.next());
      setStreamItems((prev) => [
        {
          id: `stream_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          value: sample.value,
          label: sample.label,
          source: 'synthetic_stream',
          observedAt: new Date().toISOString(),
        },
        ...prev.slice(0, 79),
      ]);
    }, 1200);
    return () => clearInterval(interval);
  }, [streaming, category]);

  const combined = useMemo(() => {
    const persisted = observations
      .filter((o) => o.gameCategory === category)
      .map((o) => ({
        id: o.id,
        value: o.value,
        label: o.label,
        source: o.source,
        observedAt: o.observedAt,
      }));
    return [...streamItems, ...persisted].slice(0, 80);
  }, [streamItems, observations, category]);

  const chartData = useMemo(() => {
    return [...combined]
      .reverse()
      .map((item, idx) => ({
        index: idx + 1,
        value: item.value,
        source: item.source,
      }));
  }, [combined]);

  const thresholdRate = useMemo(() => {
    if (combined.length === 0) return 0;
    return (combined.filter((c) => c.value >= threshold).length / combined.length) * 100;
  }, [combined, threshold]);

  const handleAddManual = async () => {
    if (!user) return;
    const val = Number(manualValue);
    if (!Number.isFinite(val)) return;
    await saveObservationToFirestore({
      ownerId: user.uid,
      gameCategory: category,
      source: 'manual',
      value: val,
      label: `${val}`,
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 25);
    for (const line of lines) {
      const num = Number(line.split(',').pop());
      if (Number.isFinite(num)) {
        await saveObservationToFirestore({
          ownerId: user.uid,
          gameCategory: category,
          source: 'uploaded_file',
          value: num,
          label: `${num} (file)`,
        });
      }
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Live Research Monitor"
        subtitle="Monitor manual entries, user-uploaded observation logs, and explicitly labeled synthetic simulation streams. Never connected to external gambling platforms."
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => setStreaming((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                streaming
                  ? 'bg-red-600/20 text-red-300 border border-red-500/40'
                  : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}
            >
              {streaming ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {streaming ? 'Stop Synthetic Stream' : 'Start Synthetic Stream'}
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Latest Observation"
          value={combined[0] ? String(combined[0].value) : '—'}
          subtext={combined[0] ? `${combined[0].source.replace('_', ' ')}` : 'Awaiting observations'}
          tone="accent"
        />
        <MetricTile
          label="Observation Count"
          value={String(combined.length)}
          subtext={formatCategoryLabel(category)}
        />
        <MetricTile
          label={`Frequency >= ${threshold.toFixed(2)}`}
          value={`${thresholdRate.toFixed(1)}%`}
          subtext="Rolling window hit rate"
        />
        <MetricTile
          label="Stream Mode"
          value={streaming ? 'Synthetic Active' : 'Idle'}
          subtext="Internal mathematical engine only"
          tone={streaming ? 'positive' : 'neutral'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Observation Controls</h2>
          <label className="block space-y-1 text-xs">
            <span className="text-slate-400">Game Category</span>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as GameCategory);
                setStreamItems([]);
              }}
              className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-slate-100"
            >
              <option value="crash">Crash</option>
              <option value="roulette">Roulette</option>
              <option value="dice">Dice</option>
              <option value="slots">Slots</option>
              <option value="cards">Card Games</option>
            </select>
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-slate-400">Threshold Frequency Target</span>
            <input
              type="number"
              step="0.1"
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value) || 2)}
              className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-slate-100"
            />
          </label>
          <div className="border-t border-white/[0.08] pt-3 space-y-2">
            <span className="text-xs text-slate-400 block">Manual Observation Entry (Persisted)</span>
            <div className="flex gap-2">
              <input
                type="number"
                step="0.01"
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                className="flex-1 bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 font-mono text-xs text-slate-100"
              />
              <button
                onClick={handleAddManual}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.1] text-slate-100 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Log
              </button>
            </div>
          </div>
          <label className="flex items-center justify-center gap-2 border border-dashed border-white/[0.14] rounded-md p-3 cursor-pointer text-xs text-slate-300 hover:border-blue-500/50">
            <Upload className="w-3.5 h-3.5 text-blue-400" />
            <span>Import Observation Log (CSV, up to 25 rows)</span>
            <input type="file" accept=".csv,.txt" onChange={handleImportFile} className="hidden" />
          </label>
        </div>

        <div className="lg:col-span-2 bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Rolling Observation Sequence</h2>
            <ProvenanceLine items={[formatCategoryLabel(category), `${combined.length} observations`]} />
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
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
                <Line type="monotone" dataKey="value" name="Outcome" stroke="#3B82F6" dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="bg-[#10131A] border border-white/[0.08] rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-white/[0.08]">
          <h3 className="text-sm font-semibold text-slate-100">Recent Observation History (With Explicit Provenance)</h3>
        </div>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-slate-400">
                <th className="py-2 px-4 font-medium">Source Provenance</th>
                <th className="py-2 px-4 font-medium">Outcome Label</th>
                <th className="py-2 px-4 font-medium text-right">Numeric Value</th>
                <th className="py-2 px-4 font-medium">Observed Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
              {combined.slice(0, 30).map((obs) => (
                <tr key={obs.id}>
                  <td className="py-2 px-4 font-sans text-slate-300">
                    {obs.source === 'synthetic_stream'
                      ? 'Synthetic Stream (Internal Engine)'
                      : obs.source === 'uploaded_file'
                        ? 'User-Uploaded File'
                        : 'Manual Observation'}
                  </td>
                  <td className="py-2 px-4 text-slate-300">{obs.label}</td>
                  <td className="py-2 px-4 text-right text-blue-400">{obs.value}</td>
                  <td className="py-2 px-4 text-slate-500">{obs.observedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
