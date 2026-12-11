import {
  CardinalityLevel,
  CategoricalStats,
  ColumnProfile,
  CorrelationPair,
  DatasetProfile,
  DatetimeStats,
  HistogramBin,
  InferredColumnType,
  NumericStats,
  ParsedTableResult,
  PreprocessingRequirement,
  QualityIssue,
  ValueCount,
} from './types';

const MISSING_TOKENS = new Set([
  '',
  'null',
  'na',
  'n/a',
  'n.a.',
  '#n/a',
  '#na',
  'nan',
  'none',
  'undefined',
  'nil',
  'missing',
  '?',
  '-',
  '--',
]);

const BOOLEAN_TOKENS = new Set(['true', 'false', 'yes', 'no', 't', 'f', 'y', 'n']);

export function isMissingValue(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length === 0 || MISSING_TOKENS.has(trimmed);
}

/**
 * Parses clean numeric strings including currency symbols, %, and thousands separators.
 */
export function parseCleanNumber(raw: string): number | null {
  let s = raw.trim();
  if (!s || isMissingValue(s)) return null;

  // Accounting negatives e.g. "(1,234.50)"
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Strip common currency prefixes/suffixes and %
  s = s.replace(/^[₹$€£¥]\s*/, '').replace(/\s*%$/, '').trim();
  if (!s) return null;

  // Strip commas if formatted with grouping separators (e.g., 1,234,567.89 or 1,00,000)
  if (/^[+-]?\d{1,3}(?:,\d{2,3})+(?:\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, '');
  } else if (/^[+-]?\d+(?:,\d{3})+$/.test(s)) {
    s = s.replace(/,/g, '');
  }

  // Reject hex/octal/binary/non-numeric strings
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) {
    return null;
  }

  const val = Number(s);
  if (!Number.isFinite(val)) return null;
  return negative ? -val : val;
}

/**
 * Detects likely datetime values without falsely capturing plain integers/floats.
 */
export function parseLikelyDateMs(raw: string): number | null {
  const s = raw.trim();
  if (s.length < 6 || s.length > 40) return null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null; // plain numbers are not dates

  const hasDateSeparators =
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s) ||
    /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}/.test(s) ||
    /^(?:\d{1,2}[-\s])?[A-Za-z]{3,9}[-\s]\d{1,4}/.test(s) ||
    /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s);

  if (!hasDateSeparators) return null;

  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return null;
  // Reasonable year range 1900-2100
  if (ms < -2208988800000 || ms > 4102444800000) return null;
  return ms;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return sorted[base] + rest * (next - sorted[base]);
}

function buildHistogram(values: number[], min: number, max: number): HistogramBin[] {
  if (values.length === 0) return [];
  if (min === max) {
    return [{ bin: formatCompactNum(min), count: values.length }];
  }
  const binCount = Math.min(8, Math.max(4, Math.ceil(Math.sqrt(values.length))));
  const width = (max - min) / binCount;
  const counts = new Array<number>(binCount).fill(0);
  for (const v of values) {
    let idx = Math.floor((v - min) / width);
    if (idx >= binCount) idx = binCount - 1;
    if (idx < 0) idx = 0;
    counts[idx]++;
  }
  return counts.map((count, i) => {
    const start = min + i * width;
    const end = min + (i + 1) * width;
    return {
      bin: `${formatCompactNum(start)}–${formatCompactNum(end)}`,
      count,
    };
  });
}

function formatCompactNum(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
}

function computeNumericStats(nums: number[]): NumericStats {
  const sorted = [...nums].sort((a, b) => a - b);
  const n = sorted.length;
  const min = sorted[0];
  const max = sorted[n - 1];
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const median = quantile(sorted, 0.5);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;

  const variance =
    n > 1 ? sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);

  let skewness = 0;
  if (n >= 3 && std > 0) {
    const m3 = sorted.reduce((acc, v) => acc + Math.pow((v - mean) / std, 3), 0);
    skewness = (n / ((n - 1) * (n - 2))) * m3;
  }

  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;
  const outlierCount =
    iqr > 0 ? sorted.filter((v) => v < lowerFence || v > upperFence).length : 0;

  return {
    min,
    max,
    mean: Number(mean.toFixed(4)),
    median: Number(median.toFixed(4)),
    std: Number(std.toFixed(4)),
    skewness: Number(skewness.toFixed(3)),
    q1: Number(q1.toFixed(4)),
    q3: Number(q3.toFixed(4)),
    iqr: Number(iqr.toFixed(4)),
    outlierCount,
    histogram: buildHistogram(sorted, min, max),
  };
}

