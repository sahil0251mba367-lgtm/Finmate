import * as XLSX from 'xlsx';
import { WorkbookHandle } from './parser';

export interface BuiltinDatasetMeta {
  id: 'retail_churn_xlsx' | 'hostel_energy_xlsx' | 'tiny_survey_csv';
  label: string;
  subtitle: string;
  fileName: string;
  formatLabel: string;
}

export const BUILTIN_SAMPLE_DATASETS: BuiltinDatasetMeta[] = [
  {
    id: 'retail_churn_xlsx',
    label: 'Retail & Churn (2-Sheet Excel)',
    subtitle: '120 customer churn rows + 150 SKU order rows across 2 sheets',
    fileName: 'retail_customer_analytics.xlsx',
    formatLabel: '.xlsx (2 sheets)',
  },
  {
    id: 'hostel_energy_xlsx',
    label: 'Campus Energy & Weather (Excel)',
    subtitle: '90 daily time-series & regression rows with strong correlations',
    fileName: 'hostel_energy_usage.xlsx',
    formatLabel: '.xlsx (1 sheet)',
  },
  {
    id: 'tiny_survey_csv',
    label: 'Tiny Pilot Survey (CSV)',
    subtitle: '18 messy rows with missing values, outliers, and free text',
    fileName: 'tiny_pilot_survey.csv',
    formatLabel: '.csv (tiny)',
  },
];

function buildRetailChurnSheets(): {
  customerChurn: unknown[][];
  orderTransactions: unknown[][];
} {
  const churnRows: unknown[][] = [
    [
      'customer_id',
      'signup_date',
      'plan_tier',
      'tenure_months',
      'monthly_spend_inr',
      'support_tickets',
      'autopay_enabled',
      'feedback_note',
      'churned',
    ],
  ];

  const tiers = ['Basic', 'Pro', 'pro ', 'Campus Plus', 'Basic'];
  const notes = [
    'Smooth UPI billing every month',
    'App notifications delayed during peak hours',
    'Great student discount value',
    'Too many renewal reminders and slow chat support',
    'Switched hostel and kept subscription active',
    '',
  ];

  for (let i = 1; i <= 120; i++) {
    const day = ((i * 2) % 28) + 1;
    const month = ((i % 10) + 1).toString().padStart(2, '0');
    const signupDate = `2025-${month}-${String(day).padStart(2, '0')}`;
    const tier = tiers[i % tiers.length];
    const tenure = (i * 3) % 24 + 1;
    const baseSpend = tier.trim().toLowerCase() === 'campus plus' ? 799 : tier.trim().toLowerCase() === 'pro' ? 499 : 199;
    const spend =
      i === 42 || i === 97
        ? '12,499.00' // intentional IQR outlier + thousands separator
        : i % 15 === 0
          ? '' // intentional missingness
          : (baseSpend + (i % 7) * 35).toFixed(2);
    const tickets = i % 11 === 0 ? 7 : i % 4;
    const autopay = i % 3 === 0 ? 'No' : 'Yes';
    const note = notes[i % notes.length];
    const isChurn =
      (tickets >= 4 && autopay === 'No') || (tenure <= 3 && i % 5 === 0) ? 'Yes' : 'No';

    churnRows.push([
      `CUST-${1000 + i}`,
      signupDate,
      tier,
      tenure,
      spend,
      tickets,
      autopay,
      note,
      isChurn,
    ]);
  }

  const orderRows: unknown[][] = [
    [
      'order_id',
      'order_date',
      'region',
      'category',
      'units_sold',
      'unit_price_inr',
      'discount_pct',
      'net_revenue_inr',
      'returned',
    ],
  ];
  const regions = ['Bengaluru', 'Pune', 'Delhi NCR', 'Chennai', 'Hyderabad'];
  const categories = ['Electronics', 'Stationery', 'Hostel Essentials', 'Textbooks'];

  for (let i = 1; i <= 150; i++) {
    const month = ((i % 6) + 4).toString().padStart(2, '0');
    const day = ((i * 3) % 27) + 1;
    const orderDate = `2026-${month}-${String(day).padStart(2, '0')}`;
    const units = (i % 5) + 1;
    const unitPrice = 150 + (i % 12) * 120;
    const discount = (i % 4) * 5;
    const netRevenue = Number((units * unitPrice * (1 - discount / 100)).toFixed(2));
    const returned = i % 14 === 0 ? 'true' : 'false';

    orderRows.push([
      `ORD-${5000 + i}`,
      orderDate,
      regions[i % regions.length],
      categories[i % categories.length],
      units,
      unitPrice,
      discount,
      netRevenue,
      returned,
    ]);
  }

  return { customerChurn: churnRows, orderTransactions: orderRows };
}

