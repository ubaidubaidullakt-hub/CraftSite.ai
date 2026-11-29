import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import {
  formatFirebaseError,
  loginWithEmail,
  loginWithGoogle,
  registerWithEmail,
  sendResetEmail,
} from '../services/firebase/authService';
import { getAdminRecord } from '../services/firebase/rtdbService';

export function LoginPage({ adminMode = false }: { adminMode?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string })?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }
    setSubmitting(true);
    try {
      const profile = await loginWithEmail({ email, password });
      if (adminMode) {
        const admin = await getAdminRecord(profile.uid);
        if (!admin || !admin.active) {
          setError('This account does not have active administrator privileges.');
          setSubmitting(false);
          return;
        }
        navigate('/admin', { replace: true });
      } else {
        navigate(from || '/dashboard', { replace: true });
      }
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const profile = await loginWithGoogle();
      if (adminMode) {
        const admin = await getAdminRecord(profile.uid);
        if (!admin || !admin.active) {
          setError('This Google account does not have active administrator privileges.');
          setSubmitting(false);
          return;
        }
        navigate('/admin', { replace: true });
      } else {
        navigate(from || '/dashboard', { replace: true });
      }
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <div className="max-w-md mx-auto px-4 py-16 sm:py-24">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 sm:p-8">
          <div className="flex items-center gap-3 mb-3">
            <img
              src="/assets/aistudio/1795445216464_0c469b6e.png"
              alt="CraftSite logo"
              className="w-10 h-10 rounded-xl object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
            />
            <div>
              <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                {adminMode ? 'Administrator Console' : 'CraftSite Account'}
              </p>
              <h1 className="font-display text-2xl font-bold leading-tight">
                {adminMode ? 'Administrator Sign In' : 'Sign in to CraftSite'}
              </h1>
            </div>
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-2">
            {adminMode
              ? 'Authenticate with an authorized CraftSite administrator account.'
              : 'Access your projects, AI workspace, and published sites.'}
          </p>

          {!adminMode && from?.startsWith('/oauth/authorize') && (
            <div className="mt-4 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-xs text-zinc-700 dark:text-zinc-300">
              Sign in with your CraftSite account to review and authorize Companion AI agent permissions.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-5 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium mb-1.5">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-medium">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-xs text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
                >
                  Forgot password?
                </Link>
              </div>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>
          </form>

          <div className="mt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogle}
              className="w-full h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors"
            >
              Continue with Google
            </button>
          </div>

          <div className="mt-6 pt-5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500">
            <span>New to CraftSite?</span>
            <Link
              to="/signup"
              state={from ? { from } : undefined}
              className="font-semibold text-zinc-950 dark:text-zinc-50 hover:underline"
            >
              Create account
            </Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string })?.from;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !email.trim() || !password || !confirmPassword) {
      setError('All fields are required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await registerWithEmail({ name, email, password });
      navigate(from || '/dashboard', { replace: true });
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await loginWithGoogle();
      navigate(from || '/dashboard', { replace: true });
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <div className="max-w-md mx-auto px-4 py-16 sm:py-20">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 sm:p-8">
          <div className="flex items-center gap-3 mb-3">
            <img
              src="/assets/aistudio/1795445216464_0c469b6e.png"
              alt="CraftSite logo"
              className="w-10 h-10 rounded-xl object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
            />
            <div>
              <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                Free Account
              </p>
              <h1 className="font-display text-2xl font-bold leading-tight">
                Create your CraftSite account
              </h1>
            </div>
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-2">
            Start building and publishing websites with your own AI API keys.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="signup-name" className="block text-xs font-medium mb-1.5">
                Full name
              </label>
              <input
                id="signup-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="signup-email" className="block text-xs font-medium mb-1.5">
                Email address
              </label>
              <input
                id="signup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="block text-xs font-medium mb-1.5">
                Password
              </label>
              <input
                id="signup-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="signup-confirm" className="block text-xs font-medium mb-1.5">
                Confirm password
              </label>
              <input
                id="signup-confirm"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {submitting ? 'Creating account…' : 'Create Account'}
            </button>
          </form>

          <div className="mt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogle}
              className="w-full h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors"
            >
              Sign up with Google
            </button>
          </div>

          <div className="mt-6 pt-5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500">
            <span>Already have an account?</span>
            <Link
              to="/login"
              state={from ? { from } : undefined}
              className="font-semibold text-zinc-950 dark:text-zinc-50 hover:underline"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim()) {
      setError('Please enter your account email address.');
      return;
    }
    setSubmitting(true);
    try {
      await sendResetEmail(email);
      setSent(true);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <div className="max-w-md mx-auto px-4 py-16 sm:py-24">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 sm:p-8">
          <div className="flex items-center gap-3 mb-2">
            <img
              src="/assets/aistudio/1795445216464_0c469b6e.png"
              alt="CraftSite logo"
              className="w-9 h-9 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
            />
            <h1 className="font-display text-2xl font-bold">Reset your password</h1>
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-2">
            Enter your CraftSite email and we will send a Firebase password reset link.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {sent ? (
            <div className="mt-6 p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs space-y-3">
              <p className="font-semibold">Reset email sent</p>
              <p className="text-zinc-600 dark:text-zinc-400">
                Check your inbox at {email} for the password reset instructions.
              </p>
              <Link
                to="/login"
                className="inline-block font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Return to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              <div>
                <label htmlFor="reset-email" className="block text-xs font-medium mb-1.5">
                  Email address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? 'Sending link…' : 'Send Reset Link'}
              </button>
            </form>
          )}
        </div>
      </div>
    </PublicLayout>
  );
}
