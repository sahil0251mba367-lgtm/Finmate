import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface FirebaseAppletConfig {
  projectId: string;
}

function loadFirebaseProjectId(): string {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as FirebaseAppletConfig;
  return parsed.projectId;
}

const firebaseProjectId = loadFirebaseProjectId();
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseProjectId });
const adminAuth = getAuth(adminApp);

const advisorResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    dataset_summary: {
      type: Type.OBJECT,
      properties: {
        domain_guess: { type: Type.STRING },
        description: { type: Type.STRING },
        overall_readiness: {
          type: Type.STRING,
          description: 'One of: Production-Ready, Needs Moderate Cleaning, High Preprocessing Effort, Exploratory Only',
        },
        readiness_rationale: { type: Type.STRING },
      },
      required: ['domain_guess', 'description', 'overall_readiness', 'readiness_rationale'],
    },
    analytical_objectives: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          objective: { type: Type.STRING },
          type: {
            type: Type.STRING,
            description:
              'classification, regression, clustering, anomaly detection, time-series forecasting, association, dimensionality reduction, NLP, or other',
          },
          suggested_target_variable: { type: Type.STRING },
          relevant_input_features: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          features_to_exclude: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          exclusion_rationale: { type: Type.STRING },
          business_question_answered: { type: Type.STRING },
        },
        required: [
          'id',
          'objective',
          'type',
          'suggested_target_variable',
          'relevant_input_features',
          'features_to_exclude',
          'exclusion_rationale',
          'business_question_answered',
        ],
      },
    },
    objective_recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          objective_id: { type: Type.STRING },
          objective_title: { type: Type.STRING },
          best_algorithm: {
            type: Type.OBJECT,
            properties: {
              algorithm_name: { type: Type.STRING },
              justification_vs_runners_up: { type: Type.STRING },
            },
            required: ['algorithm_name', 'justification_vs_runners_up'],
          },
          ranked_algorithms: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                rank: { type: Type.INTEGER },
                algorithm_name: { type: Type.STRING },
                why_it_fits_this_dataset: { type: Type.STRING },
                required_preprocessing: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                key_hyperparameters: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                evaluation_metrics: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                pros: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                cons: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'rank',
                'algorithm_name',
                'why_it_fits_this_dataset',
                'required_preprocessing',
                'key_hyperparameters',
                'evaluation_metrics',
                'pros',
                'cons',
              ],
            },
          },
        },
        required: ['objective_id', 'objective_title', 'best_algorithm', 'ranked_algorithms'],
      },
    },
    statistical_and_analytical_techniques: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          technique_name: { type: Type.STRING },
          category: { type: Type.STRING },
          target_columns: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          why_it_applies: { type: Type.STRING },
          expected_insight: { type: Type.STRING },
        },
        required: [
          'technique_name',
          'category',
          'target_columns',
          'why_it_applies',
          'expected_insight',
        ],
      },
    },
    data_preprocessing_plan: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          step_number: { type: Type.INTEGER },
          step_title: { type: Type.STRING },
          target_columns: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          action_details: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['step_number', 'step_title', 'target_columns', 'action_details', 'reason'],
      },
    },
    business_applications: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          target_users: { type: Type.STRING },
          expected_business_value: { type: Type.STRING },
        },
        required: ['title', 'description', 'target_users', 'expected_business_value'],
      },
    },
    expected_outcomes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    limitations: {
      type: Type.OBJECT,
      properties: {
        data_quality_risks: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        sample_size_concerns: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        bias_and_fairness_risks: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        overfitting_and_leakage_risks: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        'data_quality_risks',
        'sample_size_concerns',
        'bias_and_fairness_risks',
        'overfitting_and_leakage_risks',
      ],
    },
    confidence_notes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'dataset_summary',
    'analytical_objectives',
    'objective_recommendations',
    'statistical_and_analytical_techniques',
    'data_preprocessing_plan',
    'business_applications',
    'expected_outcomes',
    'limitations',
    'confidence_notes',
  ],
};

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const record = error as Record<string, unknown>;
  if (typeof record.status === 'number') return record.status;
  if (typeof record.statusCode === 'number') return record.statusCode;
  const msg = typeof record.message === 'string' ? record.message : '';
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('400') || msg.includes('API_KEY_INVALID')) return 400;
  if (msg.includes('404') || msg.includes('NOT_FOUND')) return 404;
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const status = getHttpStatus(error);
      const retryable = status === 429 || status === 503;
      if (!retryable || attempt === maxRetries) {
        throw error;
      }
      const baseDelay = 1200 * Math.pow(2, attempt);
      const jitter = Math.floor(Math.random() * 400);
      await sleep(baseDelay + jitter);
    }
  }
  throw lastError;
}

