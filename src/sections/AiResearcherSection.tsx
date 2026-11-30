import React, { useMemo, useState } from 'react';
import { FileText, Plus, Send, Trash2 } from 'lucide-react';
import type { GameCategory, ResearchReportSections } from '../engine/types';
import { useResearch } from '../context/ResearchContext';
import { apiRequest } from '../lib/apiClient';
import {
  deleteOwnedDocument,
  saveOrUpdateAiSession,
  saveReportToFirestore,
  StoredAiMessage,
} from '../lib/firestoreStore';
import { ProvenanceLine, SectionHeader } from '../components/TerminalPrimitives';

const QUICK_PROMPTS = [
  'Compare five virtual cash-out strategies across 1,000 crash rounds with a 1,000 virtual bankroll and seed 42.',
  'Analyse my latest dataset statistics and test whether its distribution matches the 1% house edge theoretical baseline.',
  'Explain why a progressive stake strategy has negative expected return despite frequent small wins.',
  'Design an experiment and generate a formal research report comparing conservative (1.35x) vs aggressive (5.00x) crash thresholds.',
];

interface AiApiResponse {
  reply: string;
  toolCalls: Array<{ name: string; args: Record<string, unknown>; result: unknown }>;
  generatedReport: {
    title: string;
    researchQuestion: string;
    gameCategory: GameCategory | 'multi';
    gameModelName: string;
    datasetId: string;
    datasetName: string;
    experimentId: string;
    sections: ResearchReportSections;
  } | null;
}

