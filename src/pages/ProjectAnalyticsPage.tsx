import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BarChart3,
  Clock,
  ExternalLink,
  Globe,
  Monitor,
  RefreshCw,
  Settings,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  getProjectSiteAnalytics,
  getProjectSummary,
} from '../services/firebase/rtdbService';
import type { ProjectSummary, SiteAnalyticsSummary } from '../types/craftsite';

export function ProjectAnalyticsPage() {
  const { projectId = '' } = useParams();
  const { firebaseUser } = useAuth();
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [summary, setSummary] = useState<SiteAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = async () => {
    if (!firebaseUser || !projectId) return;
    setLoading(true);
    setError(null);
    try {
      const [proj, stats] = await Promise.all([
        getProjectSummary(firebaseUser.uid, projectId),
        getProjectSiteAnalytics(projectId),
      ]);
      if (!proj) {
        setError('Project not found or you do not have access to view its analytics.');
        setLoading(false);
        return;
      }
      setProject(proj);
      setSummary(stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load site analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, [firebaseUser?.uid, projectId]);

  if (loading) {
    return (
      <AppShell title="Site Analytics" breadcrumb="Projects / Analytics">
        <p className="text-xs text-zinc-500">Loading published site analytics…</p>
      </AppShell>
    );
  }

  if (error || !project || !summary) {
    return (
      <AppShell title="Site Analytics" breadcrumb="Projects / Error">
        <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 max-w-md space-y-3">
          <p className="text-sm font-semibold">{error || 'Analytics unavailable.'}</p>
          <Link
            to="/projects"
            className="inline-block px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
          >
            Back to Projects
          </Link>
        </div>
      </AppShell>
    );
  }

  const maxDaily = Math.max(1, ...summary.dailyCounts.map((d) => d.views));

  return (
    <AppShell
      title={`${project.name} — Site Analytics`}
      breadcrumb="Projects / Analytics"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <Link
            to={`/projects/${project.id}/settings`}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </Link>
          {project.publishedSlug && (
            <a
              href={`/${project.publishedSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Live Site</span>
            </a>
          )}
        </div>
      }
    >
      <div className="max-w-5xl space-y-6">
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 shrink-0" />
            <span>
              Public Endpoint:{' '}
              {project.publishedSlug ? (
                <a
                  href={`/${project.publishedSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {window.location.origin}/{project.publishedSlug}
                </a>
              ) : (
                <span className="font-mono text-zinc-500">Not published yet</span>
              )}
            </span>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Real recorded traffic · zero simulated metrics
          </span>
        </div>

        {/* Summary KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-1">
            <p className="text-xs text-zinc-500 flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Total Page Views</span>
            </p>
            <p className="font-display text-2xl font-bold tabular-nums">
              {summary.totalViews.toLocaleString()}
            </p>
          </div>
          <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-1">
            <p className="text-xs text-zinc-500">Last 24 Hours</p>
            <p className="font-display text-2xl font-bold tabular-nums">
              {summary.last24HoursViews.toLocaleString()}
            </p>
          </div>
          <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-1">
            <p className="text-xs text-zinc-500">Last 7 Days</p>
            <p className="font-display text-2xl font-bold tabular-nums">
              {summary.last7DaysViews.toLocaleString()}
            </p>
          </div>
          <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-1">
            <p className="text-xs text-zinc-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>Last Visit</span>
            </p>
            <p className="font-mono text-xs font-semibold pt-1.5">
              {summary.lastVisitedAt
                ? new Date(summary.lastVisitedAt).toLocaleString()
                : 'No visits yet'}
            </p>
          </div>
        </div>

        {summary.totalViews === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center space-y-3 text-xs">
            <p className="font-semibold text-sm">No recorded visits yet</p>
            <p className="text-zinc-500 max-w-md mx-auto leading-relaxed">
              Visits are tracked automatically whenever anyone opens your published URL on desktop or mobile (or scans your site&apos;s QR code).
            </p>
            {project.publishedSlug && (
              <a
                href={`/${project.publishedSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open /{project.publishedSlug} to Record First Visit</span>
              </a>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
            {/* 7-Day Traffic Bar Chart */}
            <section className="lg:col-span-2 p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-4">
              <h2 className="font-display text-sm font-bold">7-Day Daily Traffic</h2>
              <div className="grid grid-cols-7 gap-2 items-end h-40 pt-4">
                {summary.dailyCounts.map((day) => {
                  const pct = Math.round((day.views / maxDaily) * 100);
                  return (
                    <div
                      key={day.date}
                      className="flex flex-col items-center justify-end h-full gap-1.5"
                    >
                      <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                        {day.views}
                      </span>
                      <div className="w-full max-w-[36px] bg-zinc-100 dark:bg-zinc-900 rounded-t-md h-24 flex items-end overflow-hidden">
                        <div
                          style={{ height: `${Math.max(day.views > 0 ? 12 : 0, pct)}%` }}
                          className="w-full bg-zinc-950 dark:bg-white rounded-t-md transition-all"
                        />
                      </div>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {day.date.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Device Breakdown */}
            <section className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-4">
              <h2 className="font-display text-sm font-bold">Devices</h2>
              <div className="space-y-3">
                {[
                  { label: 'Desktop', count: summary.devices.desktop, Icon: Monitor },
                  { label: 'Mobile', count: summary.devices.mobile, Icon: Smartphone },
                  { label: 'Tablet', count: summary.devices.tablet, Icon: Tablet },
                ].map(({ label, count, Icon }) => {
                  const pct = summary.totalViews
                    ? Math.round((count / summary.totalViews) * 100)
                    : 0;
                  return (
                    <div key={label} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Icon className="w-3.5 h-3.5 text-zinc-500" />
                          <span>{label}</span>
                        </span>
                        <span className="font-mono tabular-nums text-zinc-500">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full bg-zinc-950 dark:bg-white rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Top Pages */}
            <section className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-3">
              <h2 className="font-display text-sm font-bold">Top Pages</h2>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {summary.topPages.map((p) => (
                  <div
                    key={p.path}
                    className="py-2 flex items-center justify-between gap-3"
                  >
                    <span className="font-mono truncate">/{p.path}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {p.views}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Top Referrers */}
            <section className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-3">
              <h2 className="font-display text-sm font-bold">Referrers</h2>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {summary.topReferrers.map((r) => (
                  <div
                    key={r.host}
                    className="py-2 flex items-center justify-between gap-3"
                  >
                    <span className="font-mono truncate">{r.host}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {r.views}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Recent Visits */}
            <section className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-3">
              <h2 className="font-display text-sm font-bold">Recent Visits</h2>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800 max-h-56 overflow-y-auto">
                {summary.recentEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-mono truncate">
                      /{ev.pagePath} · {ev.deviceType}
                    </span>
                    <span className="font-mono text-zinc-500 shrink-0 tabular-nums">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}
