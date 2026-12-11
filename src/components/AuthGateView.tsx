import type { User } from 'firebase/auth';
import React, { useEffect, useState } from 'react';
import { Download, LockKeyhole, MailCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  FIREBASE_PROJECT_ID,
  formatFirebaseAuthError,
  resendVerification,
  resetUserPassword,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
} from '../firebase';

interface AuthGateViewProps {
  initialError?: string | null;
  embedded?: boolean;
}

export const AuthGateView: React.FC<AuthGateViewProps> = ({
  initialError = null,
  embedded = false,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    setInfoMessage(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        if (!name.trim()) {
          setError('Please enter your full name.');
          setLoading(false);
          return;
        }
        await signUpWithEmail(name, email, password);
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setInfoMessage(null);
    if (!email.trim()) {
      setError('Enter your email address first, then click Forgot password.');
      return;
    }
    setLoading(true);
    try {
      await resetUserPassword(email);
      setInfoMessage(`Password reset email sent to ${email.trim()}.`);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={
        embedded
          ? 'py-4 text-slate-900 dark:text-slate-100'
          : 'min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center px-4 py-12'
      }
    >
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left editorial intro */}
        <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 space-y-8">
          <div className="space-y-4">
            <p className="font-display text-lg font-bold tracking-tight text-emerald-700 dark:text-emerald-400">
              FinMate
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50 [text-wrap:balance]">
              Never run out of money before month-end.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Automated UPI budget tracking, daily safe-to-spend limits, and your full Kotlin
              Android MVP workspace—protected behind your personal account.
            </p>
          </div>

          <div className="space-y-6 pt-6 border-t border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Daily Safe-to-Spend
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Real-time allowance pacing in IST with fixed commitments and goal proration.
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Strict Account Isolation
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your budget, overrides, and savings goal are isolated to your verified Firebase UID.
                </p>
              </div>
            </div>

            <div>
              <a
                href="/finmate-firebase-app.zip"
                download="finmate-firebase-app.zip"
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Download Application ZIP</span>
              </a>
            </div>
          </div>
        </div>

        {/* Right sign-in / sign-up card */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 flex flex-col justify-center space-y-5">
          <div className="space-y-1.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <LockKeyhole className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 pt-2">
              {mode === 'signin' ? 'Sign in to FinMate' : 'Create your FinMate account'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Continue with Google or use your email and password.
            </p>
          </div>

          {/* Google Sign-In */}
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 text-sm font-semibold transition-colors flex items-center justify-center gap-3 cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
              />
            </svg>
            <span>{loading ? 'Please wait...' : 'Continue with Google'}</span>
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            <span className="mx-3 text-xs text-slate-400">or with email</span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          </div>

          {/* Mode Tabs: Sign In | Sign Up */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
                setInfoMessage(null);
              }}
              className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'signin'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
                setInfoMessage(null);
              }}
              className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleEmailAuth} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  autoComplete="name"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@college.edu.in"
                autoComplete="email"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Password
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200 disabled:opacity-60 text-sm font-semibold transition-colors cursor-pointer"
            >
              {loading
                ? 'Submitting...'
                : mode === 'signin'
                  ? 'Sign In with Email'
                  : 'Create Account'}
            </button>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 space-y-1.5"
            >
              <p>{error}</p>
              {error.includes('Sign-in method') && (
                <p className="text-[11px] text-red-600 dark:text-red-400">
                  Enable Email/Password in Firebase Console for project{' '}
                  <code className="font-mono">{FIREBASE_PROJECT_ID}</code> under Authentication -&gt;
                  Sign-in method.
                </p>
              )}
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300"
            >
              {infoMessage}
            </div>
          )}

          <div className="flex items-start gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Raw bank SMS text is never stored or transmitted—only structured amounts, merchants,
              and categories sync to your private account.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export const VerifyEmailView: React.FC<{
  user: User;
  onVerified: () => void;
  embedded?: boolean;
}> = ({ user, onVerified, embedded = false }) => {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCheckVerified = async () => {
    setChecking(true);
    setError(null);
    setMessage(null);
    try {
      await user.reload();
      if (user.emailVerified) {
        await user.getIdToken(true);
        onVerified();
      } else {
        setError('Email is not verified yet. Please click the verification link sent to your inbox.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setChecking(true);
    setError(null);
    setMessage(null);
    try {
      await resendVerification(user);
      setMessage(`Verification email resent to ${user.email}.`);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className={
        embedded
          ? 'py-8 flex items-center justify-center text-slate-900 dark:text-slate-100'
          : 'min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center px-4 py-12'
      }
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-5">
        <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
          <MailCheck className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Verify your email to continue
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            We sent a verification link to{' '}
            <span className="font-medium text-slate-900 dark:text-slate-100">{user.email}</span>.
            Firestore security rules require a verified email before syncing your personal budget.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
            {message}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={handleCheckVerified}
            className="w-full min-h-[46px] rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-500 dark:text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{checking ? 'Checking...' : "I've Verified — Continue"}</span>
          </button>

          <button
            type="button"
            disabled={checking}
            onClick={handleResend}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Resend Verification Email
          </button>

          <button
            type="button"
            onClick={() => {
              void signOutUser();
            }}
            className="w-full min-h-[40px] text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
          >
            Sign out & use another account
          </button>
        </div>
      </div>
    </div>
  );
};
