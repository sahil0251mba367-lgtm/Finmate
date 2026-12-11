import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import {
  loadDatasetFile,
  parseLoadedHandle,
  WorkbookHandle,
} from '../advisor/parser';
import {
  buildCompactProfileForGemini,
  profileDataset,
} from '../advisor/profiler';
import {
  buildAdvisorMarkdownReport,
  triggerMarkdownDownload,
} from '../advisor/reportExport';
import {
  BUILTIN_SAMPLE_DATASETS,
  BuiltinDatasetMeta,
  createBuiltinWorkbookHandle,
  downloadBuiltinSampleFile,
} from '../advisor/sampleDatasets';
import {
  AdvisorApiResponse,
  ColumnProfile,
  DatasetProfile,
} from '../advisor/types';
import { AdvisorChartsSection } from './AdvisorChartsSection';

type AdvisorTab =
  | 'overview'
  | 'profile'
  | 'quality'
  | 'objectives'
  | 'rankings'
  | 'techniques'
  | 'impact';

const ADVISOR_TABS: { id: AdvisorTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'profile', label: 'Data Profile' },
  { id: 'quality', label: 'Data Quality & Preprocessing' },
  { id: 'objectives', label: 'Objectives & Targets' },
  { id: 'rankings', label: 'Algorithm Rankings' },
  { id: 'techniques', label: 'Statistical Techniques' },
  { id: 'impact', label: 'Business Impact & Limitations' },
];

type ProgressStage = 'idle' | 'parsing' | 'profiling' | 'asking_gemini' | 'done';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function severityTextClass(severity: 'high' | 'medium' | 'low'): string {
  if (severity === 'high') return 'text-rose-700 dark:text-rose-400';
  if (severity === 'medium') return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-600 dark:text-slate-400';
}

interface DataAnalyticsAdvisorViewProps {
  user: User;
}

