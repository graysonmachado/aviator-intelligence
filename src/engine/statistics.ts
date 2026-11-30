import { getGameModel } from './games';
import type { DatasetStats, GameCategory, HistogramBin } from './types';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

/**
 * Incomplete gamma complement approximation Q(a, x) for Chi-square p-value.
 */
function chiSquarePValueApprox(chi2: number, df: number): number {
  if (df <= 0 || chi2 <= 0) return 1;
  // Wilson-Hilferty transformation to standard normal
  const k = df;
  const term = Math.pow(chi2 / k, 1 / 3) - (1 - 2 / (9 * k));
  const denom = Math.sqrt(2 / (9 * k));
  const z = term / denom;
  // Standard normal survival function approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804 * Math.exp((-z * z) / 2);
  const poly =
    d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const p = z >= 0 ? poly : 1 - poly;
  return Math.min(1, Math.max(0, Number(p.toFixed(4))));
}

export function analyzeObservations(values: number[], category: GameCategory): DatasetStats {
  const n = values.length;
  if (n === 0) {
    return {
      count: 0,
      mean: 0,
      median: 0,
      mode: 0,
      stdDev: 0,
      variance: 0,
      min: 0,
      max: 0,
      percentiles: { p5: 0, p10: 0, p25: 0, p50: 0, p75: 0, p90: 0, p95: 0, p99: 0 },
      ci95Mean: [0, 0],
      histogram: [],
      movingAverages: [],
      lag1Autocorrelation: 0,
      runsTestZ: 0,
      randomnessAssessment: 'Insufficient observations for statistical analysis.',
      outlierCount: 0,
      outlierThresholdHigh: 0,
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const median = percentile(sorted, 50);

  // Mode (rounded to 2 decimals for continuous data)
  const freqMap = new Map<number, number>();
  let mode = sorted[0];
  let bestFreq = 0;
  for (const v of values) {
    const key = Math.round(v * 100) / 100;
    const next = (freqMap.get(key) ?? 0) + 1;
    freqMap.set(key, next);
    if (next > bestFreq) {
      bestFreq = next;
      mode = key;
    }
  }

  const sqDiffs = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0);
  const variance = n > 1 ? sqDiffs / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);
  const se = stdDev / Math.sqrt(n);
  const ci95Mean: [number, number] = [
    Number((mean - 1.96 * se).toFixed(4)),
    Number((mean + 1.96 * se).toFixed(4)),
  ];

  const p25 = percentile(sorted, 25);
  const p75 = percentile(sorted, 75);
  const iqr = p75 - p25;
  const outlierThresholdHigh = p75 + 1.5 * iqr;
  const outlierCount = values.filter((v) => v > outlierThresholdHigh || v < p25 - 1.5 * iqr).length;

  // Lag-1 autocorrelation
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    den += Math.pow(values[i] - mean, 2);
    if (i > 0) {
      num += (values[i] - mean) * (values[i - 1] - mean);
    }
  }
  const lag1Autocorrelation = den > 0 ? Number((num / den).toFixed(4)) : 0;

  // Wald-Wolfowitz runs test around median
  let runs = 1;
  let nAbove = 0;
  let nBelow = 0;
  let prevSign: boolean | null = null;
  for (const v of values) {
    const isAbove = v >= median;
    if (isAbove) nAbove++;
    else nBelow++;
    if (prevSign !== null && isAbove !== prevSign) {
      runs++;
    }
    prevSign = isAbove;
  }
  let runsTestZ = 0;
  if (nAbove > 0 && nBelow > 0 && n > 2) {
    const expectedRuns = (2 * nAbove * nBelow) / n + 1;
    const varRuns =
      (2 * nAbove * nBelow * (2 * nAbove * nBelow - n)) / (Math.pow(n, 2) * (n - 1));
    if (varRuns > 0) {
      runsTestZ = Number(((runs - expectedRuns) / Math.sqrt(varRuns)).toFixed(4));
    }
  }
  const randomnessAssessment =
    n < 30
      ? 'Sample size under 30 observations; diagnostics have low statistical power.'
      : Math.abs(runsTestZ) <= 1.96 && Math.abs(lag1Autocorrelation) <= 2 / Math.sqrt(n)
        ? 'Sequence exhibits no statistically significant deviation from independence (p > 0.05).'
        : 'Sample shows mild run/serial clustering; check data provenance or sampling window before assuming non-independence.';

  // Moving averages (sampled to at most 180 points for clean UI charts)
  const maStep = Math.max(1, Math.floor(n / 180));
  const movingAverages: Array<{ index: number; value: number; ma5: number; ma20: number }> = [];
  for (let i = 0; i < n; i += maStep) {
    const slice5 = values.slice(Math.max(0, i - 4), i + 1);
    const slice20 = values.slice(Math.max(0, i - 19), i + 1);
    const ma5 = slice5.reduce((a, b) => a + b, 0) / slice5.length;
    const ma20 = slice20.reduce((a, b) => a + b, 0) / slice20.length;
    movingAverages.push({
      index: i + 1,
      value: Number(values[i].toFixed(3)),
      ma5: Number(ma5.toFixed(3)),
      ma20: Number(ma20.toFixed(3)),
    });
  }

  // Domain-aware histogram & Chi-square test
  let histogram: HistogramBin[] = [];
  let chiSquare: DatasetStats['chiSquare'];

  if (category === 'crash') {
    const edges = [
      { label: '1.00-1.20x', min: 1.0, max: 1.2 },
      { label: '1.20-1.50x', min: 1.2, max: 1.5 },
      { label: '1.50-2.00x', min: 1.5, max: 2.0 },
      { label: '2.00-3.00x', min: 2.0, max: 3.0 },
      { label: '3.00-5.00x', min: 3.0, max: 5.0 },
      { label: '5.00-10.0x', min: 5.0, max: 10.0 },
      { label: '10.0x+', min: 10.0, max: Number.POSITIVE_INFINITY },
    ];
    const h = getGameModel('crash').definition.houseEdge;
    histogram = edges.map((e) => {
      const count = values.filter((v) => v >= e.min && v < e.max).length;
      // Theoretical probability mass under P(M >= x) = (1 - h) / x
      const pLower = e.min <= 1.0 ? 1 : (1 - h) / e.min;
      const pUpper = Number.isFinite(e.max) ? (1 - h) / e.max : 0;
      const expectedFrequency = Math.max(0, pLower - pUpper);
      return {
        label: e.label,
        min: e.min,
        max: Number.isFinite(e.max) ? e.max : sorted[sorted.length - 1],
        count,
        frequency: Number((count / n).toFixed(4)),
        expectedFrequency: Number(expectedFrequency.toFixed(4)),
      };
    });

    if (n >= 35) {
      let chi2 = 0;
      for (const bin of histogram) {
        const expected = (bin.expectedFrequency ?? 0) * n;
        if (expected > 0) {
          chi2 += Math.pow(bin.count - expected, 2) / expected;
        }
      }
      const df = histogram.length - 1;
      const pVal = chiSquarePValueApprox(chi2, df);
      chiSquare = {
        statistic: Number(chi2.toFixed(3)),
        degreesOfFreedom: df,
        pValueApprox: pVal,
        consistentWithBaseline: pVal >= 0.05,
        note:
          pVal >= 0.05
            ? 'Observed frequencies do not reject the theoretical inverse-multiplier baseline (alpha = 0.05).'
            : 'Observed frequencies diverge from the 1% house-edge baseline; inspect dataset provenance or sample size.',
      };
    }
  } else {
    const binCount = 8;
    const minVal = sorted[0];
    const maxVal = sorted[sorted.length - 1];
    const span = Math.max(0.01, maxVal - minVal);
    const width = span / binCount;
    for (let b = 0; b < binCount; b++) {
      const lo = minVal + b * width;
      const hi = b === binCount - 1 ? maxVal + 1e-9 : minVal + (b + 1) * width;
      const count = values.filter((v) => v >= lo && v < hi).length;
      histogram.push({
        label: `${lo.toFixed(1)}-${(lo + width).toFixed(1)}`,
        min: Number(lo.toFixed(2)),
        max: Number((lo + width).toFixed(2)),
        count,
        frequency: Number((count / n).toFixed(4)),
      });
    }
  }

  // Crash-specific threshold & inter-arrival metrics
  let crashSpecific: DatasetStats['crashSpecific'];
  if (category === 'crash') {
    const thresholds = [1.5, 2.0, 3.0, 5.0, 10.0];
    const thresholdRates: Record<string, number> = {};
    for (const t of thresholds) {
      thresholdRates[`>=${t.toFixed(1)}x`] = Number(
        (values.filter((v) => v >= t).length / n).toFixed(4)
      );
    }
    const lowMultiplierRate = Number((values.filter((v) => v < 1.2).length / n).toFixed(4));
    const highMultiplierRate = Number((values.filter((v) => v >= 5.0).length / n).toFixed(4));

    let curBelow2 = 0;
    let maxBelow2 = 0;
    let curAbove2 = 0;
    let maxAbove2 = 0;
    const gaps2x: number[] = [];
    const gaps5x: number[] = [];
    let last2x = -1;
    let last5x = -1;

    values.forEach((v, idx) => {
      if (v < 2.0) {
        curBelow2++;
        curAbove2 = 0;
        if (curBelow2 > maxBelow2) maxBelow2 = curBelow2;
      } else {
        curAbove2++;
        curBelow2 = 0;
        if (curAbove2 > maxAbove2) maxAbove2 = curAbove2;
        if (last2x !== -1) gaps2x.push(idx - last2x);
        last2x = idx;
      }
      if (v >= 5.0) {
        if (last5x !== -1) gaps5x.push(idx - last5x);
        last5x = idx;
      }
    });

    crashSpecific = {
      thresholdRates,
      lowMultiplierRate,
      highMultiplierRate,
      maxConsecutiveBelow2x: maxBelow2,
      maxConsecutiveAtOrAbove2x: maxAbove2,
      meanInterArrival2x:
        gaps2x.length > 0 ? Number((gaps2x.reduce((a, b) => a + b, 0) / gaps2x.length).toFixed(2)) : 0,
      meanInterArrival5x:
        gaps5x.length > 0 ? Number((gaps5x.reduce((a, b) => a + b, 0) / gaps5x.length).toFixed(2)) : 0,
    };
  }

  return {
    count: n,
    mean: Number(mean.toFixed(4)),
    median: Number(median.toFixed(4)),
    mode: Number(mode.toFixed(4)),
    stdDev: Number(stdDev.toFixed(4)),
    variance: Number(variance.toFixed(4)),
    min: Number(sorted[0].toFixed(4)),
    max: Number(sorted[sorted.length - 1].toFixed(4)),
    percentiles: {
      p5: Number(percentile(sorted, 5).toFixed(4)),
      p10: Number(percentile(sorted, 10).toFixed(4)),
      p25: Number(p25.toFixed(4)),
      p50: Number(median.toFixed(4)),
      p75: Number(p75.toFixed(4)),
      p90: Number(percentile(sorted, 90).toFixed(4)),
      p95: Number(percentile(sorted, 95).toFixed(4)),
      p99: Number(percentile(sorted, 99).toFixed(4)),
    },
    ci95Mean,
    histogram,
    movingAverages,
    lag1Autocorrelation,
    runsTestZ,
    randomnessAssessment,
    outlierCount,
    outlierThresholdHigh: Number(outlierThresholdHigh.toFixed(4)),
    chiSquare,
    crashSpecific,
  };
}
