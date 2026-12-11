import { AdvisorApiResponse, DatasetProfile } from './types';

export function buildAdvisorMarkdownReport(
  profile: DatasetProfile,
  advisorResponse: AdvisorApiResponse | null,
  businessGoal: string
): string {
  const lines: string[] = [];
  lines.push(`# AI-Powered Data Analytics Advisor Report`);
  lines.push(`**Dataset:** \`${profile.fileName}\`${profile.sheetName ? ` (Sheet: ${profile.sheetName})` : ''}`);
  lines.push(`**Rows:** ${profile.rowCount.toLocaleString()} | **Columns:** ${profile.columnCount} | **Duplicate Rows:** ${profile.duplicateRowCount}`);
  if (businessGoal.trim()) {
    lines.push(`**Stated Business Goal:** ${businessGoal.trim()}`);
  }
  if (advisorResponse) {
    lines.push(`**Model:** ${advisorResponse.model} | **Generated:** ${advisorResponse.generatedAt}`);
  }
  lines.push('');

  if (advisorResponse) {
    const a = advisorResponse.analysis;
    lines.push(`## 1. Executive Summary`);
    lines.push(`- **Domain:** ${a.dataset_summary.domain_guess}`);
    lines.push(`- **Readiness:** ${a.dataset_summary.overall_readiness}`);
    lines.push(`- **Description:** ${a.dataset_summary.description}`);
    lines.push(`- **Readiness Rationale:** ${a.dataset_summary.readiness_rationale}`);
    lines.push('');

    lines.push(`## 2. Analytical Objectives & Feature Selection`);
    a.analytical_objectives.forEach((obj, i) => {
      lines.push(`### Objective ${i + 1}: ${obj.objective} (${obj.type})`);
      lines.push(`- **Suggested Target:** ${obj.suggested_target_variable}`);
      lines.push(`- **Business Question Answered:** ${obj.business_question_answered}`);
      if (obj.reason_for_selecting_objective) {
        lines.push(`- **Why Selected:** ${obj.reason_for_selecting_objective}`);
      }
      lines.push(`- **Relevant Features:** ${obj.relevant_input_features.join(', ') || 'None specified'}`);
      lines.push(`- **Exclude Features:** ${obj.features_to_exclude.join(', ') || 'None'}`);
      if (obj.exclusion_rationale) {
        lines.push(`- **Exclusion Rationale:** ${obj.exclusion_rationale}`);
      }
      lines.push('');
    });

    lines.push(`## 3. Algorithm Rankings`);
    a.objective_recommendations.forEach((rec) => {
      lines.push(`### ${rec.objective_title}`);
      lines.push(`**Recommended Best Algorithm:** ${rec.best_algorithm.algorithm_name}`);
      lines.push(`> ${rec.best_algorithm.justification_vs_runners_up}`);
      lines.push('');
      rec.ranked_algorithms.forEach((alg) => {
        lines.push(`#### #${alg.rank}. ${alg.algorithm_name}`);
        lines.push(`- **Why It Fits:** ${alg.why_it_fits_this_dataset}`);
        if (alg.rank > 1 && alg.why_ranked_lower) {
          lines.push(`- **Why Ranked Lower Than #1:** ${alg.why_ranked_lower}`);
        }
        lines.push(`- **Preprocessing:** ${alg.required_preprocessing.join('; ')}`);
        lines.push(`- **Key Hyperparameters:** ${alg.key_hyperparameters.join(', ')}`);
        lines.push(`- **Evaluation Metrics:** ${alg.evaluation_metrics.join(', ')}`);
        lines.push(`- **Pros:** ${alg.pros.join('; ')}`);
        lines.push(`- **Cons:** ${alg.cons.join('; ')}`);
        lines.push('');
      });
    });

    lines.push(`## 4. Statistical & Analytical Techniques`);
    a.statistical_and_analytical_techniques.forEach((t) => {
      lines.push(`- **${t.technique_name}** (${t.category}) — Columns: ${t.target_columns.join(', ') || 'Dataset-wide'}`);
      lines.push(`  - *Why:* ${t.why_it_applies}`);
      lines.push(`  - *Expected Insight:* ${t.expected_insight}`);
    });
    lines.push('');

    lines.push(`## 5. Ordered Preprocessing Plan`);
    a.data_preprocessing_plan.forEach((step) => {
      lines.push(`${step.step_number}. **${step.step_title}** [${step.target_columns.join(', ') || 'All'}]`);
      lines.push(`   - Action: ${step.action_details}`);
      lines.push(`   - Reason: ${step.reason}`);
    });
    lines.push('');

    lines.push(`## 6. Business Applications`);
    a.business_applications.forEach((b) => {
      lines.push(`- **${b.title}** (${b.application_area || b.target_users})`);
      if (b.benefiting_departments?.length) {
        lines.push(`  - *Departments:* ${b.benefiting_departments.join(', ')}`);
      }
      lines.push(`  - *Description:* ${b.description}`);
      if (b.decision_making_improvement) {
        lines.push(`  - *Decision Improvement:* ${b.decision_making_improvement}`);
      }
      lines.push(`  - *Expected Value:* ${b.expected_business_value}`);
    });
    lines.push('');

    lines.push(`## 7. Expected Outcomes, Limitations & Assumptions`);
    lines.push(`### Expected Outcomes`);
    a.expected_outcomes.forEach((o) => lines.push(`- ${o}`));
    lines.push(`### Limitations & Risks`);
    a.limitations.data_quality_risks.forEach((x) => lines.push(`- **Data Quality:** ${x}`));
    a.limitations.sample_size_concerns.forEach((x) => lines.push(`- **Sample Size:** ${x}`));
    a.limitations.bias_and_fairness_risks.forEach((x) => lines.push(`- **Bias/Fairness:** ${x}`));
    a.limitations.overfitting_and_leakage_risks.forEach((x) => lines.push(`- **Overfitting/Leakage:** ${x}`));
    lines.push(`### Confidence Notes & Assumptions`);
    a.confidence_notes.forEach((n) => lines.push(`- ${n}`));
    lines.push('');
  }

  lines.push(`## Computed Column Profile Summary`);
  lines.push(`| Column | Type | Missing | Unique | Cardinality | Summary |`);
  lines.push(`| --- | --- | --- | --- | --- | --- |`);
  profile.columns.forEach((col) => {
    let summary = col.topValues.slice(0, 2).map((t) => `${t.value} (${t.count})`).join(', ');
    if (col.numericStats) {
      summary = `min=${col.numericStats.min}, median=${col.numericStats.median}, max=${col.numericStats.max}, skew=${col.numericStats.skewness}`;
    } else if (col.datetimeStats) {
      summary = `${col.datetimeStats.minIso} to ${col.datetimeStats.maxIso} (${col.datetimeStats.frequencyGuess})`;
    }
    lines.push(
      `| ${col.name.replace(/\|/g, '\\|')} | ${col.inferredType} | ${col.missingCount} (${col.missingPct}%) | ${col.uniqueCount} | ${col.cardinality} | ${summary.replace(/\|/g, '\\|')} |`
    );
  });

  return lines.join('\n');
}

export function triggerMarkdownDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