export function AiResearcherSection() {
  const { user, aiSessions, datasets, allStrategies, experiments, setActiveNav } = useResearch();
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedReportNotice, setSavedReportNotice] = useState<string | null>(null);

  const activeSession = useMemo(
    () => aiSessions.find((s) => s.id === activeSessionId) ?? aiSessions[0] ?? null,
    [aiSessions, activeSessionId]
  );

  const messages: StoredAiMessage[] = activeSession?.messages ?? [];

  const handleNewSession = () => {
    setActiveSessionId('__new__');
    setErrorMsg(null);
    setSavedReportNotice(null);
  };

  const sendPrompt = async (promptText: string) => {
    if (!user || !promptText.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    setSavedReportNotice(null);

    const userMsg: StoredAiMessage = {
      role: 'user',
      content: promptText.trim(),
      timestamp: new Date().toISOString(),
    };
    const prevMessages = activeSessionId === '__new__' ? [] : messages;
    const historyForApi = prevMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const response = await apiRequest<AiApiResponse>('/api/ai/research', {
        method: 'POST',
        body: JSON.stringify({
          message: userMsg.content,
          history: historyForApi,
          context: {
            datasets: datasets.slice(0, 10).map((d) => ({
              id: d.id,
              name: d.name,
              gameCategory: d.gameCategory,
              provenance: d.provenance,
              recordCount: d.recordCount,
              records: d.records.slice(0, 500).map((r) => ({
                roundId: r.roundId,
                value: r.value,
                timestamp: r.timestamp,
              })),
            })),
            strategies: allStrategies.slice(0, 20),
            recentExperiments: experiments.slice(0, 10).map((e) => ({
              id: e.id,
              gameCategory: e.gameCategory,
              gameModelName: e.gameModelName,
              strategyName: e.strategyName,
              seed: e.seed,
              roundsPerExperiment: e.roundsPerExperiment,
              experimentsCount: e.experimentsCount,
              summary: e.summary as unknown as Record<string, unknown>,
            })),
          },
        }),
      });

      const assistantMsg: StoredAiMessage = {
        role: 'assistant',
        content: response.reply,
        timestamp: new Date().toISOString(),
        toolCalls: response.toolCalls.map((t) => ({
          name: t.name,
          args: t.args,
          resultSummary: JSON.stringify(t.result).slice(0, 350),
        })),
      };

      const nextMessages = [...prevMessages, userMsg, assistantMsg];
      const existingSessionId = activeSessionId === '__new__' ? undefined : activeSession?.id;
      const savedSessionId = await saveOrUpdateAiSession({
        ownerId: user.uid,
        sessionId: existingSessionId,
        title:
          existingSessionId && activeSession
            ? activeSession.title
            : userMsg.content.slice(0, 80),
        gameCategory: 'multi',
        messages: nextMessages,
        citedExperimentIds: experiments.slice(0, 5).map((e) => e.id),
        citedDatasetIds: datasets.slice(0, 5).map((d) => d.id),
      });
      setActiveSessionId(savedSessionId);
      setInput('');

      if (response.generatedReport) {
        const repId = await saveReportToFirestore(user.uid, response.generatedReport);
        setSavedReportNotice(`Structured research report "${response.generatedReport.title}" saved (${repId}).`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to contact AI Researcher.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="AI Researcher"
        subtitle="Server-side Gemini quantitative analyst grounded by controlled simulation, statistics, EV, backtesting, and risk backend tools."
        action={
          <button
            onClick={handleNewSession}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.1] text-slate-100 rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Session
          </button>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        {/* Saved Research Sessions */}
        <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-4 space-y-3">
          <h2 className="text-xs font-semibold text-slate-300">Saved Research Sessions</h2>
          {aiSessions.length === 0 ? (
            <p className="text-xs text-slate-500">
              No saved sessions yet. Ask a quantitative question to start a session.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06] max-h-[540px] overflow-y-auto">
              {aiSessions.map((sess) => {
                const isSelected = activeSessionId !== '__new__' && activeSession?.id === sess.id;
                return (
                  <div
                    key={sess.id}
                    onClick={() => setActiveSessionId(sess.id)}
                    className={`py-2.5 px-2 rounded-md cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-600/15' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-slate-200 line-clamp-2">
                        {sess.title}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteOwnedDocument('ai_research_sessions', sess.id);
                        }}
                        className="text-slate-500 hover:text-red-400 shrink-0"
                        aria-label="Delete session"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="mt-1">
                      <ProvenanceLine items={[`${sess.messages.length} msgs`]} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Conversation Panel */}
        <div className="xl:col-span-3 bg-[#10131A] border border-white/[0.08] rounded-lg flex flex-col min-h-[600px]">
          <div className="p-4 border-b border-white/[0.08] flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((q, idx) => (
              <button
                key={idx}
                onClick={() => void sendPrompt(q)}
                disabled={loading}
                className="text-left text-xs px-3 py-1.5 bg-[#161B24] hover:bg-white/[0.08] border border-white/[0.08] rounded-md text-slate-300 transition-colors"
              >
                {q.length > 68 ? `${q.slice(0, 68)}…` : q}
              </button>
            ))}
          </div>

          <div className="flex-1 p-5 space-y-5 overflow-y-auto max-h-[500px]">
            {(activeSessionId === '__new__' || messages.length === 0) && (
              <div className="text-xs text-slate-400 space-y-2 leading-relaxed max-w-2xl">
                <p className="font-semibold text-slate-200">
                  Gemini Quantitative Analyst Protocol
                </p>
                <p>
                  Every numerical claim, strategy comparison, p-value, and backtest in this workspace is executed via verified backend mathematical functions (`getDatasetStatistics`, `calculateExpectedValue`, `runSimulation`, `compareStrategies`, `runBacktest`, `calculateRiskMetrics`, `generateResearchReport`).
                </p>
              </div>
            )}

            {activeSessionId !== '__new__' &&
              messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`space-y-2 ${
                    msg.role === 'user' ? 'pl-8' : 'pr-4'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                    <span className={msg.role === 'user' ? 'text-blue-400' : 'text-violet-400'}>
                      {msg.role === 'user' ? 'Researcher' : 'AI Analyst'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(msg.timestamp).toLocaleTimeString()}</span>
                  </div>

                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="bg-[#090B0F] border border-white/[0.06] rounded-md p-3 space-y-1.5">
                      <span className="text-[11px] font-mono text-slate-400 block">
                        Executed Backend Tools ({msg.toolCalls.length})
                      </span>
                      {msg.toolCalls.map((tc, tIdx) => (
                        <div key={tIdx} className="text-[11px] font-mono text-slate-400 break-all">
                          <span className="text-blue-400">{tc.name}</span>(
                          {JSON.stringify(tc.args)})
                        </div>
                      ))}
                    </div>
                  )}

                  <div
                    className={`rounded-lg p-4 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-blue-600/15 border border-blue-500/20 text-slate-100'
                        : 'bg-[#161B24] border border-white/[0.08] text-slate-200'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              ))}

            {loading && (
              <div className="text-xs font-mono text-blue-400">
                Executing backend mathematical tools and synthesizing research analysis...
              </div>
            )}
          </div>

          {savedReportNotice && (
            <div className="mx-5 mb-3 px-4 py-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-md flex items-center justify-between text-xs text-emerald-300">
              <span>{savedReportNotice}</span>
              <button
                onClick={() => setActiveNav('reports')}
                className="inline-flex items-center gap-1 font-medium underline"
              >
                <FileText className="w-3.5 h-3.5" />
                Open Reports
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="mx-5 mb-3 px-4 py-2.5 bg-red-500/10 border border-red-500/30 rounded-md text-xs text-red-300">
              {errorMsg}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(input);
            }}
            className="p-4 border-t border-white/[0.08] flex gap-3"
          >
            <input
              type="text"
              placeholder="Ask a research question (e.g., Compare 5 strategies or test dataset significance)..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              className="flex-1 bg-[#090B0F] border border-white/[0.1] rounded-md px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-md transition-colors whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              Analyze
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
