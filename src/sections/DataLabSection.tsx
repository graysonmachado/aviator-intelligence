import React, { useMemo, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DataProvenance, DatasetRecord, DatasetStats, GameCategory } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import { apiRequest } from '../lib/apiClient';
import { deleteOwnedDocument, saveDatasetToFirestore } from '../lib/firestoreStore';
import {
  EmptyStatePanel,
  formatCategoryLabel,
  formatProvenanceLabel,
  MetricTile,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function DataLabSection() {
  const { user, datasets } = useResearch();
  const [selectedId, setSelectedId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  // Synthetic generator state
  const [synCategory, setSynCategory] = useState<GameCategory>('crash');
  const [synCount, setSynCount] = useState(300);
  const [synSeed, setSynSeed] = useState(42);
  const [synName, setSynName] = useState('Crash Synthetic Baseline');

  // Upload state
  const [uploadCategory, setUploadCategory] = useState<GameCategory>('crash');
  const [uploadProvenance, setUploadProvenance] = useState<DataProvenance>('user_imported');
  const [uploadName, setUploadName] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredDatasets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return datasets.filter(
      (d) =>
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.gameCategory.toLowerCase().includes(q) ||
        d.provenance.toLowerCase().includes(q)
    );
  }, [datasets, searchQuery]);

  const activeDataset = useMemo(
    () => datasets.find((d) => d.id === selectedId) ?? filteredDatasets[0] ?? null,
    [datasets, filteredDatasets, selectedId]
  );

  const filteredObservations = useMemo(() => {
    if (!activeDataset) return [];
    const recs = activeDataset.records ?? [];
    if (!dateFilter) return recs;
    return recs.filter((r) => r.timestamp.startsWith(dateFilter));
  }, [activeDataset, dateFilter]);

  const handleGenerateSynthetic = async () => {
    if (!user) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const data = await apiRequest<{ records: DatasetRecord[]; stats: DatasetStats }>(
        '/api/data/synthetic',
        {
          method: 'POST',
          body: JSON.stringify({
            gameCategory: synCategory,
            count: synCount,
            seed: synSeed,
          }),
        }
      );
      const id = await saveDatasetToFirestore({
        ownerId: user.uid,
        name: synName.trim() || `Synthetic ${synCategory} (Seed ${synSeed})`,
        gameCategory: synCategory,
        provenance: 'synthetic',
        records: data.records,
        validCount: data.records.length,
        missingCount: 0,
        duplicateCount: 0,
        invalidCount: 0,
        stats: data.stats,
        fileName: `synthetic_${synCategory}_${synSeed}.json`,
        format: 'synthetic',
        fileSizeBytes: JSON.stringify(data.records).length,
      });
      setSelectedId(id);
      setStatusMsg(`Generated and persisted ${data.records.length} synthetic observations.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Synthetic generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (file.size > 4_000_000) {
        throw new Error('File exceeds 4 MB safety limit.');
      }
      const rawText = await file.text();
      const format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';
      const parsed = await apiRequest<{
        validRecords: DatasetRecord[];
        totalRows: number;
        validCount: number;
        missingCount: number;
        duplicateCount: number;
        invalidCount: number;
        warnings: string[];
        stats: DatasetStats;
      }>('/api/data/parse', {
        method: 'POST',
        body: JSON.stringify({
          rawText,
          format,
          gameCategory: uploadCategory,
        }),
      });

      if (parsed.validCount === 0) {
        throw new Error('No valid observations remained after schema and range validation.');
      }

      const id = await saveDatasetToFirestore({
        ownerId: user.uid,
        name: uploadName.trim() || file.name.replace(/\.(csv|json)$/i, ''),
        gameCategory: uploadCategory,
        provenance: uploadProvenance,
        records: parsed.validRecords,
        validCount: parsed.validCount,
        missingCount: parsed.missingCount,
        duplicateCount: parsed.duplicateCount,
        invalidCount: parsed.invalidCount,
        stats: parsed.stats,
        fileName: file.name,
        format,
        fileSizeBytes: file.size,
      });
      setSelectedId(id);
      setStatusMsg(
        `Imported ${parsed.validCount} valid rows (${parsed.missingCount} missing, ${parsed.duplicateCount} duplicate, ${parsed.invalidCount} invalid skipped).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Dataset import failed.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const sanitizeCsvCell = (val: unknown) => {
    const str = String(val ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const handleExportCsv = () => {
    if (!activeDataset) return;
    const rows = ['roundId,value,timestamp,provenance'];
    for (const r of filteredObservations) {
      rows.push(
        [
          sanitizeCsvCell(r.roundId),
          Number(r.value),
          sanitizeCsvCell(r.timestamp),
          sanitizeCsvCell(activeDataset.provenance),
        ].join(',')
      );
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = activeDataset.name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'dataset';
    a.download = `${safeName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Data Laboratory"
        subtitle="Import CSV/JSON datasets, generate labeled synthetic baselines, audit data quality, and run the Statistical Intelligence Engine."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upload CSV / JSON */}
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Import Historical CSV / JSON Dataset</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Game Category</span>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value as GameCategory)}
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
              <span className="text-slate-400">Provenance Label</span>
              <select
                value={uploadProvenance}
                onChange={(e) => setUploadProvenance(e.target.value as DataProvenance)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              >
                <option value="user_imported">User-Imported Data</option>
                <option value="publicly_sourced">Publicly Sourced Data</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Dataset Name</span>
              <input
                type="text"
                placeholder="Optional label"
                value={uploadName}
                onChange={(e) => setUploadName(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              />
            </label>
          </div>
          <label className="flex items-center justify-center gap-2 border border-dashed border-white/[0.16] hover:border-blue-500/60 rounded-md p-4 cursor-pointer text-xs text-slate-300 transition-colors">
            <Upload className="w-4 h-4 text-blue-400" />
            <span>{busy ? 'Validating & Importing...' : 'Select CSV or JSON file (max 4 MB)'}</span>
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              disabled={busy}
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          <p className="text-xs text-slate-500">
            Expected columns/keys: <span className="font-mono text-slate-400">roundId</span>,{' '}
            <span className="font-mono text-slate-400">multiplier / outcome / value</span>,{' '}
            <span className="font-mono text-slate-400">timestamp</span>.
          </p>
        </div>

        {/* Synthetic Generator */}
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Synthetic Dataset Generator</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Game</span>
              <select
                value={synCategory}
                onChange={(e) => {
                  const cat = e.target.value as GameCategory;
                  setSynCategory(cat);
                  setSynName(`${formatCategoryLabel(cat)} Synthetic Baseline`);
                }}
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
              <span className="text-slate-400">Rounds (20-1000)</span>
              <input
                type="number"
                min={20}
                max={1000}
                value={synCount}
                onChange={(e) => setSynCount(Math.min(1000, Math.max(20, Number(e.target.value) || 200)))}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">PRNG Seed</span>
              <input
                type="number"
                value={synSeed}
                onChange={(e) => setSynSeed(Number(e.target.value) || 1)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Label</span>
              <input
                type="text"
                value={synName}
                onChange={(e) => setSynName(e.target.value)}
                className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-2.5 py-2 text-slate-100"
              />
            </label>
          </div>
          <button
            onClick={handleGenerateSynthetic}
            disabled={busy}
            className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-md transition-colors whitespace-nowrap"
          >
            {busy ? 'Generating...' : 'Generate Synthetic Dataset'}
          </button>
        </div>
      </div>

      {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}
      {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

      {datasets.length === 0 ? (
        <EmptyStatePanel
          title="No datasets in Data Laboratory"
          description="Upload a CSV/JSON observation log or generate a seeded synthetic dataset above to run distribution analysis, chi-square tests, and out-of-sample backtests."
          actionLabel="Generate 300-Round Crash Synthetic Dataset"
          onAction={handleGenerateSynthetic}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
          {/* Dataset Directory */}
          <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-4 space-y-3">
            <input
              type="search"
              placeholder="Search datasets or provenance..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-slate-100"
            />
            <div className="divide-y divide-white/[0.06] max-h-[540px] overflow-y-auto">
              {filteredDatasets.map((ds) => {
                const isSelected = activeDataset?.id === ds.id;
                return (
                  <div
                    key={ds.id}
                    className={`py-3 px-2 rounded-md cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-600/15' : 'hover:bg-white/[0.03]'
                    }`}
                    onClick={() => setSelectedId(ds.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-slate-100 truncate">{ds.name}</span>
                      <button
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void deleteOwnedDocument('datasets', ds.id);
                        }}
                        aria-label={`Delete ${ds.name}`}
                        className="text-slate-500 hover:text-red-400 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="mt-1">
                      <ProvenanceLine
                        items={[
                          formatProvenanceLabel(ds.provenance),
                          formatCategoryLabel(ds.gameCategory),
                          `${ds.recordCount} rows`,
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Dataset Statistical Intelligence */}
          {activeDataset && (
            <div className="xl:col-span-3 space-y-6">
              <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-100">{activeDataset.name}</h3>
                    <ProvenanceLine
                      items={[
                        formatProvenanceLabel(activeDataset.provenance),
                        formatCategoryLabel(activeDataset.gameCategory),
                        `Valid: ${activeDataset.validCount}`,
                        `Missing: ${activeDataset.missingCount}`,
                        `Duplicate: ${activeDataset.duplicateCount}`,
                        `Invalid: ${activeDataset.invalidCount}`,
                      ]}
                    />
                  </div>
                  <button
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.1] text-slate-200 rounded-md whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <MetricTile
                    label="Mean (95% CI)"
                    value={activeDataset.summaryStats.mean.toFixed(3)}
                    subtext={`[${activeDataset.summaryStats.ci95Mean[0].toFixed(2)}, ${activeDataset.summaryStats.ci95Mean[1].toFixed(2)}]`}
                  />
                  <MetricTile
                    label="Median / Mode"
                    value={activeDataset.summaryStats.median.toFixed(3)}
                    subtext={`Mode: ${activeDataset.summaryStats.mode.toFixed(2)}`}
                  />
                  <MetricTile
                    label="Std Dev / Variance"
                    value={activeDataset.summaryStats.stdDev.toFixed(3)}
                    subtext={`Var: ${activeDataset.summaryStats.variance.toFixed(2)}`}
                  />
                  <MetricTile
                    label="Autocorrelation (Lag-1)"
                    value={activeDataset.summaryStats.lag1Autocorrelation.toFixed(4)}
                    subtext={`Runs Z: ${activeDataset.summaryStats.runsTestZ.toFixed(2)} · Outliers: ${activeDataset.summaryStats.outlierCount}`}
                  />
                </div>

                <p className="text-xs text-slate-400 font-mono">
                  Randomness Diagnostic: {activeDataset.summaryStats.randomnessAssessment}
                </p>

                {activeDataset.summaryStats.chiSquare && (
                  <p className="text-xs text-slate-300 font-mono">
                    Chi-Square Goodness-of-Fit: X2 = {activeDataset.summaryStats.chiSquare.statistic} (df=
                    {activeDataset.summaryStats.chiSquare.degreesOfFreedom}, p≈
                    {activeDataset.summaryStats.chiSquare.pValueApprox}) —{' '}
                    {activeDataset.summaryStats.chiSquare.note}
                  </p>
                )}

                {activeDataset.summaryStats.crashSpecific && (
                  <div className="border-t border-white/[0.08] pt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500 block">Low (&lt;1.20x)</span>
                      <span className="text-red-400">
                        {(activeDataset.summaryStats.crashSpecific.lowMultiplierRate * 100).toFixed(2)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Above 2.00x</span>
                      <span className="text-slate-200">
                        {((activeDataset.summaryStats.crashSpecific.thresholdRates['>=2.0x'] ?? 0) * 100).toFixed(2)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">High (&gt;=5.00x)</span>
                      <span className="text-emerald-400">
                        {(activeDataset.summaryStats.crashSpecific.highMultiplierRate * 100).toFixed(2)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Max Streak &lt;2.0x</span>
                      <span className="text-slate-200">
                        {activeDataset.summaryStats.crashSpecific.maxConsecutiveBelow2x} rounds
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-100">Distribution Histogram</h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeDataset.summaryStats.histogram}>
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
                        <Bar dataKey="count" name="Observed Count" fill="#3B82F6" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-100">Moving Averages (MA-5 & MA-20)</h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={activeDataset.summaryStats.movingAverages}>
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
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Line type="monotone" dataKey="ma5" name="MA(5)" stroke="#3B82F6" dot={false} />
                        <Line type="monotone" dataKey="ma20" name="MA(20)" stroke="#8B5CF6" dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="bg-[#10131A] border border-white/[0.08] rounded-lg overflow-hidden">
                <div className="px-5 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-slate-100">
                    Observation Preview ({filteredObservations.length} records)
                  </span>
                  <input
                    type="text"
                    placeholder="Filter timestamp prefix (e.g. 2026-11)..."
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="bg-[#090B0F] border border-white/[0.1] rounded-md px-3 py-1.5 text-xs font-mono text-slate-200 w-64"
                  />
                </div>
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-[#10131A] border-b border-white/[0.08] text-slate-400">
                      <tr>
                        <th className="py-2 px-4 font-medium">Round ID</th>
                        <th className="py-2 px-4 font-medium text-right">Outcome Value</th>
                        <th className="py-2 px-4 font-medium">Timestamp</th>
                        <th className="py-2 px-4 font-medium">Provenance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                      {filteredObservations.slice(0, 50).map((rec) => (
                        <tr key={rec.roundId}>
                          <td className="py-2 px-4 text-slate-300">{rec.roundId}</td>
                          <td className="py-2 px-4 text-right text-blue-400">{rec.value}</td>
                          <td className="py-2 px-4 text-slate-400">{rec.timestamp}</td>
                          <td className="py-2 px-4 font-sans text-slate-400">
                            {formatProvenanceLabel(activeDataset.provenance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