export const DataAnalyticsAdvisorView: React.FC<DataAnalyticsAdvisorViewProps> = ({ user }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [workbookHandle, setWorkbookHandle] = useState<WorkbookHandle | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [profile, setProfile] = useState<DatasetProfile | null>(null);
  const [advisorResponse, setAdvisorResponse] = useState<AdvisorApiResponse | null>(null);

  const [businessGoal, setBusinessGoal] = useState('');
  const [stage, setStage] = useState<ProgressStage>('idle');
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdvisorTab>('overview');
  const [colSearch, setColSearch] = useState('');
  const [selectedColumnName, setSelectedColumnName] = useState<string>('');
  const [selectedObjectiveIdx, setSelectedObjectiveIdx] = useState(0);

  const runGeminiAnalysis = async (targetProfile: DatasetProfile, goalText: string) => {
    setStage('asking_gemini');
    setError(null);
    try {
      const compactProfile = buildCompactProfileForGemini(targetProfile);
      const idToken = await user.getIdToken();

      const response = await fetch('/api/analytics-advisor', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          profile: compactProfile,
          businessGoal: goalText,
        }),
      });

      const rawBody = await response.text();
      let payload: Partial<AdvisorApiResponse> & { error?: string } = {};
      try {
        payload = rawBody
          ? (JSON.parse(rawBody) as Partial<AdvisorApiResponse> & { error?: string })
          : {};
      } catch {
        payload = {};
      }

      if (!response.ok || !payload.analysis) {
        if (response.status === 404 && !payload.error) {
          const contentType = response.headers.get('content-type') || 'unknown';
          const snippet = rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
          throw new Error(
            `The /api/analytics-advisor backend endpoint returned HTTP 404 on ${window.location.origin} (content-type: ${contentType}${snippet ? `, response: "${snippet}"` : ''}). This host is serving static files without the Express server (server.ts). Open the Development App URL in AI Studio, or run "npm run dev" / "npm start" locally.`
          );
        }
        throw new Error(
          payload.error || `Analysis request failed (HTTP ${response.status}).`
        );
      }

      setAdvisorResponse(payload as AdvisorApiResponse);
      setSelectedObjectiveIdx(0);
      setStage('done');
    } catch (err) {
      setStage('done');
      setError(err instanceof Error ? err.message : 'Failed to generate AI analysis.');
    }
  };

  const processHandleAndSheet = async (
    handle: WorkbookHandle,
    sheetName?: string,
    autoRunAi = true
  ) => {
    setStage('profiling');
    setError(null);
    setAdvisorResponse(null);
    try {
      const parsed = parseLoadedHandle(handle, sheetName);
      const computed = profileDataset(parsed);
      setProfile(computed);
      setSelectedColumnName(computed.columns[0]?.name ?? '');
      setActiveTab('overview');
      if (autoRunAi) {
        await runGeminiAnalysis(computed, businessGoal);
      } else {
        setStage('done');
      }
    } catch (err) {
      setStage('idle');
      setError(err instanceof Error ? err.message : 'Could not parse dataset.');
    }
  };

  const handleFileSelected = async (file: File) => {
    setStage('parsing');
    setError(null);
    setProfile(null);
    setAdvisorResponse(null);

    try {
      const handle = await loadDatasetFile(file);
      setWorkbookHandle(handle);
      const defaultSheet = handle.sheetNames[0] ?? '';
      setSelectedSheet(defaultSheet);
      await processHandleAndSheet(handle, defaultSheet || undefined, true);
    } catch (err) {
      setStage('idle');
      setError(err instanceof Error ? err.message : 'Failed to load file.');
    }
  };

  const handleSheetChange = async (sheetName: string) => {
    setSelectedSheet(sheetName);
    if (!workbookHandle) return;
    await processHandleAndSheet(workbookHandle, sheetName, true);
  };

  const handleLoadBuiltinSample = async (sampleId: BuiltinDatasetMeta['id']) => {
    setStage('parsing');
    setError(null);
    setProfile(null);
    setAdvisorResponse(null);
    try {
      const handle = createBuiltinWorkbookHandle(sampleId);
      setWorkbookHandle(handle);
      const defaultSheet = handle.sheetNames[0] ?? '';
      setSelectedSheet(defaultSheet);
      await processHandleAndSheet(handle, defaultSheet || undefined, true);
    } catch (err) {
      setStage('idle');
      setError(err instanceof Error ? err.message : 'Failed to load sample dataset.');
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileSelected(file);
    }
  };

  const handleDownloadReport = () => {
    if (!profile) return;
    const md = buildAdvisorMarkdownReport(profile, advisorResponse, businessGoal);
    const safeStem = profile.fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    triggerMarkdownDownload(`${safeStem}_analytics_report.md`, md);
  };

  const filteredColumns = useMemo(() => {
    if (!profile) return [];
    const q = colSearch.trim().toLowerCase();
    if (!q) return profile.columns;
    return profile.columns.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || c.inferredType.toLowerCase().includes(q)
    );
  }, [profile, colSearch]);

  const inspectedColumn: ColumnProfile | null = useMemo(() => {
    if (!profile) return null;
    return (
      profile.columns.find((c) => c.name === selectedColumnName) ??
      profile.columns[0] ??
      null
    );
  }, [profile, selectedColumnName]);

  const isBusy = stage === 'parsing' || stage === 'profiling' || stage === 'asking_gemini';

  const analysis = advisorResponse?.analysis ?? null;
  const activeRecommendation =
    analysis?.objective_recommendations?.[selectedObjectiveIdx] ??
    analysis?.objective_recommendations?.[0] ??
    null;

  return (
    <div className="space-y-8">
      {/* Header & Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2 max-w-3xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 [text-wrap:balance]">
            AI-Powered Data Analytics Advisor
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Upload any CSV or Excel dataset to compute full column statistics, correlations, and
            data-quality diagnostics locally, then receive dynamic ML algorithm rankings from
            Gemini.
          </p>
        </div>

        {profile && (
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void runGeminiAnalysis(profile, businessGoal)}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 text-sm font-medium whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Regenerate analysis</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadReport}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Download report</span>
            </button>
          </div>
        )}
      </div>

      {/* Upload Dropzone + Optional Business Goal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`lg:col-span-7 rounded-xl border-2 border-dashed p-6 transition-colors flex flex-col sm:flex-row items-center justify-between gap-4 ${
            isDragging
              ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {profile
                  ? `${profile.fileName} · ${formatBytes(profile.fileSizeBytes)}`
                  : 'Drop a CSV or Excel file here'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports .csv, .tsv, .xlsx, and .xls · Delimiters & headers normalized automatically
              </p>
              {workbookHandle && workbookHandle.sheetNames.length > 1 && (
                <div className="pt-2 flex items-center gap-2">
                  <label
                    htmlFor="excel-sheet-picker"
                    className="text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Sheet:
                  </label>
                  <select
                    id="excel-sheet-picker"
                    value={selectedSheet}
                    disabled={isBusy}
                    onChange={(e) => void handleSheetChange(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200"
                  >
                    {workbookHandle.sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileSelected(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>{profile ? 'Replace File' : 'Choose File'}</span>
          </button>
        </div>

        {/* Optional Business Goal */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between space-y-2">
          <label
            htmlFor="advisor-business-goal"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Business Goal (optional)
          </label>
          <textarea
            id="advisor-business-goal"
            rows={2}
            value={businessGoal}
            onChange={(e) => setBusinessGoal(e.target.value)}
            placeholder="e.g., Predict customer churn 30 days ahead, forecast weekly demand, or discover buyer segments..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 resize-none"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Leave blank to let Gemini infer objectives directly from schema and statistical patterns.
          </p>
        </div>
      </div>

      {/* Progress Banner */}
      {isBusy && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <RefreshCw className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400" />
            <div className="text-sm font-medium text-emerald-950 dark:text-emerald-100">
              {stage === 'parsing' && 'Parsing file structure and normalizing headers...'}
              {stage === 'profiling' &&
                'Profiling all rows, distributions, outliers, and correlations...'}
              {stage === 'asking_gemini' &&
                'Asking Gemini to rank tailored ML algorithms & techniques...'}
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-emerald-800 dark:text-emerald-300">
            <span className={stage === 'parsing' ? 'font-bold underline' : ''}>1. Parsing</span>
            <span aria-hidden="true">·</span>
            <span className={stage === 'profiling' ? 'font-bold underline' : ''}>
              2. Profiling
            </span>
            <span aria-hidden="true">·</span>
            <span className={stage === 'asking_gemini' ? 'font-bold underline' : ''}>
              3. Asking Gemini
            </span>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-4 flex items-start gap-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">Analysis Error</p>
            <p className="text-xs leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {/* Built-in Test Datasets Bar (when no Excel/CSV file is available locally) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            No Excel or CSV file handy? Load a built-in test dataset
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Includes a 2-sheet Excel workbook to test sheet switching, correlations, outliers, and Gemini rankings
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {BUILTIN_SAMPLE_DATASETS.map((sample) => (
            <div key={sample.id} className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleLoadBuiltinSample(sample.id)}
                title={sample.subtitle}
                className="px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 hover:border-emerald-400 dark:hover:bg-emerald-950/40 text-xs font-medium text-slate-800 dark:text-slate-200 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {sample.label}
              </button>
              <button
                type="button"
                onClick={() => downloadBuiltinSampleFile(sample.id)}
                title={`Download ${sample.fileName}`}
                aria-label={`Download ${sample.fileName}`}
                className="p-2 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Empty State */}
      {!profile && !isBusy && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center mx-auto">
            <BarChart3 className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Ready for any unseen CSV or Excel dataset
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            Upload your own spreadsheet above or click one of the built-in Excel/CSV test datasets
            to inspect full local profiling, charts, and Gemini ML recommendations.
          </p>
        </div>
      )}

      {/* Results Workspace */}
      {profile && (
        <div className="space-y-6">
          {/* Sub-Tab Bar */}
          <div
            role="tablist"
            aria-label="Analytics advisor sections"
            className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-px"
          >
            {ADVISOR_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2.5 min-h-[40px] text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300'
                      : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Computed KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Rows</p>
                  <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                    {profile.rowCount.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Columns</p>
                  <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                    {profile.columnCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Memory Estimate</p>
                  <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                    {formatBytes(profile.memoryEstimateBytes)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Duplicate Rows</p>
                  <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                    {profile.duplicateRowCount.toLocaleString()}
                  </p>
                </div>
              </div>

              {/* Gemini Executive Summary */}
              {analysis ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {analysis.dataset_summary.domain_guess} · {advisorResponse?.model}
                      </p>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                        Dataset Assessment & Readiness
                      </h2>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Readiness: {analysis.dataset_summary.overall_readiness}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {analysis.dataset_summary.description}
                  </p>
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Readiness Rationale:{' '}
                    </span>
                    {analysis.dataset_summary.readiness_rationale}
                  </div>
                </div>
              ) : (
                isBusy && (
                  <div className="h-36 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
                )
              )}

              {/* Representative Sample Preview */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Representative Sample Preview
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Showing first {Math.min(8, profile.sampleRows.length)} of{' '}
                    {profile.sampleRows.length} sampled rows (profiled on all{' '}
                    {profile.rowCount.toLocaleString()} rows)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        {profile.headers.slice(0, 12).map((h) => (
                          <th key={h} className="py-2 px-3 font-medium whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {profile.sampleRows.slice(0, 8).map((row, idx) => (
                        <tr
                          key={idx}
                          className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          {profile.headers.slice(0, 12).map((h) => (
                            <td
                              key={h}
                              className="py-2 px-3 text-slate-800 dark:text-slate-200 max-w-[180px] truncate tabular-nums"
                            >
                              {row[h] === null || row[h] === undefined ? '—' : String(row[h])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DATA PROFILE */}
          {activeTab === 'profile' && (
            <div className="space-y-8">
              {/* Per-Column Profiling Table */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Column Profiles ({profile.columns.length})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Click any row to inspect detailed numeric, categorical, or datetime stats
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={colSearch}
                      onChange={(e) => setColSearch(e.target.value)}
                      placeholder="Filter columns or types..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3 font-medium">Column</th>
                        <th className="py-2.5 px-3 font-medium">Inferred Type</th>
                        <th className="py-2.5 px-3 font-medium text-right">Missing</th>
                        <th className="py-2.5 px-3 font-medium text-right">Unique</th>
                        <th className="py-2.5 px-3 font-medium">Cardinality</th>
                        <th className="py-2.5 px-3 font-medium">Top Values / Key Stats</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredColumns.map((col) => {
                        const selected = inspectedColumn?.name === col.name;
                        return (
                          <tr
                            key={col.name}
                            onClick={() => setSelectedColumnName(col.name)}
                            className={`border-b border-slate-100 dark:border-slate-800/70 cursor-pointer transition-colors ${
                              selected
                                ? 'bg-emerald-50/60 dark:bg-emerald-950/30'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {col.name}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {col.inferredType}
                              {col.mixedTypeDetected ? ' · mixed' : ''}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {col.missingCount} ({col.missingPct}%)
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                              {col.uniqueCount.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 capitalize">
                              {col.cardinality}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-md truncate">
                              {col.numericStats
                                ? `min ${col.numericStats.min} · med ${col.numericStats.median} · max ${col.numericStats.max} · outliers ${col.numericStats.outlierCount}`
                                : col.datetimeStats
                                  ? `${col.datetimeStats.minIso} to ${col.datetimeStats.maxIso} · ${col.datetimeStats.frequencyGuess}`
                                  : col.topValues
                                      .slice(0, 3)
                                      .map((v) => `${v.value} (${v.count})`)
                                      .join(' · ')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Selected Column Inspector */}
                {inspectedColumn && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Column Detail: {inspectedColumn.name}
                      </h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Type: {inspectedColumn.inferredType} · Cardinality:{' '}
                        {inspectedColumn.cardinality} · Non-null:{' '}
                        {inspectedColumn.nonNullCount.toLocaleString()}
                      </span>
                    </div>

                    {inspectedColumn.numericStats && (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Min / Max:</span>{' '}
                          <span className="font-mono font-medium">
                            {inspectedColumn.numericStats.min} /{' '}
                            {inspectedColumn.numericStats.max}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Mean / Med:</span>{' '}
                          <span className="font-mono font-medium">
                            {inspectedColumn.numericStats.mean} /{' '}
                            {inspectedColumn.numericStats.median}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Std / Skew:</span>{' '}
                          <span className="font-mono font-medium">
                            {inspectedColumn.numericStats.std} /{' '}
                            {inspectedColumn.numericStats.skewness}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Q1 / Q3:</span>{' '}
                          <span className="font-mono font-medium">
                            {inspectedColumn.numericStats.q1} / {inspectedColumn.numericStats.q3}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">IQR Outliers:</span>{' '}
                          <span className="font-mono font-medium">
                            {inspectedColumn.numericStats.outlierCount}
                          </span>
                        </div>
                      </div>
                    )}

                    {inspectedColumn.categoricalStats && (
                      <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                        <p>
                          Imbalance Ratio: {inspectedColumn.categoricalStats.imbalanceRatio}:1{' '}
                          {inspectedColumn.categoricalStats.isImbalanced
                            ? '(Imbalanced)'
                            : '(Balanced)'}
                        </p>
                        <p>
                          Top 5:{' '}
                          {inspectedColumn.categoricalStats.topCategories
                            .map((t) => `${t.value} (${t.count}, ${t.pct}%)`)
                            .join(' · ')}
                        </p>
                      </div>
                    )}

                    {inspectedColumn.datetimeStats && (
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        Range: {inspectedColumn.datetimeStats.minIso} to{' '}
                        {inspectedColumn.datetimeStats.maxIso} ({inspectedColumn.datetimeStats.spanDays}{' '}
                        days) · Estimated frequency:{' '}
                        {inspectedColumn.datetimeStats.frequencyGuess}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <AdvisorChartsSection profile={profile} />
            </div>
          )}

          {/* TAB 3: DATA QUALITY & PREPROCESSING */}
          {activeTab === 'quality' && (
            <div className="space-y-8">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Computed Quality Issues */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Detected Data Quality Issues ({profile.qualityIssues.length})
                  </h2>
                  {profile.qualityIssues.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No major structural data quality issues detected.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {profile.qualityIssues.map((issue) => (
                        <div key={issue.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {issue.title}
                            </span>
                            <span
                              className={`font-semibold uppercase text-[11px] shrink-0 ${severityTextClass(
                                issue.severity
                              )}`}
                            >
                              {issue.severity}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {issue.category}
                            {issue.columns.length > 0
                              ? ` · Columns: ${issue.columns.join(', ')}`
                              : ''}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            {issue.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Derived Preprocessing Requirements */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Automated Preprocessing Requirements (
                    {profile.preprocessingRequirements.length})
                  </h2>
                  {profile.preprocessingRequirements.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Minimal preprocessing required.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {profile.preprocessingRequirements.map((req, idx) => (
                        <div key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {req.category}{' '}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              · {req.columns.join(', ')}
                            </span>
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            {req.action}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Why: {req.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Gemini Ordered Preprocessing Plan */}
              {analysis && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Gemini Ordered Preprocessing Pipeline
                  </h2>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {analysis.data_preprocessing_plan.map((step) => (
                      <div key={step.step_number} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {String(step.step_number).padStart(2, '0')}. {step.step_title}
                          </p>
                          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            {step.target_columns.join(', ') || 'Dataset-wide'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          {step.action_details}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Reason: {step.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: OBJECTIVES & TARGETS */}
          {activeTab === 'objectives' && (
            <div className="space-y-6">
              {!analysis ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
                  {isBusy
                    ? 'Generating analytical objectives with Gemini...'
                    : 'Click Regenerate analysis to compute tailored objectives.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {analysis.analytical_objectives.map((obj, idx) => (
                    <div
                      key={obj.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
                    >
                      <div className="space-y-1">
                        <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                          Objective {idx + 1} · {obj.type}
                        </p>
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          {obj.objective}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {obj.business_question_answered}
                        </p>
                        {obj.reason_for_selecting_objective && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            Why selected: {obj.reason_for_selecting_objective}
                          </p>
                        )}
                      </div>

                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            Suggested Target:{' '}
                          </span>
                          <span className="font-mono text-slate-700 dark:text-slate-300">
                            {obj.suggested_target_variable}
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            Relevant Input Features:{' '}
                          </span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {obj.relevant_input_features.join(', ') || 'All cleaned features'}
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-rose-700 dark:text-rose-400">
                            Exclude Features:{' '}
                          </span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {obj.features_to_exclude.join(', ') || 'None'}
                          </span>
                          {obj.exclusion_rationale && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {obj.exclusion_rationale}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: ALGORITHM RANKINGS */}
          {activeTab === 'rankings' && (
            <div className="space-y-6">
              {!analysis || analysis.objective_recommendations.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
                  {isBusy
                    ? 'Ranking algorithms for your dataset...'
                    : 'No algorithm recommendations loaded yet.'}
                </div>
              ) : (
                <>
                  {/* Objective Selector */}
                  {analysis.objective_recommendations.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
                      {analysis.objective_recommendations.map((rec, idx) => (
                        <button
                          key={rec.objective_id}
                          type="button"
                          onClick={() => setSelectedObjectiveIdx(idx)}
                          className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                            selectedObjectiveIdx === idx
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                        >
                          {rec.objective_title}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeRecommendation && (
                    <div className="space-y-6">
                      {/* Highlighted Best Algorithm Banner */}
                      <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-6 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                          <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Top Recommended Algorithm for {activeRecommendation.objective_title}</span>
                        </div>
                        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
                          {activeRecommendation.best_algorithm.algorithm_name}
                        </h2>
                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {activeRecommendation.best_algorithm.justification_vs_runners_up}
                        </p>
                      </div>

                      {/* Ranked Algorithm Cards */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {activeRecommendation.ranked_algorithms.map((alg) => {
                          const isTop =
                            alg.rank === 1 ||
                            alg.algorithm_name ===
                              activeRecommendation.best_algorithm.algorithm_name;
                          return (
                            <div
                              key={`${alg.rank}_${alg.algorithm_name}`}
                              className={`rounded-xl border p-6 space-y-4 bg-white dark:bg-slate-900 ${
                                isTop
                                  ? 'border-emerald-500 dark:border-emerald-600'
                                  : 'border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                                  #{alg.rank}. {alg.algorithm_name}
                                </h3>
                                {isTop && (
                                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                    Best Fit
                                  </span>
                                )}
                              </div>

                              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                {alg.why_it_fits_this_dataset}
                              </p>

                              {alg.rank > 1 && alg.why_ranked_lower && (
                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    Why ranked lower:{' '}
                                  </span>
                                  {alg.why_ranked_lower}
                                </p>
                              )}

                              <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                                <div>
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    Required Preprocessing:{' '}
                                  </span>
                                  <span className="text-slate-600 dark:text-slate-400">
                                    {alg.required_preprocessing.join(' · ') || 'Standard cleaning'}
                                  </span>
                                </div>
                                <div>
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    Key Hyperparameters:{' '}
                                  </span>
                                  <span className="font-mono text-slate-600 dark:text-slate-400">
                                    {alg.key_hyperparameters.join(', ') || 'Defaults'}
                                  </span>
                                </div>
                                <div>
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    Evaluation Metrics:{' '}
                                  </span>
                                  <span className="text-slate-600 dark:text-slate-400">
                                    {alg.evaluation_metrics.join(', ')}
                                  </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                                  <div>
                                    <p className="font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                                      Pros
                                    </p>
                                    <ul className="list-disc list-inside space-y-0.5 text-slate-600 dark:text-slate-400">
                                      {alg.pros.map((p, i) => (
                                        <li key={i}>{p}</li>
                                      ))}
                                    </ul>
                                  </div>
                                  <div>
                                    <p className="font-semibold text-rose-700 dark:text-rose-400 mb-1">
                                      Cons
                                    </p>
                                    <ul className="list-disc list-inside space-y-0.5 text-slate-600 dark:text-slate-400">
                                      {alg.cons.map((c, i) => (
                                        <li key={i}>{c}</li>
                                      ))}
                                    </ul>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 6: STATISTICAL TECHNIQUES */}
          {activeTab === 'techniques' && (
            <div className="space-y-4">
              {!analysis ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
                  {isBusy
                    ? 'Identifying relevant statistical tests and techniques...'
                    : 'No statistical techniques generated yet.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {analysis.statistical_and_analytical_techniques.map((tech, idx) => (
                    <div
                      key={`${tech.technique_name}_${idx}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
                    >
                      <div className="space-y-1">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tech.category}
                          {tech.target_columns.length > 0
                            ? ` · Columns: ${tech.target_columns.join(', ')}`
                            : ''}
                        </p>
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          {tech.technique_name}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {tech.why_it_applies}
                      </p>
                      <p className="text-xs text-emerald-800 dark:text-emerald-300 pt-2 border-t border-slate-100 dark:border-slate-800">
                        Expected insight: {tech.expected_insight}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 7: BUSINESS IMPACT & LIMITATIONS */}
          {activeTab === 'impact' && (
            <div className="space-y-6">
              {!analysis ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
                  {isBusy
                    ? 'Summarizing business applications and data limitations...'
                    : 'No impact analysis generated yet.'}
                </div>
              ) : (
                <>
                  {/* Business Applications */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Concrete Business Applications
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {analysis.business_applications.map((item, idx) => (
                        <div
                          key={idx}
                          className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5"
                        >
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {item.application_area}
                            {item.benefiting_departments?.length > 0
                              ? ` · Departments: ${item.benefiting_departments.join(', ')}`
                              : ''}
                            {` · Users: ${item.target_users}`}
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            {item.description}
                          </p>
                          {item.decision_making_improvement && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                              Decision impact: {item.decision_making_improvement}
                            </p>
                          )}
                          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            Value: {item.expected_business_value}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Expected Outcomes + Limitations */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          Expected Outcomes
                        </h3>
                      </div>
                      <ul className="list-disc list-inside space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {analysis.expected_outcomes.map((o, i) => (
                          <li key={i}>{o}</li>
                        ))}
                      </ul>

                      {analysis.confidence_notes.length > 0 && (
                        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            Confidence Notes & Assumptions
                          </h4>
                          <ul className="list-disc list-inside space-y-1 text-xs text-slate-500 dark:text-slate-400">
                            {analysis.confidence_notes.map((n, i) => (
                              <li key={i}>{n}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          Limitations & Risks
                        </h3>
                      </div>

                      <div className="space-y-3 text-xs">
                        <div>
                          <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                            Data Quality Risks
                          </p>
                          <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-400">
                            {analysis.limitations.data_quality_risks.map((x, i) => (
                              <li key={i}>{x}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                            Sample Size Concerns
                          </p>
                          <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-400">
                            {analysis.limitations.sample_size_concerns.map((x, i) => (
                              <li key={i}>{x}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                            Bias & Fairness Risks
                          </p>
                          <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-400">
                            {analysis.limitations.bias_and_fairness_risks.map((x, i) => (
                              <li key={i}>{x}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                            Overfitting & Leakage Risks
                          </p>
                          <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-400">
                            {analysis.limitations.overfitting_and_leakage_risks.map((x, i) => (
                              <li key={i}>{x}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
