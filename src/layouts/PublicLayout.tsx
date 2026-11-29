import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ThemeToggle } from '../components/ThemeToggle';

export function PublicLayout({ children }: { children: React.ReactNode }) {
  const { firebaseUser } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-white text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50 transition-colors">
      <header className="sticky top-0 z-40 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50 whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/1795445216464_0c469b6e.png"
              alt="CraftSite logo"
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
            />
            <span>CraftSite</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600 dark:text-zinc-400"
          >
            <a
              href="/#builder"
              className="hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors whitespace-nowrap shrink-0"
            >
              Builder
            </a>
            <a
              href="/#hosting"
              className="hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors whitespace-nowrap shrink-0"
            >
              Hosting
            </a>
            <NavLink
              to="/discover"
              className={({ isActive }) =>
                `hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-zinc-950 dark:text-zinc-50 underline underline-offset-4' : ''
                }`
              }
            >
              Discover
            </NavLink>
            <NavLink
              to="/pricing"
              className={({ isActive }) =>
                `hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-zinc-950 dark:text-zinc-50 underline underline-offset-4' : ''
                }`
              }
            >
              Pricing
            </NavLink>
            <a
              href="/#architecture"
              className="hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <ThemeToggle compact />
            <Link
              to={firebaseUser ? '/dashboard' : '/login'}
              className="hidden sm:inline-flex items-center justify-center h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              {firebaseUser ? 'Open Studio' : 'Get Started'}
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="md:hidden border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-4 space-y-2">
            <a
              href="/#builder"
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 px-3 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Builder
            </a>
            <a
              href="/#hosting"
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 px-3 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Hosting
            </a>
            <Link
              to="/discover"
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 px-3 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Discover Sites
            </Link>
            <Link
              to="/pricing"
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 px-3 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Pricing
            </Link>
            <a
              href="/#architecture"
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 px-3 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Architecture
            </a>
            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex gap-2">
              <Link
                to={firebaseUser ? '/dashboard' : '/login'}
                onClick={() => setMobileOpen(false)}
                className="flex-1 text-center py-2.5 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-sm font-semibold"
              >
                {firebaseUser ? 'Open Studio' : 'Sign In'}
              </Link>
              {!firebaseUser && (
                <Link
                  to="/signup"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center py-2.5 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 text-sm font-semibold"
                >
                  Sign Up
                </Link>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/1795445216464_0c469b6e.png"
              alt="CraftSite logo"
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
            />
            <div>
              <p className="font-display font-bold text-base text-zinc-950 dark:text-zinc-50">
                CraftSite
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Static BYOK AI website builder and slug hosting on Firebase Realtime Database.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-zinc-600 dark:text-zinc-400">
            <Link to="/discover" className="hover:text-zinc-950 dark:hover:text-zinc-50">
              Discover Sites
            </Link>
            <Link to="/pricing" className="hover:text-zinc-950 dark:hover:text-zinc-50">
              Pricing
            </Link>
            <Link to="/login" className="hover:text-zinc-950 dark:hover:text-zinc-50">
              Sign In
            </Link>
            <Link to="/signup" className="hover:text-zinc-950 dark:hover:text-zinc-50">
              Create Account
            </Link>
            <Link to="/admin/login" className="hover:text-zinc-950 dark:hover:text-zinc-50">
              Admin Login
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
