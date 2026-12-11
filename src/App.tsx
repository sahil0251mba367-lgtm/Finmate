import { onAuthStateChanged, type User } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AddExpenseModal } from './components/AddExpenseModal';
import { AuthGateView, VerifyEmailView } from './components/AuthGateView';
import { DashboardView } from './components/DashboardView';
import { DataAnalyticsAdvisorView } from './components/DataAnalyticsAdvisorView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GitHubRepoView } from './components/GitHubRepoView';
import { GoalView } from './components/GoalView';
import { OnboardingModal } from './components/OnboardingModal';
import { PilotMetricsView } from './components/PilotMetricsView';
import { SmsLabView } from './components/SmsLabView';
import { AppTab, TopBar } from './components/TopBar';
import {
  addGoalContributionInFirestore,
  createTransactionInFirestore,
  DEFAULT_USER_SETTINGS,
  ensureUserWorkspace,
  logAnalyticsEventInFirestore,
  removeGoalInFirestore,
  resolveTransactionReviewInFirestore,
  saveCategoryAndOverride,
  saveGoalInFirestore,
  setDarkModePreference,
  subscribeUserWorkspace,
  updateProfileOnboarding,
} from './data/firestoreStore';
import { calculateSafeToSpend } from './engine/safeToSpend';
import {
  isDuplicateTransaction,
  normalizeMerchantKey,
  parseBankSms,
} from './engine/smsParser';
import {
  AnalyticsEvent,
  PaymentMode,
  SavingsGoal,
  SpendCategory,
  TransactionDirection,
  TransactionRecord,
  UserSettings,
} from './engine/types';
import {
  auth,
  completeRedirectSignIn,
  formatFirebaseAuthError,
  signOutUser,
} from './firebase';
import { ALL_ANDROID_REPO_FILES } from './repo';
import { triggerZipDownload } from './utils/zipBuilder';

const SIMULATED_INCOMING_ALERTS = [
  {
    sender: 'JD-AXISBK',
    body: 'INR 165.00 debited from A/c no. XX3310 on 18-11-26 at Zomato Online. UPI Ref 632391827999.',
  },
  {
    sender: 'AD-PAYTMB',
    body: 'Paid Rs.55.00 to Metro Rail DMRC using Paytm UPI. Ref 632300119988.',
  },
  {
    sender: 'JK-KOTAKB',
    body: 'INR 85.00 debited from Kotak AC X1145 to hostelcanteen@ybl Ref 632312129911.',
  },
  {
    sender: 'AD-PNBSMS',
    body: 'Rs.120.00 paid to Campus Stationery via UPI Ref 632356568877.',
  },
];

