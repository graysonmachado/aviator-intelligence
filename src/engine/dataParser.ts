import { getGameModel } from './games';
import { SeededRandom } from './prng';
import { analyzeObservations } from './statistics';
import type { DataProvenance, DatasetRecord, DatasetStats, GameCategory } from './types';

export interface ParsedDatasetResult {
  validRecords: DatasetRecord[];
  totalRows: number;
  validCount: number;
  missingCount: number;
  duplicateCount: number;
  invalidCount: number;
  warnings: string[];
  stats: DatasetStats;
}

function validateValueForCategory(val: number, category: GameCategory): boolean {
  if (!Number.isFinite(val)) return false;
  switch (category) {
    case 'crash':
      return val >= 1.0 && val <= 1_000_000;
    case 'roulette':
      return Number.isInteger(val) && val >= 0 && val <= 37;
    case 'dice':
      return val >= 0 && val <= 100;
    case 'slots':
      return val >= 0 && val <= 100_000;
    case 'cards':
      return Number.isInteger(val) && val >= 2 && val <= 14;
  }
}

export function parseCsvOrJsonDataset(
  rawText: string,
  format: 'csv' | 'json',
  category: GameCategory
): ParsedDatasetResult {
  const warnings: string[] = [];
  let rawRows: Array<Record<string, unknown>> = [];

  if (format === 'json') {
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) {
      throw new Error('JSON dataset must be an array of observation objects.');
    }
    rawRows = parsed.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
  } else {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) {
      throw new Error('CSV dataset must include a header row and at least one data row.');
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      rawRows.push(obj);
    }
  }

  const totalRows = rawRows.length;
  const seenRoundIds = new Set<string>();
  const validRecords: DatasetRecord[] = [];
  let missingCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    const roundIdRaw =
      row.roundId ?? row.round_id ?? row.roundid ?? row.spin_id ?? row.spinid ?? row.id ?? `row_${i + 1}`;
    const roundId = String(roundIdRaw).trim();

    const rawValue =
      row.multiplier ??
      row.outcome ??
      row.outcome_number ??
      row.value ??
      row.payout ??
      row.rank;

    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
      missingCount++;
      continue;
    }

    const numericValue = Number(rawValue);
    if (!validateValueForCategory(numericValue, category)) {
      invalidCount++;
      continue;
    }

    if (roundId && seenRoundIds.has(roundId)) {
      duplicateCount++;
      continue;
    }
    seenRoundIds.add(roundId);

    const timestampRaw = row.timestamp ?? row.observedAt ?? row.observed_at ?? row.date;
    const timestamp =
      timestampRaw && String(timestampRaw).trim().length > 0
        ? String(timestampRaw).trim()
        : new Date(Date.now() - (totalRows - i) * 60_000).toISOString();

    const extraField = row.wheel_type ?? row.game_id ?? row.result_symbols ?? row.target_threshold;
    validRecords.push({
      roundId: roundId || `row_${i + 1}`,
      value: numericValue,
      timestamp,
      extra: extraField !== undefined ? String(extraField) : undefined,
    });
  }

  if (missingCount > 0) warnings.push(`${missingCount} rows skipped due to missing values.`);
  if (duplicateCount > 0) warnings.push(`${duplicateCount} duplicate round identifiers excluded.`);
  if (invalidCount > 0) warnings.push(`${invalidCount} rows rejected for invalid ${category} bounds.`);

  const stats = analyzeObservations(
    validRecords.map((r) => r.value),
    category
  );

  return {
    validRecords,
    totalRows,
    validCount: validRecords.length,
    missingCount,
    duplicateCount,
    invalidCount,
    warnings,
    stats,
  };
}

export function generateSyntheticDataset(params: {
  category: GameCategory;
  count: number;
  seed: number;
  houseEdge?: number;
  provenance?: DataProvenance;
}): {
  records: DatasetRecord[];
  stats: DatasetStats;
} {
  const count = Math.min(1000, Math.max(20, Math.round(params.count)));
  const model = getGameModel(params.category);
  const rng = new SeededRandom(params.seed);
  const baseTime = Date.now() - count * 45_000;
  const records: DatasetRecord[] = [];

  for (let i = 0; i < count; i++) {
    const sample = model.sampleOutcome(() => rng.next(), {
      houseEdge: params.houseEdge,
    });
    records.push({
      roundId: `syn_${params.category}_${params.seed}_${i + 1}`,
      value: sample.value,
      label: sample.label,
      timestamp: new Date(baseTime + i * 45_000).toISOString(),
    });
  }

  const stats = analyzeObservations(
    records.map((r) => r.value),
    params.category
  );

  return { records, stats };
}