function guessDatetimeFrequency(sortedMs: number[]): string {
  if (sortedMs.length < 2) return 'Single timestamp';
  const diffsDays: number[] = [];
  for (let i = 1; i < sortedMs.length; i++) {
    const diff = (sortedMs[i] - sortedMs[i - 1]) / (1000 * 60 * 60 * 24);
    if (diff > 0) diffsDays.push(diff);
  }
  if (diffsDays.length === 0) return 'Simultaneous / duplicate timestamps';
  diffsDays.sort((a, b) => a - b);
  const medianDiff = quantile(diffsDays, 0.5);
  if (medianDiff < 0.04) return 'Sub-hourly / Event-level';
  if (medianDiff < 0.5) return 'Hourly';
  if (medianDiff <= 1.5) return 'Daily';
  if (medianDiff <= 9) return 'Weekly';
  if (medianDiff <= 35) return 'Monthly';
  if (medianDiff <= 105) return 'Quarterly';
  return 'Yearly / Irregular';
}

function classifyCardinality(uniqueCount: number, nonNullCount: number): CardinalityLevel {
  if (uniqueCount <= 1) return 'constant';
  if (nonNullCount > 0 && uniqueCount === nonNullCount && nonNullCount >= 5) return 'unique';
  if (uniqueCount <= 10) return 'low';
  if (uniqueCount <= 40) return 'medium';
  return 'high';
}

function isLikelyIdColumnName(name: string): boolean {
  return /(^id$|_id$|^id_|uuid|guid|email|phone|mobile|ssn|pan|aadhaar|account_no|hash|token|serial|invoice_no|order_no|ticket_no)/i.test(
    name.trim()
  );
}

function pearsonCorrelation(xs: (number | null)[], ys: (number | null)[]): number {
  const pairs: [number, number][] = [];
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const y = ys[i];
    if (x !== null && y !== null) {
      pairs.push([x, y]);
    }
  }
  if (pairs.length < 3) return 0;

  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of pairs) {
    sumX += x;
    sumY += y;
  }
  const meanX = sumX / pairs.length;
  const meanY = sumY / pairs.length;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (const [x, y] of pairs) {
    const dx = x - meanX;
    const dy = y - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return 0;
  return Number((num / denom).toFixed(3));
}

function buildRepresentativeSample(
  headers: string[],
  rows: string[][],
  columnProfiles: ColumnProfile[],
  maxRows = 50
): Record<string, string | number | boolean | null>[] {
  const n = rows.length;
  const selectedIndices: number[] = [];
  if (n <= maxRows) {
    for (let i = 0; i < n; i++) selectedIndices.push(i);
  } else {
    const step = (n - 1) / (maxRows - 1);
    const seen = new Set<number>();
    for (let k = 0; k < maxRows; k++) {
      const idx = Math.min(n - 1, Math.round(k * step));
      if (!seen.has(idx)) {
        seen.add(idx);
        selectedIndices.push(idx);
      }
    }
  }

  return selectedIndices.map((rowIndex) => {
    const row = rows[rowIndex];
    const record: Record<string, string | number | boolean | null> = {};
    headers.forEach((h, colIdx) => {
      const raw = row[colIdx] ?? '';
      if (isMissingValue(raw)) {
        record[h] = null;
        return;
      }
      const type = columnProfiles[colIdx]?.inferredType;
      if (type === 'numeric' || type === 'integer') {
        const parsed = parseCleanNumber(raw);
        record[h] = parsed !== null ? parsed : raw.trim().slice(0, 120);
      } else if (type === 'boolean') {
        const lower = raw.trim().toLowerCase();
        record[h] = lower === 'true' || lower === 'yes' || lower === 't' || lower === 'y';
      } else {
        record[h] = raw.trim().slice(0, 120);
      }
    });
    return record;
  });
}

