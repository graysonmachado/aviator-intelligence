import React from 'react';
import type { DataProvenance, GameCategory } from '../engine/types';

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-white/[0.08]">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">{title}</h1>
        <p className="mt-1 text-sm text-slate-400 max-w-3xl">{subtitle}</p>
      </div>
      {action ? <div className="flex items-center gap-3 shrink-0">{action}</div> : null}
    </div>
  );
}

export function MetricTile({
  label,
  value,
  subtext,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'neutral' | 'positive' | 'negative' | 'accent';
}) {
  const toneClass =
    tone === 'positive'
      ? 'text-emerald-400'
      : tone === 'negative'
        ? 'text-red-400'
        : tone === 'accent'
          ? 'text-blue-400'
          : 'text-slate-100';

  return (
    <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-4 flex flex-col justify-between gap-2">
      <span className="text-xs font-medium text-slate-400">{label}</span>
      <span className={`text-2xl font-mono font-semibold tabular-nums tracking-tight ${toneClass}`}>
        {value}
      </span>
      {subtext ? (
        <span className="text-xs text-slate-500 font-mono tabular-nums truncate">{subtext}</span>
      ) : null}
    </div>
  );
}

export function EmptyStatePanel({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="bg-[#10131A] border border-white/[0.08] rounded-lg p-10 text-center max-w-2xl mx-auto my-8 space-y-4">
      <h3 className="text-base font-semibold text-slate-100">{title}</h3>
      <p className="text-sm text-slate-400 leading-relaxed">{description}</p>
      <div>
        <button
          onClick={onAction}
          className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors whitespace-nowrap"
        >
          {actionLabel}
        </button>
      </div>
    </div>
  );
}

export function formatProvenanceLabel(provenance: DataProvenance): string {
  switch (provenance) {
    case 'synthetic':
      return 'Synthetic Data';
    case 'user_imported':
      return 'User-Imported Data';
    case 'publicly_sourced':
      return 'Publicly Sourced Data';
    case 'theoretical_model':
      return 'Theoretical Model Data';
  }
}

export function formatCategoryLabel(category: GameCategory | 'multi'): string {
  switch (category) {
    case 'crash':
      return 'Crash Games';
    case 'roulette':
      return 'Roulette';
    case 'dice':
      return 'Dice';
    case 'slots':
      return 'Slots';
    case 'cards':
      return 'Card Games';
    case 'multi':
      return 'Multi-Game';
  }
}

export function ProvenanceLine({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
      {items.map((item, idx) => (
        <React.Fragment key={`${item}-${idx}`}>
          {idx > 0 ? (
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
          ) : null}
          <span>{item}</span>
        </React.Fragment>
      ))}
    </div>
  );
}