function AuthenticatedFinMateApp({ user }: { user: User }) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [darkMode, setDarkMode] = useState(false);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [merchantOverrides, setMerchantOverrides] = useState<Record<string, SpendCategory>>({});
  const [goal, setGoal] = useState<SavingsGoal | null>(null);
  const [events, setEvents] = useState<AnalyticsEvent[]>([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [simIndex, setSimIndex] = useState(0);
  const appOpenLoggedForUid = useRef<string | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    setWorkspaceLoading(true);

    ensureUserWorkspace(user)
      .then(() => {
        if (!active) return;
        unsubscribe = subscribeUserWorkspace(user.uid, {
          onProfile: (nextSettings, nextDark) => {
            setSettings(nextSettings);
            setDarkMode(nextDark);
            setWorkspaceLoading(false);
          },
          onTransactions: (txs) => setTransactions(txs),
          onOverrides: (ovs) => setMerchantOverrides(ovs),
          onGoal: (g) => setGoal(g),
          onAnalytics: (evs) => setEvents(evs),
        });

        if (appOpenLoggedForUid.current !== user.uid) {
          appOpenLoggedForUid.current = user.uid;
          void logAnalyticsEventInFirestore(user.uid, 'app_open', 'A').catch((err) => {
            if (active) setFatalError(err instanceof Error ? err : new Error(String(err)));
          });
        }
      })
      .catch((err) => {
        if (active) {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
        }
      });

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [user]);

  const snapshot = useMemo(
    () => calculateSafeToSpend(settings, transactions, goal),
    [settings, transactions, goal]
  );

  const runAsync = (fn: () => Promise<unknown>) => {
    fn().catch((err) => {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    });
  };

  const handleOnboardingComplete = (updated: {
    allowancePaise: number;
    allowanceDay: number;
    fixedCommitmentsPaise: number;
    referralCode?: string;
    smsGranted: boolean;
    variant: 'A' | 'B';
  }) => {
    setShowOnboarding(false);
    runAsync(async () => {
      await updateProfileOnboarding(user.uid, updated);
      await logAnalyticsEventInFirestore(user.uid, 'onboarding_completed', updated.variant);
      await logAnalyticsEventInFirestore(
        user.uid,
        updated.smsGranted ? 'sms_permission_granted' : 'sms_permission_denied',
        updated.variant
      );
      if (updated.referralCode) {
        await logAnalyticsEventInFirestore(user.uid, 'referral_code_entered', updated.variant, {
          hasCode: true,
        });
      }
    });
  };

  const handleAddManualExpense = (entry: {
    amountPaise: number;
    merchant: string;
    category: SpendCategory;
    direction: TransactionDirection;
    mode: PaymentMode;
  }) => {
    setShowAddExpense(false);
    const hadZero = transactions.length === 0;
    const merchantKey = normalizeMerchantKey(entry.merchant);
    runAsync(async () => {
      await createTransactionInFirestore(user.uid, {
        amountPaise: entry.amountPaise,
        direction: entry.direction,
        mode: entry.mode,
        merchant: entry.merchant,
        merchantKey,
        category: entry.category,
        categorySource: 'user',
        timestamp: Date.now(),
        needsReview: false,
        source: 'manual',
      });
      if (hadZero) {
        await logAnalyticsEventInFirestore(
          user.uid,
          'first_transaction_tracked',
          settings.onboardingVariant
        );
      }
    });
  };

  const handleChangeCategory = (txId: string, newCategory: SpendCategory) => {
    const target = transactions.find((t) => t.id === txId);
    if (!target) return;
    const mKey = target.merchantKey;
    const matchingIds = transactions
      .filter((t) => t.id === txId || (mKey && t.merchantKey === mKey))
      .map((t) => t.id);

    runAsync(async () => {
      await saveCategoryAndOverride(
        user.uid,
        matchingIds,
        mKey,
        newCategory,
        merchantOverrides
      );
      await logAnalyticsEventInFirestore(
        user.uid,
        'category_changed',
        settings.onboardingVariant,
        { category: newCategory }
      );
    });
  };

  const handleResolveReview = (
    txId: string,
    amountPaise: number,
    direction: TransactionDirection
  ) => {
    runAsync(() =>
      resolveTransactionReviewInFirestore(user.uid, txId, amountPaise, direction)
    );
  };

  const handleInjectSms = (
    sender: string,
    body: string
  ): { added: boolean; message: string } => {
    const parsed = parseBankSms(
      { sender, body, receivedAtMs: Date.now() },
      merchantOverrides
    );
    if (parsed.status === 'ignored') {
      return { added: false, message: `Ignored: ${parsed.reason}` };
    }
    if (isDuplicateTransaction(parsed.transaction, transactions)) {
      return { added: false, message: 'Duplicate alert detected and skipped.' };
    }

    const hadZero = transactions.length === 0;
    const txPayload = parsed.transaction;
    runAsync(async () => {
      await createTransactionInFirestore(user.uid, txPayload);
      if (hadZero) {
        await logAnalyticsEventInFirestore(
          user.uid,
          'first_transaction_tracked',
          settings.onboardingVariant
        );
      }
      if (txPayload.needsReview) {
        await logAnalyticsEventInFirestore(
          user.uid,
          'parse_needs_review',
          settings.onboardingVariant
        );
      }
    });

    return {
      added: true,
      message: txPayload.needsReview
        ? 'Added to "Check these" review queue.'
        : `Tracked ${txPayload.merchant} (${txPayload.category}).`,
    };
  };

  const handleSimulateIncomingSms = () => {
    const item = SIMULATED_INCOMING_ALERTS[simIndex % SIMULATED_INCOMING_ALERTS.length];
    const uniqueRef = String(632390000000 + (Date.now() % 999999));
    const bodyWithFreshRef = item.body.replace(/Ref\s+\d+/, `Ref ${uniqueRef}`);
    handleInjectSms(item.sender, bodyWithFreshRef);
    setSimIndex((i) => i + 1);
  };

  const downloadProjectZip = () => {
    const a = document.createElement('a');
    a.href = '/finmate-firebase-app.zip';
    a.download = 'finmate-firebase-app.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onDownloadZip={downloadProjectZip}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Authenticated Account Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {user.displayName || 'FinMate User'}
            </span>
            {user.email && (
              <>
                <span aria-hidden="true">·</span>
                <span>{user.email}</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              void signOutUser();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>

        {workspaceLoading ? (
          <div className="space-y-6 py-4" aria-label="Loading workspace">
            <div className="h-44 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-5 h-64 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
              <div className="lg:col-span-7 h-64 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                settings={settings}
                snapshot={snapshot}
                transactions={transactions}
                goal={goal}
                merchantOverrides={merchantOverrides}
                isDark={darkMode}
                onToggleTheme={() =>
                  runAsync(() => setDarkModePreference(user.uid, !darkMode))
                }
                onOpenAddExpense={() => setShowAddExpense(true)}
                onOpenOnboarding={() => setShowOnboarding(true)}
                onOpenGoalTab={() => setActiveTab('goal')}
                onOpenSmsLab={() => setActiveTab('sms-lab')}
                onChangeCategory={handleChangeCategory}
                onResolveReview={handleResolveReview}
                onGrantSmsLater={() => setShowOnboarding(true)}
                onSimulateIncomingSms={handleSimulateIncomingSms}
              />
            )}

            {activeTab === 'sms-lab' && (
              <SmsLabView
                existingTransactions={transactions}
                merchantOverrides={merchantOverrides}
                onInjectParsedSms={handleInjectSms}
              />
            )}

            {activeTab === 'goal' && (
              <GoalView
                goal={goal}
                onSaveGoal={(nextGoal) =>
                  runAsync(() => saveGoalInFirestore(user.uid, nextGoal, Boolean(goal)))
                }
                onContribute={(delta) => {
                  if (!goal) return;
                  runAsync(() =>
                    addGoalContributionInFirestore(
                      user.uid,
                      goal.id,
                      goal.savedPaise + delta
                    )
                  );
                }}
                onClearGoal={() => {
                  if (!goal) return;
                  runAsync(() => removeGoalInFirestore(user.uid, goal.id));
                }}
              />
            )}

            {activeTab === 'metrics' && (
              <PilotMetricsView events={events} settings={settings} />
            )}

            {activeTab === 'advisor' && <DataAnalyticsAdvisorView user={user} />}

            {activeTab === 'github' && (
              <GitHubRepoView
                onDownloadZip={() => triggerZipDownload(ALL_ANDROID_REPO_FILES)}
              />
            )}
          </>
        )}
      </main>

      {showOnboarding && (
        <OnboardingModal
          initialSettings={settings}
          onComplete={handleOnboardingComplete}
          onClose={() => setShowOnboarding(false)}
        />
      )}

      {showAddExpense && (
        <AddExpenseModal
          onAdd={handleAddManualExpense}
          onClose={() => setShowAddExpense(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(null);
  const [verifyTick, setVerifyTick] = useState(0);

  useEffect(() => {
    completeRedirectSignIn().catch((err) => {
      setAuthRedirectError(formatFirebaseAuthError(err));
    });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const isEmailVerified = Boolean(user?.emailVerified || verifyTick < 0);

  return (
    <ErrorBoundary>
      {!authReady ? (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 text-sm">
          Checking session...
        </div>
      ) : !user ? (
        <AuthGateView initialError={authRedirectError} />
      ) : !isEmailVerified ? (
        <VerifyEmailView
          user={user}
          onVerified={() => {
            setUser(auth.currentUser);
            setVerifyTick((t) => t + 1);
          }}
        />
      ) : (
        <AuthenticatedFinMateApp user={user} />
      )}
    </ErrorBoundary>
  );
}