export function profileDataset(parsed: ParsedTableResult): DatasetProfile {
  const { headers, rows, fileName, fileSizeBytes, sheetName } = parsed;
  const rowCount = rows.length;
  const columnCount = headers.length;

  // Duplicate row check + memory estimate
  const seenRows = new Set<string>();
  let duplicateRowCount = 0;
  let cellCharBytes = 0;
  for (const row of rows) {
    const normalizedCells = row.map((cell) => {
      cellCharBytes += cell.length * 2 + 16;
      return cell.trim();
    });
    const key = JSON.stringify(normalizedCells);
    if (seenRows.has(key)) {
      duplicateRowCount++;
    } else {
      seenRows.add(key);
    }
  }
  const memoryEstimateBytes = cellCharBytes + rowCount * 48 + columnCount * 128;

  const numericVectors = new Map<string, (number | null)[]>();
  const columns: ColumnProfile[] = [];

  for (let c = 0; c < columnCount; c++) {
    const colName = headers[c];
    let missingCount = 0;
    let whitespaceIssueCount = 0;
    const freqMap = new Map<string, number>();
    const lowerToOriginals = new Map<string, Set<string>>();

    const parsedNums: number[] = [];
    const parsedVector: (number | null)[] = new Array(rowCount).fill(null);
    const parsedDates: number[] = [];
    let boolHits = 0;
    let totalWordCount = 0;
    let totalCharCount = 0;

    for (let r = 0; r < rowCount; r++) {
      const raw = rows[r][c] ?? '';
      if (isMissingValue(raw)) {
        missingCount++;
        continue;
      }

      if (raw !== raw.trim()) {
        whitespaceIssueCount++;
      }
      const trimmed = raw.trim();
      freqMap.set(trimmed, (freqMap.get(trimmed) ?? 0) + 1);

      const lower = trimmed.toLowerCase();
      if (!lowerToOriginals.has(lower)) {
        lowerToOriginals.set(lower, new Set());
      }
      lowerToOriginals.get(lower)!.add(trimmed);

      totalCharCount += trimmed.length;
      totalWordCount += trimmed.split(/\s+/).filter(Boolean).length;

      if (BOOLEAN_TOKENS.has(lower)) {
        boolHits++;
      }

      const num = parseCleanNumber(trimmed);
      if (num !== null) {
        parsedNums.push(num);
        parsedVector[r] = num;
      } else {
        const dt = parseLikelyDateMs(trimmed);
        if (dt !== null) {
          parsedDates.push(dt);
        }
      }
    }

    const nonNullCount = rowCount - missingCount;
    const missingPct = rowCount > 0 ? Number(((missingCount / rowCount) * 100).toFixed(2)) : 0;
    const uniqueCount = freqMap.size;
    const cardinality = classifyCardinality(uniqueCount, nonNullCount);

    let casingInconsistencyCount = 0;
    for (const variants of lowerToOriginals.values()) {
      if (variants.size > 1) casingInconsistencyCount += variants.size - 1;
    }

    const sortedTop: ValueCount[] = Array.from(freqMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([value, count]) => ({
        value,
        count,
        pct: nonNullCount > 0 ? Number(((count / nonNullCount) * 100).toFixed(1)) : 0,
      }));

    const numRatio = nonNullCount > 0 ? parsedNums.length / nonNullCount : 0;
    const dateRatio = nonNullCount > 0 ? parsedDates.length / nonNullCount : 0;
    const boolRatio = nonNullCount > 0 ? boolHits / nonNullCount : 0;
    const avgChars = nonNullCount > 0 ? totalCharCount / nonNullCount : 0;
    const avgWords = nonNullCount > 0 ? totalWordCount / nonNullCount : 0;
    const uniqueRatio = nonNullCount > 0 ? uniqueCount / nonNullCount : 0;

    let inferredType: InferredColumnType = 'categorical';
    let mixedTypeDetected = false;

    if (nonNullCount === 0 || uniqueCount <= 1) {
      inferredType = 'constant';
    } else if (boolRatio >= 0.9) {
      inferredType = 'boolean';
    } else if (dateRatio >= 0.85) {
      inferredType = 'datetime';
    } else if (numRatio >= 0.85) {
      if (numRatio < 1.0) mixedTypeDetected = true;
      const allIntegers = parsedNums.every((v) => Number.isInteger(v));
      if (allIntegers && isLikelyIdColumnName(colName) && uniqueRatio >= 0.9) {
        inferredType = 'id_like';
      } else {
        inferredType = allIntegers ? 'integer' : 'numeric';
      }
    } else {
      if (numRatio >= 0.2 && numRatio < 0.85) {
        mixedTypeDetected = true;
      }
      if (
        (isLikelyIdColumnName(colName) && uniqueRatio >= 0.85) ||
        (nonNullCount >= 12 && uniqueRatio >= 0.98 && avgWords <= 1.2)
      ) {
        inferredType = 'id_like';
      } else if (avgChars > 35 || (avgWords >= 4 && uniqueRatio >= 0.5)) {
        inferredType = 'free_text';
      } else {
        inferredType = 'categorical';
      }
    }

    let numericStats: NumericStats | undefined;
    if (inferredType === 'numeric' || inferredType === 'integer') {
      numericStats = computeNumericStats(parsedNums);
      numericVectors.set(colName, parsedVector);
    }

    let categoricalStats: CategoricalStats | undefined;
    if (inferredType === 'categorical' || inferredType === 'boolean') {
      const topCount = sortedTop[0]?.count ?? 0;
      const bottomCount =
        uniqueCount <= 10
          ? Math.min(...Array.from(freqMap.values()))
          : sortedTop[sortedTop.length - 1]?.count ?? topCount;
      const imbalanceRatio =
        bottomCount > 0 ? Number((topCount / bottomCount).toFixed(2)) : topCount;
      const isImbalanced =
        uniqueCount >= 2 &&
        ((sortedTop[0]?.pct ?? 0) >= 80 || (uniqueCount <= 15 && imbalanceRatio >= 4));
      categoricalStats = {
        topCategories: sortedTop,
        imbalanceRatio,
        isImbalanced,
      };
    }

    let datetimeStats: DatetimeStats | undefined;
    if (inferredType === 'datetime' && parsedDates.length > 0) {
      const sortedDates = [...parsedDates].sort((a, b) => a - b);
      const minMs = sortedDates[0];
      const maxMs = sortedDates[sortedDates.length - 1];
      datetimeStats = {
        minIso: new Date(minMs).toISOString().slice(0, 10),
        maxIso: new Date(maxMs).toISOString().slice(0, 10),
        spanDays: Number(((maxMs - minMs) / (1000 * 60 * 60 * 24)).toFixed(1)),
        frequencyGuess: guessDatetimeFrequency(sortedDates),
      };
    }

    const sampleValues = Array.from(freqMap.keys()).slice(0, 5);

    columns.push({
      name: colName,
      inferredType,
      nonNullCount,
      missingCount,
      missingPct,
      uniqueCount,
      cardinality,
      topValues: sortedTop,
      mixedTypeDetected,
      casingInconsistencyCount,
      whitespaceIssueCount,
      numericStats,
      categoricalStats,
      datetimeStats,
      sampleValues,
    });
  }

  // Correlation matrix for up to 15 numeric columns
  const numericColumns = Array.from(numericVectors.keys()).slice(0, 15);
  const matrix: number[][] = numericColumns.map(() =>
    new Array<number>(numericColumns.length).fill(0)
  );
  const strongCorrelations: CorrelationPair[] = [];

  for (let i = 0; i < numericColumns.length; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < numericColumns.length; j++) {
      const r = pearsonCorrelation(
        numericVectors.get(numericColumns[i])!,
        numericVectors.get(numericColumns[j])!
      );
      matrix[i][j] = r;
      matrix[j][i] = r;
      if (Math.abs(r) > 0.7) {
        strongCorrelations.push({
          colA: numericColumns[i],
          colB: numericColumns[j],
          r,
        });
      }
    }
  }
  strongCorrelations.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  // Quality Issues & Preprocessing Requirements
  const qualityIssues: QualityIssue[] = [];
  const preprocessingRequirements: PreprocessingRequirement[] = [];

  const highMissingCols = columns.filter((c) => c.missingPct >= 20);
  const modMissingCols = columns.filter((c) => c.missingPct > 0 && c.missingPct < 20);
  if (highMissingCols.length > 0) {
    qualityIssues.push({
      id: 'issue_high_missing',
      severity: 'high',
      category: 'High Missingness',
      columns: highMissingCols.map((c) => c.name),
      title: `${highMissingCols.length} column(s) have ≥20% missing values`,
      detail: highMissingCols.map((c) => `${c.name} (${c.missingPct}%)`).join(', '),
    });
    preprocessingRequirements.push({
      category: 'Imputation / Column Drop',
      columns: highMissingCols.map((c) => c.name),
      action:
        'Evaluate dropping columns with >50% missingness or adding missing-indicator flags alongside median/mode or iterative imputation.',
      reason: 'High missingness distorts covariance estimates and drops rows in listwise deletion.',
    });
  }
  if (modMissingCols.length > 0) {
    qualityIssues.push({
      id: 'issue_mod_missing',
      severity: 'medium',
      category: 'Missing Values',
      columns: modMissingCols.map((c) => c.name),
      title: `${modMissingCols.length} column(s) have missing values (<20%)`,
      detail: modMissingCols.map((c) => `${c.name} (${c.missingPct}%)`).join(', '),
    });
    preprocessingRequirements.push({
      category: 'Imputation',
      columns: modMissingCols.map((c) => c.name),
      action:
        'Impute numeric columns using median (for skewed features) or mean, and categorical columns with mode or an explicit "Missing" token.',
      reason: 'Many linear, SVM, and neural estimators fail on NaN inputs.',
    });
  }

  const constantCols = columns.filter((c) => c.inferredType === 'constant');
  if (constantCols.length > 0) {
    qualityIssues.push({
      id: 'issue_constant',
      severity: 'medium',
      category: 'Constant / Zero-Variance Columns',
      columns: constantCols.map((c) => c.name),
      title: `${constantCols.length} zero-variance or all-empty column(s)`,
      detail: constantCols.map((c) => c.name).join(', '),
    });
    preprocessingRequirements.push({
      category: 'Feature Removal',
      columns: constantCols.map((c) => c.name),
      action: 'Drop constant columns prior to model training and scaling.',
      reason: 'Zero-variance columns provide no predictive signal and break standard scaling (div by 0).',
    });
  }

  const idCols = columns.filter((c) => c.inferredType === 'id_like');
  if (idCols.length > 0) {
    qualityIssues.push({
      id: 'issue_id_like',
      severity: 'medium',
      category: 'ID-Like Identifiers',
      columns: idCols.map((c) => c.name),
      title: `${idCols.length} high-uniqueness identifier column(s)`,
      detail: idCols.map((c) => `${c.name} (${c.uniqueCount} unique)`).join(', '),
    });
    preprocessingRequirements.push({
      category: 'Exclude Identifiers',
      columns: idCols.map((c) => c.name),
      action: 'Exclude identifier columns from modeling features (keep only as join/trace keys).',
      reason: 'Unique IDs cause severe memorization and overfitting without generalizing.',
    });
  }

  const highCardCatCols = columns.filter(
    (c) => c.inferredType === 'categorical' && (c.cardinality === 'high' || c.uniqueCount > 25)
  );
  if (highCardCatCols.length > 0) {
    qualityIssues.push({
      id: 'issue_high_card',
      severity: 'medium',
      category: 'High-Cardinality Categoricals',
      columns: highCardCatCols.map((c) => c.name),
      title: `${highCardCatCols.length} categorical column(s) with high cardinality`,
      detail: highCardCatCols.map((c) => `${c.name} (${c.uniqueCount} levels)`).join(', '),
    });
    preprocessingRequirements.push({
      category: 'Categorical Encoding',
      columns: highCardCatCols.map((c) => c.name),
      action:
        'Use out-of-fold target encoding, frequency encoding, feature hashing, or native categorical splitting (CatBoost/LightGBM) instead of naive one-hot encoding.',
      reason: 'One-hot encoding high-cardinality columns explodes dimensionality and sparsity.',
    });
  }

  const standardCatCols = columns.filter(
    (c) =>
      (c.inferredType === 'categorical' || c.inferredType === 'boolean') &&
      c.uniqueCount >= 2 &&
      c.uniqueCount <= 25
  );
  if (standardCatCols.length > 0) {
    preprocessingRequirements.push({
      category: 'Categorical Encoding',
      columns: standardCatCols.map((c) => c.name),
      action: 'Apply one-hot encoding (for linear/distance models) or ordinal/native encoding (for trees).',
      reason: 'Converts discrete labels into numerical inputs.',
    });
  }

  const skewedCols = columns.filter(
    (c) => c.numericStats && Math.abs(c.numericStats.skewness) > 1.0
  );
  if (skewedCols.length > 0) {
    qualityIssues.push({
      id: 'issue_skew',
      severity: 'low',
      category: 'Skewed Distributions',
      columns: skewedCols.map((c) => c.name),
      title: `${skewedCols.length} numeric column(s) show strong skewness (|skew| > 1.0)`,
      detail: skewedCols
        .map((c) => `${c.name} (skew=${c.numericStats!.skewness})`)
        .join(', '),
    });
    preprocessingRequirements.push({
      category: 'Transformations & Scaling',
      columns: skewedCols.map((c) => c.name),
      action:
        'Apply log1p / Yeo-Johnson power transform and RobustScaler for linear, k-NN, clustering, or neural models.',
      reason: 'Heavy right/left skew compresses normal variance and distorts distance metrics.',
    });
  }

  const outlierCols = columns.filter(
    (c) => c.numericStats && c.numericStats.outlierCount > 0
  );
  if (outlierCols.length > 0) {
    qualityIssues.push({
      id: 'issue_outliers',
      severity: 'medium',
      category: 'Statistical Outliers (IQR)',
      columns: outlierCols.map((c) => c.name),
      title: `${outlierCols.length} numeric column(s) contain IQR outliers`,
      detail: outlierCols
        .map((c) => `${c.name} (${c.numericStats!.outlierCount} outliers)`)
        .join(', '),
    });
    preprocessingRequirements.push({
      category: 'Outlier Handling',
      columns: outlierCols.map((c) => c.name),
      action: 'Inspect extreme values for sensor/entry errors; consider Winsorization (clipping at 1st/99th pct) or RobustScaler.',
      reason: 'Outliers disproportionately inflate squared errors and standard deviations.',
    });
  }

  if (duplicateRowCount > 0) {
    qualityIssues.push({
      id: 'issue_duplicates',
      severity: duplicateRowCount / Math.max(1, rowCount) > 0.05 ? 'high' : 'medium',
      category: 'Duplicate Rows',
      columns: [],
      title: `${duplicateRowCount} exact duplicate row(s) detected`,
      detail: `${((duplicateRowCount / Math.max(1, rowCount)) * 100).toFixed(1)}% of rows are exact duplicates.`,
    });
    preprocessingRequirements.push({
      category: 'Deduplication',
      columns: headers.slice(0, 3),
      action: 'Deduplicate identical records before train/validation split.',
      reason: 'Duplicate records leak between training and test folds, inflating validation metrics.',
    });
  }

  const nearUnityCorr = strongCorrelations.filter((p) => Math.abs(p.r) >= 0.95);
  if (nearUnityCorr.length > 0) {
    qualityIssues.push({
      id: 'issue_leakage_corr',
      severity: 'high',
      category: 'Collinearity / Possible Target Leakage',
      columns: Array.from(new Set(nearUnityCorr.flatMap((p) => [p.colA, p.colB]))),
      title: `${nearUnityCorr.length} pair(s) have |r| ≥ 0.95`,
      detail: nearUnityCorr.map((p) => `${p.colA} ↔ ${p.colB} (r=${p.r})`).join('; '),
    });
  }

  const imbalancedCols = columns.filter((c) => c.categoricalStats?.isImbalanced);
  if (imbalancedCols.length > 0) {
    qualityIssues.push({
      id: 'issue_imbalance',
      severity: 'medium',
      category: 'Class Imbalance',
      columns: imbalancedCols.map((c) => c.name),
      title: `${imbalancedCols.length} categorical/boolean column(s) show strong class imbalance`,
      detail: imbalancedCols
        .map(
          (c) =>
            `${c.name} (top "${c.categoricalStats!.topCategories[0]?.value}" = ${c.categoricalStats!.topCategories[0]?.pct}%)`
        )
        .join(', '),
    });
  }

  const mixedCols = columns.filter((c) => c.mixedTypeDetected);
  if (mixedCols.length > 0) {
    qualityIssues.push({
      id: 'issue_mixed',
      severity: 'high',
      category: 'Mixed Data Types',
      columns: mixedCols.map((c) => c.name),
      title: `${mixedCols.length} column(s) contain mixed numeric and non-numeric strings`,
      detail: mixedCols.map((c) => c.name).join(', '),
    });
    preprocessingRequirements.push({
      category: 'Type Coercion & Cleaning',
      columns: mixedCols.map((c) => c.name),
      action: 'Strip stray units/text markers, coerce values consistently, and audit unparseable rows.',
      reason: 'Mixed-type columns default to strings if uncleaned, losing quantitative signal.',
    });
  }

  const messyStringCols = columns.filter(
    (c) => c.casingInconsistencyCount > 0 || c.whitespaceIssueCount > 0
  );
  if (messyStringCols.length > 0) {
    qualityIssues.push({
      id: 'issue_casing_whitespace',
      severity: 'low',
      category: 'Inconsistent Casing / Whitespace',
      columns: messyStringCols.map((c) => c.name),
      title: `${messyStringCols.length} column(s) have inconsistent casing or trailing whitespace`,
      detail: messyStringCols
        .map(
          (c) =>
            `${c.name} (${c.casingInconsistencyCount} case variants, ${c.whitespaceIssueCount} untrimmed)`
        )
        .join(', '),
    });
    preprocessingRequirements.push({
      category: 'Text Normalization',
      columns: messyStringCols.map((c) => c.name),
      action: 'Trim whitespace and standardize letter casing before encoding or grouping.',
      reason: 'Prevents duplicate categories such as "Food" and "food ".',
    });
  }

  const datetimeCols = columns.filter((c) => c.inferredType === 'datetime');
  if (datetimeCols.length > 0) {
    preprocessingRequirements.push({
      category: 'Date Feature Extraction',
      columns: datetimeCols.map((c) => c.name),
      action: 'Extract year, month, day-of-week, cyclical sin/cos features, or elapsed days.',
      reason: 'Standard ML algorithms require numerical representations of temporal dynamics.',
    });
  }

  const textCols = columns.filter((c) => c.inferredType === 'free_text');
  if (textCols.length > 0) {
    preprocessingRequirements.push({
      category: 'Text Vectorization',
      columns: textCols.map((c) => c.name),
      action: 'Apply TF-IDF n-grams, text length/sentiment features, or dense sentence embeddings.',
      reason: 'Free-text fields cannot be meaningfully one-hot encoded.',
    });
  }

  const numericRanges = columns
    .filter((c) => c.numericStats && c.numericStats.max - c.numericStats.min > 0)
    .map((c) => ({
      name: c.name,
      range: c.numericStats!.max - c.numericStats!.min,
    }));
  if (numericRanges.length >= 2) {
    const minRange = Math.min(...numericRanges.map((r) => r.range));
    const maxRange = Math.max(...numericRanges.map((r) => r.range));
    if (minRange > 0 && maxRange / minRange >= 50) {
      preprocessingRequirements.push({
        category: 'Feature Scaling & Normalization',
        columns: numericRanges.map((r) => r.name),
        action:
          'Standardize (StandardScaler / z-score) or Min-Max normalize numeric features before distance-based, linear, SVM, or neural models.',
        reason: `Feature ranges differ by ${Math.round(maxRange / minRange)}x, which causes larger-scale columns to dominate gradient updates and Euclidean distances.`,
      });
    }
  }

  if (rowCount < 50) {
    qualityIssues.push({
      id: 'issue_tiny_sample',
      severity: 'high',
      category: 'Tiny Sample Size',
      columns: [],
      title: `Small dataset (${rowCount} rows)`,
      detail:
        'With fewer than 50 rows, complex ensembles/neural models overfit rapidly. Prefer regularized linear models, Leave-One-Out CV, or descriptive/nonparametric statistics.',
    });
  }

  const sampleRows = buildRepresentativeSample(headers, rows, columns, 50);

  return {
    fileName,
    sheetName,
    fileSizeBytes,
    memoryEstimateBytes,
    rowCount,
    columnCount,
    duplicateRowCount,
    headers,
    columns,
    numericColumns,
    correlationMatrix: {
      columns: numericColumns,
      matrix,
    },
    strongCorrelations,
    qualityIssues,
    preprocessingRequirements,
    sampleRows,
  };
}

