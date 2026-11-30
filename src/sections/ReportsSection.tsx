import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Copy, Download, FileText, RotateCcw, Trash2 } from 'lucide-react';
import type { GameCategory } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import {
  deleteOwnedDocument,
  saveReportToFirestore,
  saveSimulationJobAndResult,
  StoredReport,
  StoredSimulationResult,
} from '../lib/firestoreStore';
import {
  EmptyStatePanel,
  formatCategoryLabel,
  ProvenanceLine,
  SectionHeader,
} from '../components/TerminalPrimitives';

export function ReportsSection() {
  const { user, experiments, reports, datasets, setActiveNav, setReopenConfig } = useResearch();
  const [activeTab, setActiveTab] = useState<'experiments' | 'reports'>('experiments');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | GameCategory>('all');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [selectedReport, setSelectedReport] = useState<StoredReport | null>(null);

  const filteredExperiments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return experiments.filter((e) => {
      const catOk = categoryFilter === 'all' || e.gameCategory === categoryFilter;
      const qOk =
        !q ||
        e.strategyName.toLowerCase().includes(q) ||
        e.gameModelName.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [experiments, search, categoryFilter]);

  const comparedExperiments = useMemo(
    () => experiments.filter((e) => compareIds.includes(e.id)),
    [experiments, compareIds]
  );

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev
    );
  };

  const handleDuplicate = async (exp: StoredSimulationResult) => {
    if (!user) return;
    await saveSimulationJobAndResult(user.uid, exp, exp.aiInterpretation || '');
  };

  const handleReopen = (exp: StoredSimulationResult) => {
    setReopenConfig({
      gameCategory: exp.gameCategory,
      strategyId: exp.strategyId,
      startingBankroll: exp.summary?.startingBankroll ?? 1000,
      roundsPerExperiment: exp.roundsPerExperiment,
      experimentsCount: exp.experimentsCount,
      seed: exp.seed,
    });
    setActiveNav('simulation-engine');
  };

  const handleCreateReportFromExperiment = async (exp: StoredSimulationResult) => {
    if (!user) return;
    const ds = datasets.find((d) => d.id === exp.datasetId);
    const id = await saveReportToFirestore(user.uid, {
      title: `${exp.strategyName} (${formatCategoryLabel(exp.gameCategory)}) Study`,
      researchQuestion: `Evaluate virtual bankroll outcome, drawdown, and ruin risk of ${exp.strategyName} over ${exp.roundsPerExperiment} rounds across ${exp.experimentsCount} independent runs.`,
      gameCategory: exp.gameCategory,
      gameModelName: exp.gameModelName,
      datasetId: ds?.id ?? '',
      datasetName: ds?.name ?? 'Synthetic Mathematical Model',
      experimentId: exp.id,
      sections: {
        researchQuestion: `How does ${exp.strategyName} perform over ${exp.roundsPerExperiment} rounds per experiment under seed ${exp.seed}?`,
        selectedGameModel: `${exp.gameModelName} (v${exp.modelVersion})`,
        datasetDescription: ds
          ? `${ds.name} (${ds.recordCount} records, ${ds.provenance})`
          : 'Pure theoretical Monte Carlo sampling (no external dataset).',
        experimentAssumptions: `Starting virtual bankroll: ${exp.summary.startingBankroll}; Independent experiments: ${exp.experimentsCount}; PRNG seed: ${exp.seed}.`,
        statisticalObservations: `Win rate: ${exp.summary.winRatePct}% (${exp.summary.totalWins} wins / ${exp.summary.totalLosses} losses).`,
        simulationMethodology: `Deterministic SplitMix32/Mulberry32 independent random streams executed server-side.`,
        strategyComparison: `Mean final bankroll: ${exp.summary.meanFinalBankroll}; Median: ${exp.summary.medianFinalBankroll}; Best: ${exp.summary.bestFinalBankroll}; Worst: ${exp.summary.worstFinalBankroll}.`,
        riskAnalysis: `Max drawdown: -${exp.summary.maxDrawdownPct}% (${exp.summary.maxDrawdownAmount}); Ruin probability: ${exp.summary.ruinProbabilityPct}%; Worst losing streak: ${exp.summary.worstLossStreakObserved}.`,
        confidenceIntervals: `95% CI on mean final bankroll: [${exp.summary.ci95FinalBankroll[0]}, ${exp.summary.ci95FinalBankroll[1]}].`,
        limitations: `Simulated results rely on mathematical model assumptions and do not predict real-world casino outcomes.`,
        conclusions: `Observed mean ROI is ${exp.summary.meanRoiPct}%, reflecting the underlying house edge and variance profile.`,
      },
    });
    setActiveTab('reports');
    const created = reports.find((r) => r.id === id);
    if (created) setSelectedReport(created);
  };

  const exportExperimentCsv = (exp: StoredSimulationResult) => {
    const lines = [
      'round,medianBankroll,p10Bankroll,p90Bankroll,sampleBankroll,drawdownPct',
      ...exp.trajectorySample.map(
        (p) => `${p.round},${p.medianBankroll},${p.p10Bankroll},${p.p90Bankroll},${p.sampleBankroll},${p.drawdownPct}`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `experiment_${exp.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportReportPdf = (rep: StoredReport) => {
    const doc = new jsPDF();
    doc.setFontSize(15);
    doc.text(rep.title, 14, 18);
    doc.setFontSize(9);
    doc.text(`Model: ${rep.gameModelName} | Experiment: ${rep.experimentId || 'N/A'} | Dataset: ${rep.datasetName || 'N/A'}`, 14, 26);

    const entries: Array<[string, string]> = [
      ['1. Research Question', rep.sections.researchQuestion],
      ['2. Selected Game Model', rep.sections.selectedGameModel],
      ['3. Dataset Description', rep.sections.datasetDescription],
      ['4. Experiment Assumptions', rep.sections.experimentAssumptions],
      ['5. Statistical Observations', rep.sections.statisticalObservations],
      ['6. Simulation Methodology', rep.sections.simulationMethodology],
      ['7. Strategy Comparison', rep.sections.strategyComparison],
      ['8. Risk Analysis', rep.sections.riskAnalysis],
      ['9. Confidence Intervals', rep.sections.confidenceIntervals],
      ['10. Limitations', rep.sections.limitations],
      ['11. Conclusions', rep.sections.conclusions],
    ];

    let y = 36;
    for (const [heading, body] of entries) {
      if (y > 268) {
        doc.addPage();
        y = 18;
      }
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text(heading, 14, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const wrapped = doc.splitTextToSize(body || 'N/A', 180);
      doc.text(wrapped, 14, y);
      y += wrapped.length * 4.5 + 4;
    }

    const safePdfName = rep.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'research_report';
    doc.save(`${safePdfName}.pdf`);
  };

  const sanitizeCsvCell = (val: unknown) => {
    const str = String(val ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const exportReportCsv = (rep: StoredReport) => {
    const rows = [
      'section,content',
      ...Object.entries(rep.sections).map(
        ([k, v]) => `${sanitizeCsvCell(k)},${sanitizeCsvCell(v)}`
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeCsvName = rep.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'research_report';
    a.download = `${safeCsvName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Reports & Experiment History"
        subtitle="Search, compare, reopen, duplicate, and export persisted Monte Carlo experiments and structured 11-section research reports."
        action={
          <div className="flex bg-[#10131A] border border-white/[0.08] p-1 rounded-md">
            <button
              onClick={() => setActiveTab('experiments')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === 'experiments' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Experiment Library ({experiments.length})
            </button>
            <button
              onClick={() => setActiveTab('reports')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === 'reports' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Research Reports ({reports.length})
            </button>
          </div>
        }
      />

      {activeTab === 'experiments' ? (
        experiments.length === 0 ? (
          <EmptyStatePanel
            title="Experiment library is empty"
            description="Completed Monte Carlo simulation experiments are automatically saved with their seed, model version, parameters, and full risk metrics."
            actionLabel="Run First Simulation"
            onAction={() => setActiveNav('simulation-engine')}
          />
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-3">
              <input
                type="search"
                placeholder="Search strategy, model, or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-[#10131A] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-slate-100 w-72"
              />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | GameCategory)}
                className="bg-[#10131A] border border-white/[0.1] rounded-md px-3 py-2 text-xs text-slate-100"
              >
                <option value="all">All Game Categories</option>
                <option value="crash">Crash</option>
                <option value="roulette">Roulette</option>
                <option value="dice">Dice</option>
                <option value="slots">Slots</option>
                <option value="cards">Card Games</option>
              </select>
            </div>

            {comparedExperiments.length > 0 && (
              <div className="bg-[#10131A] border border-blue-500/30 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Side-by-Side Experiment Comparison ({comparedExperiments.length}/4)
                  </h3>
                  <button
                    onClick={() => setCompareIds([])}
                    className="text-xs text-slate-400 hover:text-slate-200"
                  >
                    Clear Comparison
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono text-xs tabular-nums">
                  {comparedExperiments.map((c) => (
                    <div key={c.id} className="bg-[#090B0F] border border-white/[0.06] rounded-md p-3 space-y-1.5">
                      <div className="font-sans font-semibold text-slate-100 truncate">{c.strategyName}</div>
                      <div className="text-slate-500">Seed {c.seed} · {c.roundsPerExperiment}x{c.experimentsCount}</div>
                      <div className={c.summary.meanRoiPct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                        Mean ROI: {c.summary.meanRoiPct >= 0 ? '+' : ''}{c.summary.meanRoiPct}%
                      </div>
                      <div className="text-slate-300">Median Final: {c.summary.medianFinalBankroll}</div>
                      <div className="text-red-400">Max DD: -{c.summary.maxDrawdownPct}%</div>
                      <div className="text-slate-300">Ruin Prob: {c.summary.ruinProbabilityPct}%</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-[#10131A] border border-white/[0.08] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-slate-400">
                      <th className="py-2.5 px-4 font-medium">Compare</th>
                      <th className="py-2.5 px-4 font-medium">Strategy / Model</th>
                      <th className="py-2.5 px-4 font-medium text-right">Seed</th>
                      <th className="py-2.5 px-4 font-medium text-right">Rounds</th>
                      <th className="py-2.5 px-4 font-medium text-right">Mean ROI</th>
                      <th className="py-2.5 px-4 font-medium text-right">Ruin %</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                    {filteredExperiments.map((exp) => (
                      <tr key={exp.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4">
                          <input
                            type="checkbox"
                            checked={compareIds.includes(exp.id)}
                            onChange={() => toggleCompare(exp.id)}
                            aria-label={`Compare ${exp.id}`}
                          />
                        </td>
                        <td className="py-2.5 px-4 font-sans">
                          <div className="font-medium text-slate-200">{exp.strategyName}</div>
                          <div className="text-[11px] text-slate-500">
                            {formatCategoryLabel(exp.gameCategory)} · v{exp.modelVersion}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-400">{exp.seed}</td>
                        <td className="py-2.5 px-4 text-right text-slate-300">
                          {(exp.roundsPerExperiment * exp.experimentsCount).toLocaleString()}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right ${
                            exp.summary.meanRoiPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {exp.summary.meanRoiPct >= 0 ? '+' : ''}
                          {exp.summary.meanRoiPct}%
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-300">
                          {exp.summary.ruinProbabilityPct}%
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              onClick={() => handleReopen(exp)}
                              title="Reopen configuration"
                              className="text-blue-400 hover:text-blue-300"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => void handleDuplicate(exp)}
                              title="Duplicate experiment"
                              className="text-slate-400 hover:text-slate-200"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => void handleCreateReportFromExperiment(exp)}
                              title="Compile structured report"
                              className="text-violet-400 hover:text-violet-300"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => exportExperimentCsv(exp)}
                              title="Export trajectory CSV"
                              className="text-slate-400 hover:text-slate-200"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => void deleteOwnedDocument('simulation_results', exp.id)}
                              title="Delete experiment"
                              className="text-slate-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      ) : reports.length === 0 ? (
        <EmptyStatePanel
          title="No structured research reports yet"
          description="Generate a 11-section quantitative report via the Gemini AI Researcher or compile one directly from any completed experiment in your Experiment Library."
          actionLabel="Open AI Researcher"
          onAction={() => setActiveNav('ai-researcher')}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-4 divide-y divide-white/[0.06]">
            {reports.map((rep) => {
              const current = selectedReport?.id === rep.id || (!selectedReport && reports[0]?.id === rep.id);
              return (
                <div
                  key={rep.id}
                  onClick={() => setSelectedReport(rep)}
                  className={`py-3 px-2 rounded-md cursor-pointer ${
                    current ? 'bg-blue-600/15' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{rep.title}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteOwnedDocument('reports', rep.id);
                      }}
                      className="text-slate-500 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="mt-1">
                    <ProvenanceLine
                      items={[
                        formatCategoryLabel(rep.gameCategory),
                        rep.experimentId ? `Exp ${rep.experimentId.slice(0, 12)}` : 'Analysis',
                      ]}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {(() => {
            const rep = selectedReport ?? reports[0];
            if (!rep) return null;
            const orderedSections: Array<[string, string]> = [
              ['1. Research Question', rep.sections.researchQuestion],
              ['2. Selected Game Model', rep.sections.selectedGameModel],
              ['3. Dataset Description', rep.sections.datasetDescription],
              ['4. Experiment Assumptions', rep.sections.experimentAssumptions],
              ['5. Statistical Observations', rep.sections.statisticalObservations],
              ['6. Simulation Methodology', rep.sections.simulationMethodology],
              ['7. Strategy Comparison', rep.sections.strategyComparison],
              ['8. Risk Analysis', rep.sections.riskAnalysis],
              ['9. Confidence Intervals', rep.sections.confidenceIntervals],
              ['10. Limitations', rep.sections.limitations],
              ['11. Conclusions', rep.sections.conclusions],
            ];
            return (
              <div className="xl:col-span-2 bg-[#10131A] border border-white/[0.08] rounded-lg p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">{rep.title}</h2>
                    <ProvenanceLine
                      items={[
                        rep.gameModelName,
                        rep.datasetName || 'No Dataset Attached',
                        rep.experimentId ? `Exp ID: ${rep.experimentId}` : 'Analytical Study',
                      ]}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => exportReportPdf(rep)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export PDF
                    </button>
                    <button
                      onClick={() => exportReportCsv(rep)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.1] text-slate-200 rounded-md"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  {orderedSections.map(([heading, content]) => (
                    <div key={heading} className="space-y-1">
                      <h3 className="text-xs font-semibold text-blue-400">{heading}</h3>
                      <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {content || 'Not specified.'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
