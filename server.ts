import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI, Type, type Schema } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseProjectId(): string | undefined {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (raw.projectId && raw.projectId !== 'remixed-project-id') {
        return raw.projectId;
      }
    } catch {
      // Ignore malformed config file
    }
  }
  return undefined;
}

const firebaseProjectId = loadFirebaseProjectId();
const adminApp = getApps().length
  ? getApp()
  : initializeApp(firebaseProjectId ? { projectId: firebaseProjectId } : undefined);
const adminAuth = getAuth(adminApp);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_ADVISOR_MODEL = process.env.GEMINI_ADVISOR_MODEL?.trim() || 'gemini-4-hydrogen';

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX_REQUESTS = 20;

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const advisorRateLimits = new Map<string, RateLimitBucket>();

function checkAdvisorRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  // Periodic prune of expired buckets to keep memory bounded
  if (advisorRateLimits.size > 1000) {
    for (const [key, bucket] of advisorRateLimits.entries()) {
      if (bucket.resetAt <= now) {
        advisorRateLimits.delete(key);
      }
    }
  }

  const existing = advisorRateLimits.get(ip);
  if (!existing || existing.resetAt <= now) {
    advisorRateLimits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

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
          reason_for_selecting_objective: { type: Type.STRING },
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
          'reason_for_selecting_objective',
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
                why_ranked_lower: { type: Type.STRING },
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
                'why_ranked_lower',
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
          application_area: { type: Type.STRING },
          benefiting_departments: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          description: { type: Type.STRING },
          decision_making_improvement: { type: Type.STRING },
          target_users: { type: Type.STRING },
          expected_business_value: { type: Type.STRING },
        },
        required: [
          'title',
          'application_area',
          'benefiting_departments',
          'description',
          'decision_making_improvement',
          'target_users',
          'expected_business_value',
        ],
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

  const knownColList = Array.from(validColumns);
  const lowerToCanonicalCol = new Map(knownColList.map((c) => [c.trim().toLowerCase(), c]));
  const mapKnownCols = (cols: unknown): string[] => {
    const out: string[] = [];
    for (const col of safeArray<unknown>(cols)) {
      if (typeof col !== 'string') continue;
      const trimmed = col.trim();
      if (!trimmed) continue;
      if (knownColList.length === 0 || validColumns.has(trimmed)) {
        out.push(trimmed);
      } else {
        const canonical = lowerToCanonicalCol.get(trimmed.toLowerCase());
        if (canonical) out.push(canonical);
      }
    }
    return Array.from(new Set(out));
  };

  const objectives = safeArray<Record<string, unknown>>(parsed.analytical_objectives).map(
    (obj, idx) => ({
      id: safeString(obj.id, `obj_${idx + 1}`),
      objective: safeString(obj.objective, 'Exploratory Pattern Discovery'),
      type: safeString(obj.type, 'other'),
      suggested_target_variable: safeString(obj.suggested_target_variable, 'None (unsupervised)'),
      relevant_input_features: mapKnownCols(obj.relevant_input_features),
      features_to_exclude: mapKnownCols(obj.features_to_exclude),
      exclusion_rationale: safeString(obj.exclusion_rationale),
      business_question_answered: safeString(obj.business_question_answered),
      reason_for_selecting_objective: safeString(obj.reason_for_selecting_objective),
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
      why_ranked_lower: safeString(alg.why_ranked_lower),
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
        application_area: safeString(appItem.application_area, 'Operations & Strategy'),
        benefiting_departments: safeArray<string>(appItem.benefiting_departments),
        description: safeString(appItem.description),
        decision_making_improvement: safeString(appItem.decision_making_improvement),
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
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    res.json({
      ok: true,
      model: GEMINI_ADVISOR_MODEL,
      hasGeminiKey: Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/analytics-advisor', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const bearerMatch =
        typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
      const bearerToken = bearerMatch?.[1]?.trim() ?? '';

      if (!bearerToken) {
        res.status(401).json({
          error: 'Authentication required. Please sign in before running Data Analytics Advisor.',
        });
        return;
      }

      try {
        await adminAuth.verifyIdToken(bearerToken);
      } catch {
        res.status(401).json({
          error: 'Invalid or expired sign-in session. Please sign in again and retry.',
        });
        return;
      }

      const forwardedFor = req.headers['x-forwarded-for'];
      const clientIp =
        (Array.isArray(forwardedFor)
          ? forwardedFor[0]
          : typeof forwardedFor === 'string'
            ? forwardedFor.split(',')[0]?.trim()
            : undefined) ||
        req.ip ||
        'unknown';

      const rateStatus = checkAdvisorRateLimit(clientIp);
      if (!rateStatus.allowed) {
        res.setHeader('Retry-After', String(rateStatus.retryAfterSec));
        res.status(429).json({
          error: `Rate limit exceeded (max ${RATE_LIMIT_MAX_REQUESTS} analyses per hour per IP). Please retry in ${Math.ceil(
            rateStatus.retryAfterSec / 60
          )} minute(s).`,
        });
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

      const systemInstruction = `You are a Principal Data Scientist and Business Analytics Advisor translating technical ML strategy for both data teams and MBA/business managers.
Inspect the exact computed profile JSON and privacy-masked representative sample rows, then deliver deeply tailored, non-generic analytical objectives, algorithm rankings, statistical tests, preprocessing steps, business impact, and limitations.

CRITICAL RULES:
1. Ground EVERY statement in the supplied profile: cite exact column names, exact row/column counts, inferred types, missing percentages, skewness, outlier counts, cardinality, class imbalance, and correlation r-values.
2. NEVER invent, rename, or assume columns that do not appear in profile.columns, and NEVER assume a supervised target variable exists if none fits—propose unsupervised, clustering, anomaly detection, or exploratory objectives instead.
3. Do NOT limit yourself to a fixed template of algorithms. Dynamically select and rank suitable methods across classical statistics, linear/generalized models, tree ensembles (Decision Trees, Random Forests, Gradient Boosting, XGBoost, LightGBM, CatBoost), kernel methods (SVM), KNN, Naive Bayes, neural networks, clustering (K-Means, Hierarchical, DBSCAN), anomaly detection (Isolation Forest), forecasting (ARIMA/ETS/Prophet), association rules, or NLP—matched to data size, types, missingness, and imbalance.
4. For every objective:
   - Clearly state business_question_answered and reason_for_selecting_objective.
   - Explicitly identify ID-like, constant, high-cardinality, or leakage-prone columns in features_to_exclude with clear exclusion_rationale.
   - Provide 3 to 5 ranked algorithms (rank 1, 2, 3...), a clear best_algorithm with justification_vs_runners_up, AND for every rank >= 2 algorithm explain in why_ranked_lower why it ranks below #1 on THIS dataset (for rank 1, state "Top-ranked choice for this dataset").
5. Adapt complexity honestly: on tiny datasets (<50 rows), prefer regularized linear models, simple trees, Leave-One-Out CV, or nonparametric statistics over complex ensembles or deep learning. Only recommend preprocessing steps actually justified by the dataset's detected quality issues and chosen algorithms.
6. Make business_applications, expected_outcomes, and limitations crystal clear to an MBA student and business manager—identifying benefiting departments, decision-making improvements, and concrete revenue, cost, customer, or efficiency impacts.
7. Output clean JSON matching the provided schema.`;

      const userPrompt = [
        businessGoal
          ? `User Business Goal / Focus: "${businessGoal}"`
          : 'User Business Goal / Focus: Not specified — infer the most valuable analytical objectives directly from the data.',
        '',
        'Computed Dataset Profile & Privacy-Conscious Sample Rows (JSON):',
        JSON.stringify(compactProfile),
      ].join('\n');

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: GEMINI_ADVISOR_MODEL,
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
        model: GEMINI_ADVISOR_MODEL,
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
      if (status === 404) {
        res.status(404).json({
          error: `Configured Gemini model (${GEMINI_ADVISOR_MODEL}) is unavailable or unsupported. Check GEMINI_ADVISOR_MODEL configuration.`,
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
      const rawMsg = error instanceof Error ? error.message : 'Unexpected server error during analysis.';
      if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(rawMsg)) {
        res.status(502).json({
          error: 'Network error reaching the Gemini API service. Please check connectivity and try again.',
        });
        return;
      }
      res.status(500).json({ error: rawMsg });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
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