const SENSITIVE_PII_COL_RE =
  /(email|e-mail|phone|mobile|ssn|aadhaar|pan_no|passport|password|secret|token|card_no|cvv|account_no|bank_acct|address)/i;

/**
 * Strips heavy chart arrays (histograms) and masks PII / ID-like cell values
 * before sending the computed profile and sample rows to Gemini.
 */
export function buildCompactProfileForGemini(profile: DatasetProfile) {
  const piiCols = new Set(
    profile.columns
      .filter((c) => SENSITIVE_PII_COL_RE.test(c.name))
      .map((c) => c.name)
  );
  const idCols = new Set(
    profile.columns
      .filter((c) => c.inferredType === 'id_like')
      .map((c) => c.name)
  );

  const sampleCap = profile.columnCount > 30 ? 25 : 50;
  const maskedSampleRows = profile.sampleRows.slice(0, sampleCap).map((row) => {
    const out: Record<string, string | number | boolean | null> = {};
    for (const [key, val] of Object.entries(row)) {
      if (val === null) {
        out[key] = null;
      } else if (piiCols.has(key)) {
        out[key] = '[REDACTED_PII]';
      } else if (idCols.has(key)) {
        out[key] = '[REDACTED_ID]';
      } else {
        out[key] = val;
      }
    }
    return out;
  });

  return {
    fileName: profile.fileName,
    sheetName: profile.sheetName,
    fileSizeBytes: profile.fileSizeBytes,
    rowCount: profile.rowCount,
    columnCount: profile.columnCount,
    duplicateRowCount: profile.duplicateRowCount,
    columns: profile.columns.slice(0, 80).map((c) => ({
      name: c.name,
      inferredType: c.inferredType,
      nonNullCount: c.nonNullCount,
      missingCount: c.missingCount,
      missingPct: c.missingPct,
      uniqueCount: c.uniqueCount,
      cardinality: c.cardinality,
      mixedTypeDetected: c.mixedTypeDetected,
      casingInconsistencyCount: c.casingInconsistencyCount,
      whitespaceIssueCount: c.whitespaceIssueCount,
      topValues: piiCols.has(c.name)
        ? c.topValues.map((t, i) => ({
            value: `[REDACTED_${i + 1}]`,
            count: t.count,
            pct: t.pct,
          }))
        : c.topValues,
      numericStats: c.numericStats
        ? {
            min: c.numericStats.min,
            max: c.numericStats.max,
            mean: c.numericStats.mean,
            median: c.numericStats.median,
            std: c.numericStats.std,
            skewness: c.numericStats.skewness,
            q1: c.numericStats.q1,
            q3: c.numericStats.q3,
            iqr: c.numericStats.iqr,
            outlierCount: c.numericStats.outlierCount,
          }
        : undefined,
      categoricalStats: c.categoricalStats
        ? {
            imbalanceRatio: c.categoricalStats.imbalanceRatio,
            isImbalanced: c.categoricalStats.isImbalanced,
          }
        : undefined,
      datetimeStats: c.datetimeStats,
    })),
    strongCorrelations: profile.strongCorrelations,
    qualityIssues: profile.qualityIssues.map((q) => ({
      severity: q.severity,
      category: q.category,
      columns: q.columns,
      title: q.title,
      detail: q.detail,
    })),
    preprocessingRequirements: profile.preprocessingRequirements,
    sampleRows: maskedSampleRows,
  };
}
