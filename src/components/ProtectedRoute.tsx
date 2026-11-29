import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import type { AdminPermissionKey } from '../types/craftsite';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { firebaseUser, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50">
        <div className="text-sm font-medium text-zinc-500">Loading CraftSite workspace…</div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <Navigate
        to="/login"
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  return <>{children}</>;
}

export function AdminRoute({
  children,
  permission,
}: {
  children: React.ReactNode;
  permission?: AdminPermissionKey;
}) {
  const { firebaseUser, isAdmin, hasAdminPermission, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50">
        <div className="text-sm font-medium text-zinc-500">Verifying administrator access…</div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/admin/login" replace />;
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 p-6">
        <div className="max-w-md w-full border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-3">
          <h1 className="font-display text-lg font-bold">Administrator Access Required</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            This account does not have an active administrator record in Firebase RTDB.
          </p>
          <a
            href="/dashboard"
            className="inline-block px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
          >
            Return to Dashboard
          </a>
        </div>
      </div>
    );
  }

  if (permission && !hasAdminPermission(permission)) {
    return (
      <div className="p-8 border border-zinc-200 dark:border-zinc-800 rounded-xl">
        <h2 className="font-display text-lg font-bold">Permission Restricted</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
          Your administrator role does not include the "{permission}" permission.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
