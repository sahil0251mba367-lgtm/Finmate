export type InferredColumnType =
  | 'numeric'
  | 'integer'
  | 'categorical'
  | 'boolean'
  | 'datetime'
  | 'free_text'
  | 'id_like'
  | 'constant';

export type CardinalityLevel = 'constant' | 'low' | 'medium' | 'high' | 'unique';

export interface ValueCount {
  value: string;
  count: number;
  pct: number;
}

export interface HistogramBin {
  bin: string;
  count: number;
}

export interface NumericStats {
  min: number;
  max: number;
  mean: number;
  median: number;
  std: number;
  skewness: number;
  q1: number;
  q3: number;
  iqr: number;
  outlierCount: number;
  histogram: HistogramBin[];
}

export interface CategoricalStats {
  topCategories: ValueCount[];
  imbalanceRatio: number;
  isImbalanced: boolean;
}

export interface DatetimeStats {
  minIso: string;
  maxIso: string;
  spanDays: number;
  frequencyGuess: string;
}

export interface ColumnProfile {
  name: string;
  inferredType: InferredColumnType;
  nonNullCount: number;
  missingCount: number;
  missingPct: number;
  uniqueCount: number;
  cardinality: CardinalityLevel;
  topValues: ValueCount[];
  mixedTypeDetected: boolean;
  casingInconsistencyCount: number;
  whitespaceIssueCount: number;
  numericStats?: NumericStats;
  categoricalStats?: CategoricalStats;
  datetimeStats?: DatetimeStats;
  sampleValues: string[];
}

export interface CorrelationPair {
  colA: string;
  colB: string;
  r: number;
}

export interface QualityIssue {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: string;
  columns: string[];
  title: string;
  detail: string;
}

export interface PreprocessingRequirement {
  category: string;
  columns: string[];
  action: string;
  reason: string;
}

export interface DatasetProfile {
  fileName: string;
  sheetName?: string;
  fileSizeBytes: number;
  memoryEstimateBytes: number;
  rowCount: number;
  columnCount: number;
  duplicateRowCount: number;
  headers: string[];
  columns: ColumnProfile[];
  numericColumns: string[];
  correlationMatrix: {
    columns: string[];
    matrix: number[][];
  };
  strongCorrelations: CorrelationPair[];
  qualityIssues: QualityIssue[];
  preprocessingRequirements: PreprocessingRequirement[];
  sampleRows: Record<string, string | number | boolean | null>[];
}

export interface ParsedTableResult {
  fileName: string;
  fileSizeBytes: number;
  sheetName?: string;
  availableSheets: string[];
  headers: string[];
  rows: string[][];
}

export interface AnalyticalObjective {
  id: string;
  objective: string;
  type: string;
  suggested_target_variable: string;
  relevant_input_features: string[];
  features_to_exclude: string[];
  exclusion_rationale: string;
  business_question_answered: string;
  reason_for_selecting_objective: string;
}

export interface RankedAlgorithm {
  rank: number;
  algorithm_name: string;
  why_it_fits_this_dataset: string;
  why_ranked_lower: string;
  required_preprocessing: string[];
  key_hyperparameters: string[];
  evaluation_metrics: string[];
  pros: string[];
  cons: string[];
}

export interface ObjectiveRecommendation {
  objective_id: string;
  objective_title: string;
  best_algorithm: {
    algorithm_name: string;
    justification_vs_runners_up: string;
  };
  ranked_algorithms: RankedAlgorithm[];
}

export interface StatisticalTechnique {
  technique_name: string;
  category: string;
  target_columns: string[];
  why_it_applies: string;
  expected_insight: string;
}

export interface PreprocessingStep {
  step_number: number;
  step_title: string;
  target_columns: string[];
  action_details: string;
  reason: string;
}

export interface BusinessApplication {
  title: string;
  application_area: string;
  benefiting_departments: string[];
  description: string;
  decision_making_improvement: string;
  target_users: string;
  expected_business_value: string;
}

export interface GeminiAdvisorAnalysis {
  dataset_summary: {
    domain_guess: string;
    description: string;
    overall_readiness: string;
    readiness_rationale: string;
  };
  analytical_objectives: AnalyticalObjective[];
  objective_recommendations: ObjectiveRecommendation[];
  statistical_and_analytical_techniques: StatisticalTechnique[];
  data_preprocessing_plan: PreprocessingStep[];
  business_applications: BusinessApplication[];
  expected_outcomes: string[];
  limitations: {
    data_quality_risks: string[];
    sample_size_concerns: string[];
    bias_and_fairness_risks: string[];
    overfitting_and_leakage_risks: string[];
  };
  confidence_notes: string[];
}

export interface AdvisorApiResponse {
  model: string;
  generatedAt: string;
  analysis: GeminiAdvisorAnalysis;
}
