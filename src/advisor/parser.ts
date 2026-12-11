import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { ParsedTableResult } from './types';

const MAX_FILE_BYTES = 35 * 1024 * 1024; // 35 MB client-side guard
const BANNED_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeHeaders(rawHeaders: unknown[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map((cell, index) => {
    let base = String(cell ?? '')
      .replace(/^\uFEFF/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!base) {
      base = `Column_${index + 1}`;
    }
    if (BANNED_PROTO_KEYS.has(base)) {
      base = `col_${base}`;
    }
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

function normalizeGrid(rawGrid: unknown[][]): { headers: string[]; rows: string[][] } {
  const nonEmptyGrid = rawGrid
    .map((row) => (Array.isArray(row) ? row : [row]))
    .filter((row) => row.some((cell) => String(cell ?? '').trim().length > 0));

  if (nonEmptyGrid.length === 0) {
    throw new Error('The uploaded file contains no non-empty rows.');
  }

  const maxWidth = nonEmptyGrid.reduce((max, row) => Math.max(max, row.length), 0);
  if (maxWidth === 0) {
    throw new Error('No columns could be detected in the uploaded file.');
  }

  const rawHeaderRow = Array.from({ length: maxWidth }, (_, idx) => nonEmptyGrid[0][idx] ?? '');
  const headers = sanitizeHeaders(rawHeaderRow);

  const dataRows: string[][] = [];
  for (let r = 1; r < nonEmptyGrid.length; r++) {
    const rawRow = nonEmptyGrid[r];
    const normalizedRow = Array.from({ length: maxWidth }, (_, c) =>
      rawRow[c] === null || rawRow[c] === undefined ? '' : String(rawRow[c])
    );
    if (normalizedRow.some((cell) => cell.trim().length > 0)) {
      dataRows.push(normalizedRow);
    }
  }

  if (dataRows.length === 0) {
    throw new Error(
      'The file only contains a header row with zero data records. Add at least 1 data row.'
    );
  }

  return { headers, rows: dataRows };
}

export interface WorkbookHandle {
  fileName: string;
  fileSizeBytes: number;
  kind: 'csv' | 'excel';
  sheetNames: string[];
  workbook?: XLSX.WorkBook;
  csvText?: string;
}

export async function loadDatasetFile(file: File): Promise<WorkbookHandle> {
  if (!file || file.size === 0) {
    throw new Error('The selected file is empty (0 bytes). Please choose a valid dataset.');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File exceeds the 35 MB browser profiling limit. Please upload a smaller slice.');
  }

  const lower = file.name.toLowerCase();
  const isCsv = lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt');
  const isExcel = lower.endsWith('.xlsx') || lower.endsWith('.xls');

  if (!isCsv && !isExcel) {
    throw new Error(
      `Unsupported file format "${file.name}". Please upload a .csv, .xlsx, or .xls file.`
    );
  }

  if (isCsv) {
    const rawText = await file.text();
    const cleanedText = rawText.replace(/^\uFEFF/, '');
    if (!cleanedText.trim()) {
      throw new Error('The CSV file is empty after stripping whitespace.');
    }
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      kind: 'csv',
      sheetNames: [],
      csvText: cleanedText,
    };
  }

  const buffer = await file.arrayBuffer();
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'array',
      cellDates: false,
      dense: false,
    });
  } catch {
    throw new Error(
      `Could not read "${file.name}". Please ensure it is a valid, unencrypted .xlsx or .xls workbook.`
    );
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('No worksheets were found in this Excel workbook.');
  }

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    kind: 'excel',
    sheetNames: workbook.SheetNames,
    workbook,
  };
}

export function parseLoadedHandle(
  handle: WorkbookHandle,
  selectedSheetName?: string
): ParsedTableResult {
  if (handle.kind === 'csv') {
    const text = handle.csvText ?? '';
    const parsed = Papa.parse<string[]>(text, {
      header: false,
      skipEmptyLines: 'greedy',
      delimitersToGuess: [',', ';', '\t', '|'],
    });

    if (parsed.errors.length > 0 && (!parsed.data || parsed.data.length === 0)) {
      throw new Error(`CSV parse error: ${parsed.errors[0].message}`);
    }

    const { headers, rows } = normalizeGrid(parsed.data as unknown[][]);
    return {
      fileName: handle.fileName,
      fileSizeBytes: handle.fileSizeBytes,
      availableSheets: [],
      headers,
      rows,
    };
  }

  if (!handle.workbook) {
    throw new Error('Workbook handle is not initialized.');
  }

  const sheetName =
    selectedSheetName && handle.sheetNames.includes(selectedSheetName)
      ? selectedSheetName
      : handle.sheetNames[0];

  const sheet = handle.workbook.Sheets[sheetName];
  if (!sheet) {
    throw new Error(`Worksheet "${sheetName}" could not be read.`);
  }

  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false,
  });

  const { headers, rows } = normalizeGrid(grid);
  return {
    fileName: handle.fileName,
    fileSizeBytes: handle.fileSizeBytes,
    sheetName,
    availableSheets: handle.sheetNames,
    headers,
    rows,
  };
}
