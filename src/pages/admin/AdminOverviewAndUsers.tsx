import { useEffect, useMemo, useState } from 'react';
import { AdminShell } from '../../layouts/AdminShell';
import { useAuth } from '../../contexts/AuthContext';
import {
  ALL_ADMIN_PERMISSIONS,
  EMPTY_ADMIN_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
} from '../../constants/plans';
import {
  grantOrUpdateAdmin,
  grantOrUpdateSubscription,
  isSubscriptionPremiumActive,
  listAdministrators,
  listAllPublishedSites,
  listAllSubscriptions,
  listAllUserProjectsForAdmin,
  listAllUsers,
  listAuditLogs,
  revokeAdmin,
  revokeSubscription,
  setUserSuspension,
} from '../../services/firebase/rtdbService';
import { formatBytes } from '../../utils/quotaEngine';
import type {
  AdminPermissions,
  AdminRecord,
  AuditLogEntry,
  ProjectSummary,
  PublishedSiteRecord,
  UserProfile,
  UserSubscription,
} from '../../types/craftsite';

export function AdminOverviewPage({ analyticsView = false }: { analyticsView?: boolean }) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [subs, setSubs] = useState<Record<string, UserSubscription>>({});
  const [projectsMap, setProjectsMap] = useState<
    Record<string, Record<string, ProjectSummary>>
  >({});
  const [sites, setSites] = useState<PublishedSiteRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      listAllUsers().catch(() => []),
      listAllSubscriptions().catch(() => ({})),
      listAllUserProjectsForAdmin().catch(() => ({})),
      listAllPublishedSites().catch(() => []),
      listAuditLogs(25).catch(() => []),
    ])
      .then(([u, s, p, st, l]) => {
        setUsers(u);
        setSubs(s);
        setProjectsMap(p);
        setSites(st);
        setLogs(l);
      })
      .finally(() => setLoading(false));
  }, []);

  const allProjects = useMemo(() => {
    const out: ProjectSummary[] = [];
    for (const userBucket of Object.values(projectsMap)) {
      for (const proj of Object.values(userBucket || {})) {
        out.push(proj);
      }
    }
    return out;
  }, [projectsMap]);

  const premiumCount = users.filter((u) =>
    isSubscriptionPremiumActive(subs[u.uid] || null)
  ).length;
  const freeCount = Math.max(0, users.length - premiumCount);
  const totalStorage = allProjects.reduce(
    (sum, p) => sum + (p.totalEncodedBytes || 0),
    0
  );

  return (
    <AdminShell title={analyticsView ? 'Platform Analytics' : 'Admin Overview'}>
      {loading ? (
        <p className="text-sm text-zinc-500">Loading platform metrics from RTDB…</p>
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">Total Users</p>
              <p className="font-display text-2xl font-bold mt-1 tabular-nums">
                {users.length}
              </p>
              <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                {freeCount} Free · {premiumCount} Premium
              </p>
            </div>
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">Active Projects</p>
              <p className="font-display text-2xl font-bold mt-1 tabular-nums">
                {allProjects.length}
              </p>
              <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                {formatBytes(totalStorage)} stored in RTDB
              </p>
            </div>
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">Published Websites</p>
              <p className="font-display text-2xl font-bold mt-1 tabular-nums">
                {sites.length}
              </p>
              <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                {sites.filter((s) => s.status === 'active').length} active ·{' '}
                {sites.filter((s) => s.status === 'disabled').length} disabled
              </p>
            </div>
          </div>

          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              <h2 className="font-display text-sm font-semibold">
                Recent Audit & Activity Events
              </h2>
            </div>
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {logs.length === 0 ? (
                <p className="p-5 text-xs text-zinc-500">No audit records yet.</p>
              ) : (
                logs.slice(0, 10).map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold">{log.action}</span>
                      <span className="text-zinc-500 ml-2">{log.details}</span>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums shrink-0">
                      {log.actorEmail} · {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </AdminShell>
  );
}

export function AdminUsersPage() {
  const { firebaseUser } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [subs, setSubs] = useState<Record<string, UserSubscription>>({});
  const [projectsMap, setProjectsMap] = useState<
    Record<string, Record<string, ProjectSummary>>
  >({});
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [u, s, p] = await Promise.all([
        listAllUsers(),
        listAllSubscriptions(),
        listAllUserProjectsForAdmin(),
      ]);
      setUsers(u);
      setSubs(s);
      setProjectsMap(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = users.filter((u) => {
    const q = search.toLowerCase();
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q)
    );
  });

  const handleToggleSuspend = async (user: UserProfile) => {
    if (!firebaseUser) return;
    const reason = !user.suspended
      ? window.prompt('Reason for suspending user:', 'Policy violation') || 'Suspended by admin'
      : '';
    try {
      await setUserSuspension({
        targetUid: user.uid,
        suspended: !user.suspended,
        reason,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  return (
    <AdminShell title="User Management">
      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="mb-4">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search users by name, email, or UID…"
          aria-label="Search users"
          className="w-full max-w-md h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
        />
      </div>

      <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              <th className="py-3 px-4 font-semibold">User</th>
              <th className="py-3 px-4 font-semibold">Plan</th>
              <th className="py-3 px-4 font-semibold">Projects</th>
              <th className="py-3 px-4 font-semibold">Storage</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              <th className="py-3 px-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {filtered.map((u) => {
              const userProjs = Object.values(projectsMap[u.uid] || {});
              const storage = userProjs.reduce(
                (acc, p) => acc + (p.totalEncodedBytes || 0),
                0
              );
              const prem = isSubscriptionPremiumActive(subs[u.uid] || null);
              return (
                <tr key={u.uid}>
                  <td className="py-3 px-4">
                    <p className="font-semibold">{u.name}</p>
                    <p className="text-zinc-500 font-mono">{u.email}</p>
                  </td>
                  <td className="py-3 px-4 font-mono">
                    {prem ? 'PREMIUM' : 'FREE'}
                  </td>
                  <td className="py-3 px-4 tabular-nums">{userProjs.length}</td>
                  <td className="py-3 px-4 tabular-nums">{formatBytes(storage)}</td>
                  <td className="py-3 px-4">
                    {u.suspended ? (
                      <span className="text-red-600 font-semibold">Suspended</span>
                    ) : (
                      <span className="text-emerald-600 font-semibold">Active</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleSuspend(u)}
                      className="px-3 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      {u.suspended ? 'Restore' : 'Suspend'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}

export function AdminAdministratorsPage() {
  const { firebaseUser } = useAuth();
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [selectedUid, setSelectedUid] = useState('');
  const [role, setRole] = useState<'admin' | 'super_admin'>('admin');
  const [perms, setPerms] = useState<AdminPermissions>({
    ...EMPTY_ADMIN_PERMISSIONS,
  });
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [a, u] = await Promise.all([listAdministrators(), listAllUsers()]);
      setAdmins(a);
      setUsers(u);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administrators.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedUid) return;
    const targetUser = users.find((u) => u.uid === selectedUid);
    if (!targetUser) return;
    setError(null);
    try {
      await grantOrUpdateAdmin({
        targetUser,
        role,
        active: true,
        permissions: role === 'super_admin' ? { ...FULL_ADMIN_PERMISSIONS } : perms,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      setSelectedUid('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to grant admin.');
    }
  };

  const handleToggleActive = async (adm: AdminRecord) => {
    if (!firebaseUser) return;
    setError(null);
    const target = users.find((u) => u.uid === adm.uid) || {
      uid: adm.uid,
      email: adm.email,
      name: adm.name,
      suspended: false,
      createdAt: adm.createdAt,
      updatedAt: Date.now(),
    };
    try {
      await grantOrUpdateAdmin({
        targetUser: target,
        role: adm.role,
        active: !adm.active,
        permissions: adm.permissions,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update administrator status.');
    }
  };

  const handleRevoke = async (adm: AdminRecord) => {
    if (!firebaseUser) return;
    if (adm.uid === firebaseUser.uid) {
      setError('You cannot revoke your own Super Admin access.');
      return;
    }
    if (!window.confirm(`Revoke administrator access for ${adm.email}?`)) return;
    setError(null);
    try {
      await revokeAdmin({
        targetUid: adm.uid,
        targetEmail: adm.email,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke administrator.');
    }
  };

  return (
    <AdminShell title="Multiple Administrators & Permissions">
      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <form
        onSubmit={handleGrant}
        className="mb-8 p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-4"
      >
        <h2 className="font-display text-sm font-semibold">
          Grant or Update Administrator Access
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="adm-user" className="block text-xs font-medium mb-1">
              Select Registered User
            </label>
            <select
              id="adm-user"
              value={selectedUid}
              onChange={(e) => setSelectedUid(e.target.value)}
              required
              className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
            >
              <option value="">Choose user…</option>
              {users.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="adm-role" className="block text-xs font-medium mb-1">
              Role
            </label>
            <select
              id="adm-role"
              value={role}
              onChange={(e) => setRole(e.target.value as 'admin' | 'super_admin')}
              className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
            >
              <option value="admin">Delegated Admin</option>
              <option value="super_admin">Super Admin (All Permissions)</option>
            </select>
          </div>
        </div>

        {role === 'admin' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {ALL_ADMIN_PERMISSIONS.map((p) => (
              <label
                key={p.key}
                className="flex items-start gap-2 p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={perms[p.key]}
                  onChange={(e) =>
                    setPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold block">{p.label}</span>
                  <span className="text-[11px] text-zinc-500">{p.description}</span>
                </span>
              </label>
            ))}
          </div>
        )}

        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
        >
          Save Administrator
        </button>
      </form>

      <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y divide-zinc-200 dark:divide-zinc-800">
        {admins.map((adm) => (
          <div
            key={adm.uid}
            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
          >
            <div>
              <p className="font-semibold">
                {adm.name} · <span className="font-mono">{adm.role}</span>{' '}
                {!adm.active && <span className="text-red-600">(Suspended)</span>}
              </p>
              <p className="text-zinc-500 font-mono">{adm.email}</p>
              <p className="text-[11px] text-zinc-500 mt-1">
                Permissions:{' '}
                {adm.role === 'super_admin'
                  ? 'All permissions'
                  : Object.entries(adm.permissions || {})
                      .filter(([, v]) => v)
                      .map(([k]) => k)
                      .join(', ') || 'None'}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleToggleActive(adm)}
                className="px-3 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                {adm.active ? 'Suspend' : 'Activate'}
              </button>
              <button
                type="button"
                onClick={() => handleRevoke(adm)}
                className="px-3 py-1.5 rounded-md border border-red-300 dark:border-red-900 text-red-600 font-semibold"
              >
                Revoke
              </button>
            </div>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}

export function AdminSubscriptionsPage() {
  const { firebaseUser } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [subs, setSubs] = useState<Record<string, UserSubscription>>({});
  const [targetUid, setTargetUid] = useState('');
  const [planId, setPlanId] = useState<'premium' | 'free'>('premium');
  const [days, setDays] = useState(30);
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [u, s] = await Promise.all([listAllUsers(), listAllSubscriptions()]);
      setUsers(u);
      setSubs(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load subscriptions.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !targetUid) return;
    setError(null);
    const expiresAt =
      planId === 'premium' ? Date.now() + days * 24 * 60 * 60 * 1000 : null;
    try {
      await grantOrUpdateSubscription({
        targetUid,
        planId,
        expiresAt,
        billingCycle: days >= 360 ? 'yearly' : 'monthly',
        notes,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      setStatus(`Subscription updated to ${planId.toUpperCase()}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update subscription.');
    }
  };

  const handleRevoke = async (uid: string) => {
    if (!firebaseUser) return;
    setError(null);
    try {
      await revokeSubscription({
        targetUid: uid,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      setStatus('Subscription revoked.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke subscription.');
    }
  };

  return (
    <AdminShell title="Manual Subscription Management">
      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {status && (
        <div className="mb-4 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs">
          {status}
        </div>
      )}

      <form
        onSubmit={handleGrant}
        className="mb-8 p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-4"
      >
        <h2 className="font-display text-sm font-semibold">
          Activate or Update User Subscription (Telegram Payment Verification)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            aria-label="Select user"
            value={targetUid}
            onChange={(e) => setTargetUid(e.target.value)}
            required
            className="sm:col-span-2 h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
          >
            <option value="">Choose user…</option>
            {users.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.name} ({u.email})
              </option>
            ))}
          </select>

          <select
            aria-label="Plan"
            value={planId}
            onChange={(e) => setPlanId(e.target.value as 'premium' | 'free')}
            className="h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
          >
            <option value="premium">Premium Plan</option>
            <option value="free">Free Plan</option>
          </select>

          <input
            type="number"
            min={1}
            max={3650}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            aria-label="Duration in days"
            placeholder="Days (e.g. 30)"
            className="h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs tabular-nums"
          />
        </div>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Verification notes (e.g. Telegram receipt ref)"
          className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
        />
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
        >
          Apply Subscription
        </button>
      </form>

      <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              <th className="py-3 px-4 font-semibold">User</th>
              <th className="py-3 px-4 font-semibold">Plan</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              <th className="py-3 px-4 font-semibold">Expiry</th>
              <th className="py-3 px-4 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {users.map((u) => {
              const s = subs[u.uid];
              const active = isSubscriptionPremiumActive(s || null);
              return (
                <tr key={u.uid}>
                  <td className="py-3 px-4">
                    <p className="font-semibold">{u.name}</p>
                    <p className="text-zinc-500 font-mono">{u.email}</p>
                  </td>
                  <td className="py-3 px-4 font-mono">
                    {active ? 'PREMIUM' : 'FREE'}
                  </td>
                  <td className="py-3 px-4">{s?.status || 'active'}</td>
                  <td className="py-3 px-4 tabular-nums">
                    {s?.expiresAt ? new Date(s.expiresAt).toLocaleDateString() : 'None'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {active && (
                      <button
                        type="button"
                        onClick={() => handleRevoke(u.uid)}
                        className="px-3 py-1.5 rounded-md border border-red-300 dark:border-red-900 text-red-600 font-semibold"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