function buildEnergyRegressionSheet(): unknown[][] {
  const rows: unknown[][] = [
    [
      'reading_date',
      'building_block',
      'occupancy_pct',
      'ambient_temp_c',
      'kwh_consumed',
      'peak_load_kw',
      'weekend_flag',
      'grid_tariff_zone',
    ],
  ];
  const blocks = ['Block A', 'Block B', 'Block C'];
  const baseDate = Date.UTC(2026, 6, 1);

  for (let i = 0; i < 90; i++) {
    const dt = new Date(baseDate + i * 24 * 60 * 60 * 1000);
    const iso = dt.toISOString().slice(0, 10);
    const dayOfWeek = dt.getUTCDay();
    const weekend = dayOfWeek === 0 || dayOfWeek === 6 ? 'true' : 'false';
    const block = blocks[i % blocks.length];
    const occupancy = weekend === 'true' ? 62 + (i % 12) : 84 + (i % 14);
    const tempC = Number((26 + 6 * Math.sin(i / 8) + (i % 4) * 0.5).toFixed(1));
    const kwh = Number((180 + occupancy * 3.8 + (tempC - 22) * 18.5 + (i % 5) * 4).toFixed(1));
    const peakKw = Number((kwh * 0.082 + (i % 3) * 1.4).toFixed(2));

    rows.push([
      iso,
      block,
      i === 31 ? '' : occupancy,
      tempC,
      kwh,
      peakKw,
      weekend,
      'Standard', // intentional constant column to test detection
    ]);
  }
  return rows;
}

function buildTinySurveyCsv(): string {
  return [
    'respondent_id,age,monthly_allowance_inr,meals_out_per_week,preferred_upi_app,satisfaction_score,comment',
    'R01,19,"12,000",4,GPay,4,"Easy to split bills with hostel friends"',
    'R02,20,"10,500",6,PhonePe,3,"Often run low on budget by the 24th"',
    'R03,18,"8,500",2,Paytm,5,"Track daily chai and canteen expenses"',
    'R04,21,"15,000",7,GPay,2,"Too many impulse late-night food orders"',
    'R05,19,"9,000",3,gpay ,4,"Works fine"',
    'R06,20,N/A,5,PhonePe,3,"Need clearer daily spend cap"',
    'R07,22,"48,000",9,GPay,5,"Paid internship stipend included this month"',
    'R08,19,"11,000",4,PhonePe,4,"Consistent monthly rent and mess dues"',
    'R09,20,"10,000",5,Paytm,3,"Canteen receipts hard to categorize"',
    'R10,18,"8,000",1,GPay,5,"Mostly academic books and metro travel"',
    'R11,21,"13,500",6,PhonePe,4,"Shared cab rides add up fast"',
    'R12,19,"11,500",4,GPay,4,"Reliable alerts"',
    'R13,20,,5,Paytm,2,"Missed tracking cash spends"',
    'R14,22,"14,000",5,GPay,4,"Helpful monthly overview"',
    'R15,19,"9,500",3,PhonePe,4,"Saved for new headphones"',
    'R16,20,"12,500",4,GPay,5,"Fast daily check-in"',
    'R17,21,"11,000",6,PhonePe,3,"Weekend travel spikes"',
    'R18,19,"10,200",4,GPay,4,"Simple and practical"',
  ].join('\n');
}

function buildXlsxBytesForDataset(id: 'retail_churn_xlsx' | 'hostel_energy_xlsx'): Uint8Array {
  const wb = XLSX.utils.book_new();
  if (id === 'retail_churn_xlsx') {
    const { customerChurn, orderTransactions } = buildRetailChurnSheets();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(customerChurn), 'Customer_Churn');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(orderTransactions),
      'Order_Transactions'
    );
  } else {
    const energy = buildEnergyRegressionSheet();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(energy), 'Building_Energy');
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

export function createBuiltinWorkbookHandle(
  id: BuiltinDatasetMeta['id']
): WorkbookHandle {
  const meta = BUILTIN_SAMPLE_DATASETS.find((d) => d.id === id)!;
  if (id === 'tiny_survey_csv') {
    const csvText = buildTinySurveyCsv();
    return {
      fileName: meta.fileName,
      fileSizeBytes: csvText.length,
      kind: 'csv',
      sheetNames: [],
      csvText,
    };
  }

  const xlsxBytes = buildXlsxBytesForDataset(id);
  const workbook = XLSX.read(xlsxBytes, { type: 'array', cellDates: false });
  return {
    fileName: meta.fileName,
    fileSizeBytes: xlsxBytes.byteLength,
    kind: 'excel',
    sheetNames: workbook.SheetNames,
    workbook,
  };
}

export function downloadBuiltinSampleFile(id: BuiltinDatasetMeta['id']): void {
  const meta = BUILTIN_SAMPLE_DATASETS.find((d) => d.id === id)!;
  let blob: Blob;
  if (id === 'tiny_survey_csv') {
    blob = new Blob([buildTinySurveyCsv()], { type: 'text/csv;charset=utf-8' });
  } else {
    const bytes = buildXlsxBytesForDataset(id);
    const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
    copy.set(bytes);
    blob = new Blob([copy], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = meta.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
