import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, ref } from 'firebase/database';
import { ExternalLink, Globe, Maximize2, Search, X } from 'lucide-react';
import { db } from '../config/firebase';
import { AppShell } from '../layouts/AppShell';
import { PublicLayout } from '../layouts/PublicLayout';
import { useAuth } from '../contexts/AuthContext';
import { getPublishedSiteBySlug } from '../services/firebase/rtdbService';
import { searchPublishedSiteSlugs } from '../utils/integrationHelpers';
import {
  bundlePageToSrcDoc,
  resolveRelativeAssetPath,
} from '../utils/previewBundler';
import type { PublishedSiteRecord } from '../types/craftsite';

export function DiscoverPage() {
  const { firebaseUser } = useAuth();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allSites, setAllSites] = useState<Record<string, Partial<PublishedSiteRecord>>>({});
  const [viewerSlug, setViewerSlug] = useState<string | null>(null);
  const [viewerSite, setViewerSite] = useState<PublishedSiteRecord | null>(null);
  const [viewerPage, setViewerPage] = useState('index.html');
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    get(ref(db, 'publishedSites'))
      .then((snap) => {
        if (!snap.exists()) {
          setAllSites({});
          return;
        }
        const raw = snap.val() as Record<string, Partial<PublishedSiteRecord>>;
        // Keep only public non-sensitive fields from non-disabled sites
        const sanitized: Record<string, Partial<PublishedSiteRecord>> = {};
        for (const [k, v] of Object.entries(raw)) {
          if (v && v.status !== 'disabled') {
            sanitized[k] = {
              slug: v.slug || k,
              siteTitle: v.siteTitle || v.slug || k,
              ownerName: v.ownerName || 'CraftSite Creator',
              status: v.status || 'active',
              publishedAt: v.publishedAt,
              updatedAt: v.updatedAt,
            };
          }
        }
        setAllSites(sanitized);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load published sites directory.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!viewerSlug) {
      setViewerSite(null);
      setViewerError(null);
      setViewerLoading(false);
      setViewerPage('index.html');
      return;
    }
    let active = true;
    setViewerLoading(true);
    setViewerError(null);
    setViewerSite(null);
    setViewerPage('index.html');
    getPublishedSiteBySlug(viewerSlug)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setViewerError(`Published site "/${viewerSlug}" was not found.`);
        } else if (res.status === 'disabled') {
          setViewerError(res.disabledReason || `/${viewerSlug} is currently disabled.`);
        } else {
          setViewerSite(res);
        }
      })
      .catch((err) => {
        if (!active) return;
        setViewerError(err instanceof Error ? err.message : 'Unable to load published site.');
      })
      .finally(() => {
        if (active) setViewerLoading(false);
      });
    return () => {
      active = false;
    };
  }, [viewerSlug]);

  useEffect(() => {
    if (!viewerSlug) return;
    const onMessage = (ev: MessageEvent) => {
      if (
        (ev.data?.type === 'craftsite-published-nav' ||
          ev.data?.type === 'craftsite-preview-nav') &&
        ev.data?.href
      ) {
        const nextPath = resolveRelativeAssetPath(
          ev.data.currentPath || viewerPage || 'index.html',
          ev.data.href
        );
        setViewerPage(nextPath || 'index.html');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [viewerSlug, viewerPage]);

  const viewerBundled = useMemo(() => {
    if (!viewerSite || viewerSite.status === 'disabled' || !viewerSlug) return null;
    const filesList = Object.values(viewerSite.files || {});
    return bundlePageToSrcDoc(filesList, viewerPage, {
      slugPrefix: viewerSlug,
      messageChannel: 'craftsite-published-nav',
    });
  }, [viewerSite, viewerPage, viewerSlug]);

  const results = useMemo(() => {
    if (!query.trim()) {
      return Object.values(allSites)
        .filter((s) => s.status !== 'disabled' && s.slug)
        .sort((a, b) => Number(b.updatedAt || b.publishedAt || 0) - Number(a.updatedAt || a.publishedAt || 0))
        .slice(0, 24)
        .map((s) => ({
          slug: String(s.slug),
          siteTitle: String(s.siteTitle || s.slug),
          ownerName: String(s.ownerName || 'CraftSite Creator'),
          updatedAt: Number(s.updatedAt || s.publishedAt || 0),
          exactMatch: false,
        }));
    }
    return searchPublishedSiteSlugs(allSites, query);
  }, [allSites, query]);

  const mainContent = (
    <>
      <div className="max-w-4xl space-y-6">
        {!firebaseUser && (
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight">
                Discover Published Websites
              </h1>
              <p className="text-xs text-zinc-500 mt-1">
                Search publicly published CraftSite slugs. Private drafts and disabled pages are excluded.
              </p>
            </div>
            <Link
              to="/signup"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
            >
              <span>Create Website</span>
            </Link>
          </div>
        )}
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search publicly published websites by slug or title (e.g. myportfolio)…"
            aria-label="Search published website slugs"
            className="w-full h-11 pl-10 pr-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {error && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-28 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 animate-pulse"
              />
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="p-10 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center space-y-2">
            <p className="font-display font-semibold">No matching published websites</p>
            <p className="text-xs text-zinc-500">
              {query.trim()
                ? `No active published site matched "${query.trim()}". Draft, private, and disabled websites are excluded.`
                : 'No websites have been published yet.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((hit) => (
              <article
                key={hit.slug}
                className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold truncate">{hit.siteTitle}</h2>
                    {hit.exactMatch && (
                      <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-semibold">
                        Exact Match
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-xs text-blue-600 dark:text-blue-400 mt-1">
                    /{hit.slug}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-2">
                    By {hit.ownerName}
                    {hit.updatedAt ? ` · Updated ${new Date(hit.updatedAt).toLocaleDateString()}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setViewerSlug(hit.slug)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Visit Full Screen</span>
                  </button>
                  <a
                    href={`/${hit.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>New Tab</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {viewerSlug && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Published site ${viewerSlug}`}
          className="fixed inset-0 z-50 bg-white dark:bg-zinc-950 flex flex-col"
        >
          <div className="h-10 px-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setViewerSlug(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <X className="w-3.5 h-3.5" />
                <span>Back to CraftSite</span>
              </button>
              <span className="font-mono text-zinc-500 truncate">
                /{viewerSlug}{viewerPage && viewerPage !== 'index.html' ? `/${viewerPage}` : ''}
              </span>
            </div>
            <a
              href={`/${viewerSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium hover:underline"
            >
              <span>Open Directly</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          {viewerLoading ? (
            <div className="flex-1 flex items-center justify-center bg-white dark:bg-zinc-950 text-sm text-zinc-500">
              Loading /{viewerSlug}…
            </div>
          ) : viewerError ? (
            <div className="flex-1 flex items-center justify-center p-6 bg-white dark:bg-zinc-950">
              <div className="max-w-md w-full rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 space-y-3 text-xs">
                <p className="font-display text-base font-bold">Unable to display /{viewerSlug}</p>
                <p className="text-zinc-600 dark:text-zinc-400">{viewerError}</p>
                <button
                  type="button"
                  onClick={() => setViewerSlug(null)}
                  className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                >
                  Back to Discover
                </button>
              </div>
            </div>
          ) : (
            <iframe
              key={`${viewerSlug}-${viewerPage}`}
              title={`Published site /${viewerSlug}`}
              srcDoc={viewerBundled?.html || ''}
              className="flex-1 w-full border-0 bg-white"
              sandbox="allow-scripts allow-forms allow-modals allow-popups"
            />
          )}
        </div>
      )}
    </>
  );

  if (!firebaseUser) {
    return (
      <PublicLayout>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">{mainContent}</div>
      </PublicLayout>
    );
  }

  return (
    <AppShell
      title="Discover Published Websites"
      breadcrumb="CraftSite / Slug Search"
      actions={
        <Link
          to="/projects/new"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
        >
          <span>Create Website</span>
        </Link>
      }
    >
      {mainContent}
    </AppShell>
  );
}