function sanitizeAdvisorPayload(parsed: Record<string, unknown>, validColumns: Set<string>) {
  const safeArray = <T>(val: unknown): T[] => (Array.isArray(val) ? (val as T[]) : []);
  const safeString = (val: unknown, fallback = ''): string =>
    typeof val === 'string' ? val : fallback;

  const summaryRaw =
    parsed.dataset_summary && typeof parsed.dataset_summary === 'object'
      ? (parsed.dataset_summary as Record<string, unknown>)
      : {};

  const limitationsRaw =
    parsed.limitations && typeof parsed.limitations === 'object'
      ? (parsed.limitations as Record<string, unknown>)
      : {};

  const objectives = safeArray<Record<string, unknown>>(parsed.analytical_objectives).map(
    (obj, idx) => ({
      id: safeString(obj.id, `obj_${idx + 1}`),
      objective: safeString(obj.objective, 'Exploratory Pattern Discovery'),
      type: safeString(obj.type, 'other'),
      suggested_target_variable: safeString(obj.suggested_target_variable, 'None (unsupervised)'),
      relevant_input_features: safeArray<string>(obj.relevant_input_features).filter(
        (col) => typeof col === 'string'
      ),
      features_to_exclude: safeArray<string>(obj.features_to_exclude).filter(
        (col) => typeof col === 'string'
      ),
      exclusion_rationale: safeString(obj.exclusion_rationale),
      business_question_answered: safeString(obj.business_question_answered),
    })
  );

  const recommendations = safeArray<Record<string, unknown>>(
    parsed.objective_recommendations
  ).map((rec, idx) => {
    const bestRaw =
      rec.best_algorithm && typeof rec.best_algorithm === 'object'
        ? (rec.best_algorithm as Record<string, unknown>)
        : {};
    const ranked = safeArray<Record<string, unknown>>(rec.ranked_algorithms).map((alg, aIdx) => ({
      rank: typeof alg.rank === 'number' ? alg.rank : aIdx + 1,
      algorithm_name: safeString(alg.algorithm_name, `Candidate Algorithm ${aIdx + 1}`),
      why_it_fits_this_dataset: safeString(alg.why_it_fits_this_dataset),
      required_preprocessing: safeArray<string>(alg.required_preprocessing),
      key_hyperparameters: safeArray<string>(alg.key_hyperparameters),
      evaluation_metrics: safeArray<string>(alg.evaluation_metrics),
      pros: safeArray<string>(alg.pros),
      cons: safeArray<string>(alg.cons),
    }));

    return {
      objective_id: safeString(rec.objective_id, objectives[idx]?.id ?? `obj_${idx + 1}`),
      objective_title: safeString(
        rec.objective_title,
        objectives[idx]?.objective ?? `Objective ${idx + 1}`
      ),
      best_algorithm: {
        algorithm_name: safeString(
          bestRaw.algorithm_name,
          ranked[0]?.algorithm_name ?? 'Top Ranked Model'
        ),
        justification_vs_runners_up: safeString(bestRaw.justification_vs_runners_up),
      },
      ranked_algorithms: ranked,
    };
  });

  const knownColList = Array.from(validColumns);
  const techniques = safeArray<Record<string, unknown>>(
    parsed.statistical_and_analytical_techniques
  ).map((tech) => ({
    technique_name: safeString(tech.technique_name),
    category: safeString(tech.category, 'Statistical Analysis'),
    target_columns: safeArray<string>(tech.target_columns).filter(
      (c) => typeof c === 'string' && (knownColList.length === 0 || validColumns.has(c) || c.toLowerCase() === 'all numeric columns')
    ),
    why_it_applies: safeString(tech.why_it_applies),
    expected_insight: safeString(tech.expected_insight),
  }));

  return {
    dataset_summary: {
      domain_guess: safeString(summaryRaw.domain_guess, 'Tabular Dataset'),
      description: safeString(summaryRaw.description, 'Dataset summary generated from profile.'),
      overall_readiness: safeString(summaryRaw.overall_readiness, 'Needs Moderate Cleaning'),
      readiness_rationale: safeString(summaryRaw.readiness_rationale),
    },
    analytical_objectives: objectives,
    objective_recommendations: recommendations,
    statistical_and_analytical_techniques: techniques,
    data_preprocessing_plan: safeArray<Record<string, unknown>>(parsed.data_preprocessing_plan).map(
      (step, idx) => ({
        step_number: typeof step.step_number === 'number' ? step.step_number : idx + 1,
        step_title: safeString(step.step_title),
        target_columns: safeArray<string>(step.target_columns),
        action_details: safeString(step.action_details),
        reason: safeString(step.reason),
      })
    ),
    business_applications: safeArray<Record<string, unknown>>(parsed.business_applications).map(
      (appItem) => ({
        title: safeString(appItem.title),
        description: safeString(appItem.description),
        target_users: safeString(appItem.target_users),
        expected_business_value: safeString(appItem.expected_business_value),
      })
    ),
    expected_outcomes: safeArray<string>(parsed.expected_outcomes),
    limitations: {
      data_quality_risks: safeArray<string>(limitationsRaw.data_quality_risks),
      sample_size_concerns: safeArray<string>(limitationsRaw.sample_size_concerns),
      bias_and_fairness_risks: safeArray<string>(limitationsRaw.bias_and_fairness_risks),
      overfitting_and_leakage_risks: safeArray<string>(
        limitationsRaw.overfitting_and_leakage_risks
      ),
    },
    confidence_notes: safeArray<string>(parsed.confidence_notes),
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.post('/api/analytics-advisor', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Authentication required. Please sign in first.' });
        return;
      }

      const idToken = authHeader.slice('Bearer '.length).trim();
      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        if (!decoded.uid) {
          res.status(401).json({ error: 'Invalid authentication token.' });
          return;
        }
      } catch {
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(500).json({
          error:
            'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        profile?: {
          fileName?: string;
          sheetName?: string;
          rowCount?: number;
          columnCount?: number;
          duplicateRowCount?: number;
          columns?: Array<{ name?: string }>;
          strongCorrelations?: unknown[];
          qualityIssues?: unknown[];
          preprocessingRequirements?: unknown[];
          sampleRows?: unknown[];
        };
        businessGoal?: string;
      };

      if (!body?.profile || !Array.isArray(body.profile.columns) || body.profile.columns.length === 0) {
        res.status(400).json({ error: 'Valid dataset profile with at least one column is required.' });
        return;
      }

      const businessGoal =
        typeof body.businessGoal === 'string' ? body.businessGoal.trim().slice(0, 500) : '';

      const compactProfile = {
        fileName: body.profile.fileName ?? 'dataset',
        sheetName: body.profile.sheetName ?? null,
        rowCount: body.profile.rowCount ?? 0,
        columnCount: body.profile.columnCount ?? 0,
        duplicateRowCount: body.profile.duplicateRowCount ?? 0,
        columns: body.profile.columns,
        strongCorrelations: body.profile.strongCorrelations ?? [],
        qualityIssues: body.profile.qualityIssues ?? [],
        preprocessingRequirements: body.profile.preprocessingRequirements ?? [],
        sampleRows: Array.isArray(body.profile.sampleRows)
          ? body.profile.sampleRows.slice(0, 50)
          : [],
      };

      const validColumns = new Set(
        compactProfile.columns
          .map((c) => (typeof c.name === 'string' ? c.name : ''))
          .filter(Boolean)
      );

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = `You are a Principal Data Scientist & ML Architect advising on an unseen dataset.
Your job is to inspect the exact computed profile JSON and representative sample rows, then deliver deeply tailored, non-generic analytical objectives, algorithm rankings, statistical tests, preprocessing steps, business impact, and limitations.

CRITICAL RULES:
1. Ground EVERY statement in the supplied profile: cite exact column names, exact row/column counts, inferred types, missing percentages, skewness, outlier counts, cardinality, class imbalance, and correlation r-values.
2. NEVER invent, rename, or assume columns that do not appear in profile.columns.
3. Do NOT limit yourself to a fixed template of algorithms. Recommend ANY suitable algorithms from classical statistics, linear/generalized models, tree ensembles, kernel methods, neural/deep architectures, clustering, anomaly detection, time-series models, association rules, or NLP—tailored specifically to the data size (e.g., tiny <100 rows vs >10,000 rows), feature types, missingness, and target structure.
4. Explicitly check for ID-like columns, constant columns, high-cardinality columns, and potential target leakage, placing them in features_to_exclude with clear rationale.
5. For each objective, provide 3 to 5 ranked algorithms (ordered rank 1, 2, 3...) and a clear best_algorithm explaining why rank 1 beats the runners-up on THIS dataset.
6. If the dataset is tiny (e.g., < 50 rows), wide (columns > rows), all-categorical, all-numeric, unlabeled, or purely text/time-series, adapt realistically—warn about sample size limits and recommend appropriate low-variance, regularized, nonparametric, or unsupervised methods instead of data-hungry models.
7. Output concise, crisp, actionable JSON matching the provided schema.`;

      const userPrompt = [
        businessGoal
          ? `User Business Goal / Focus: "${businessGoal}"`
          : 'User Business Goal / Focus: Not specified — infer the most valuable analytical objectives directly from the data.',
        '',
        'Computed Dataset Profile & Representative Sample Rows (JSON):',
        JSON.stringify(compactProfile),
      ].join('\n');

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: advisorResponseSchema,
          },
        })
      );

      const rawText = response.text ?? '';
      if (!rawText.trim()) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      const cleaned = stripJsonCodeFences(rawText);
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(cleaned) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: 'Could not parse structured analysis JSON from Gemini. Please regenerate.',
        });
        return;
      }

      const sanitized = sanitizeAdvisorPayload(parsed, validColumns);
      res.json({
        model: 'gemini-4-hydrogen',
        generatedAt: new Date().toISOString(),
        analysis: sanitized,
      });
    } catch (error) {
      const status = getHttpStatus(error);
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Gemini API key was rejected or is invalid. Please verify GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error:
            'Gemini rate limit reached after retries. Please wait a few seconds and click Regenerate analysis.',
        });
        return;
      }
      if (status === 503) {
        res.status(503).json({
          error: 'Gemini service is temporarily busy. Please try again in a moment.',
        });
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Unexpected server error during analysis.';
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinMate + Data Analytics Advisor server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
