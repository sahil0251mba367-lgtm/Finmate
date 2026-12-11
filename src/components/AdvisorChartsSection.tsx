import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DatasetProfile } from '../advisor/types';

interface AdvisorChartsSectionProps {
  profile: DatasetProfile;
}

function correlationBgStyle(r: number): string {
  const abs = Math.abs(r);
  if (abs >= 0.85) {
    return r >= 0
      ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950'
      : 'bg-rose-700 text-white dark:bg-rose-500 dark:text-slate-950';
  }
  if (abs >= 0.5) {
    return r >= 0
      ? 'bg-emerald-200/80 text-emerald-950 dark:bg-emerald-900/60 dark:text-emerald-100'
      : 'bg-rose-200/80 text-rose-950 dark:bg-rose-900/60 dark:text-rose-100';
  }
  if (abs >= 0.2) {
    return r >= 0
      ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
      : 'bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200';
  }
  return 'bg-slate-50 text-slate-600 dark:bg-slate-900 dark:text-slate-400';
}

export const AdvisorChartsSection: React.FC<AdvisorChartsSectionProps> = ({ profile }) => {
  const numericCols = useMemo(
    () => profile.columns.filter((c) => c.numericStats && c.numericStats.histogram.length > 0),
    [profile.columns]
  );
  const categoricalCols = useMemo(
    () =>
      profile.columns.filter(
        (c) => c.categoricalStats && c.categoricalStats.topCategories.length > 0
      ),
    [profile.columns]
  );

  const [selectedNumCol, setSelectedNumCol] = useState<string>(numericCols[0]?.name ?? '');
  const [selectedCatCol, setSelectedCatCol] = useState<string>(categoricalCols[0]?.name ?? '');

  const activeNumCol =
    numericCols.find((c) => c.name === selectedNumCol) ?? numericCols[0] ?? null;
  const activeCatCol =
    categoricalCols.find((c) => c.name === selectedCatCol) ?? categoricalCols[0] ?? null;

  const missingChartData = useMemo(() => {
    const withMissing = profile.columns
      .filter((c) => c.missingCount > 0)
      .sort((a, b) => b.missingPct - a.missingPct)
      .slice(0, 12);
    const source = withMissing.length > 0 ? withMissing : profile.columns.slice(0, 8);
    return source.map((c) => ({
      name: c.name.length > 16 ? `${c.name.slice(0, 14)}…` : c.name,
      fullName: c.name,
      missingPct: c.missingPct,
      missingCount: c.missingCount,
    }));
  }, [profile.columns]);

  return (
    <div className="space-y-8">
      {/* Row 1: Missingness + Numeric Histogram + Categorical Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Missing Values Bar Chart */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Missing Values (%)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {profile.columns.some((c) => c.missingCount > 0)
                ? 'Columns ranked by missing percentage'
                : 'No missing values detected across columns'}
            </p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={missingChartData}
                margin={{ top: 8, right: 8, left: -16, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  angle={-25}
                  textAnchor="end"
                  height={48}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  unit="%"
                />
                <Tooltip
                  formatter={(value) => [`${Number(value ?? 0)}%`, 'Missing']}
                  contentStyle={{
                    fontSize: '12px',
                    borderRadius: '8px',
                    borderColor: '#cbd5e1',
                  }}
                />
                <Bar dataKey="missingPct" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Numeric Distribution Histogram */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Numeric Distribution
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Frequency histogram
              </p>
            </div>
            {numericCols.length > 0 && (
              <select
                aria-label="Select numeric column for histogram"
                value={activeNumCol?.name ?? ''}
                onChange={(e) => setSelectedNumCol(e.target.value)}
                className="max-w-[150px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
              >
                {numericCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeNumCol?.numericStats ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activeNumCol.numericStats.histogram}
                  margin={{ top: 8, right: 8, left: -16, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis
                    dataKey="bin"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    angle={-25}
                    textAnchor="end"
                    height={48}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(value) => [Number(value ?? 0), 'Rows']}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      borderColor: '#cbd5e1',
                    }}
                  />
                  <Bar dataKey="count" fill="#047857" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No numeric columns found in this dataset.
            </div>
          )}
        </div>

        {/* Categorical Top Categories */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Top Categories
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Top 5 values by row count
              </p>
            </div>
            {categoricalCols.length > 0 && (
              <select
                aria-label="Select categorical column for frequency chart"
                value={activeCatCol?.name ?? ''}
                onChange={(e) => setSelectedCatCol(e.target.value)}
                className="max-w-[150px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
              >
                {categoricalCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeCatCol?.categoricalStats ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activeCatCol.categoricalStats.topCategories.map((t) => ({
                    label: t.value.length > 14 ? `${t.value.slice(0, 12)}…` : t.value,
                    count: t.count,
                  }))}
                  margin={{ top: 8, right: 8, left: -16, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    angle={-25}
                    textAnchor="end"
                    height={48}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(value) => [Number(value ?? 0), 'Count']}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      borderColor: '#cbd5e1',
                    }}
                  />
                  <Bar dataKey="count" fill="#0f766e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No categorical or boolean columns found.
            </div>
          )}
        </div>
      </div>

      {/* Correlation Heatmap + Strong Pairs */}
      {profile.correlationMatrix.columns.length >= 2 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Numeric Correlation Matrix (Pearson r)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Computed across up to 15 numeric columns · Pairs with |r| &gt; 0.7 flagged below
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr>
                  <th className="p-2 text-left font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    Column
                  </th>
                  {profile.correlationMatrix.columns.map((col) => (
                    <th
                      key={col}
                      title={col}
                      className="p-2 text-center font-medium text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 max-w-[96px] truncate"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {profile.correlationMatrix.columns.map((rowCol, i) => (
                  <tr key={rowCol}>
                    <td
                      title={rowCol}
                      className="p-2 font-medium text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 max-w-[140px] truncate"
                    >
                      {rowCol}
                    </td>
                    {profile.correlationMatrix.matrix[i].map((val, j) => (
                      <td
                        key={`${rowCol}_${profile.correlationMatrix.columns[j]}`}
                        className={`p-2 text-center font-mono border border-white dark:border-slate-950 ${correlationBgStyle(
                          val
                        )}`}
                      >
                        {val.toFixed(2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {profile.strongCorrelations.length > 0 ? (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Strongly Correlated Pairs (|r| &gt; 0.7)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {profile.strongCorrelations.map((pair) => (
                  <div
                    key={`${pair.colA}_${pair.colB}`}
                    className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-800 dark:text-slate-200 truncate mr-2">
                      {pair.colA} ↔ {pair.colB}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                      r = {pair.r.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No numeric column pairs exceeded |r| &gt; 0.7.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
