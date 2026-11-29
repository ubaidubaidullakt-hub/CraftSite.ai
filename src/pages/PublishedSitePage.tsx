import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  getPublishedSiteBySlug,
  recordPublishedSiteVisit,
} from '../services/firebase/rtdbService';
import type { PublishedSiteRecord } from '../types/craftsite';
import {
  bundlePageToSrcDoc,
  resolveRelativeAssetPath,
} from '../utils/previewBundler';

function detectDeviceType(): 'desktop' | 'mobile' | 'tablet' {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 640) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

export function PublishedSitePage() {
  const params = useParams();
  const siteSlug = (params.siteSlug || '').toLowerCase();
  const pagePath = params['*'] || params.pagePath || '';
  const navigate = useNavigate();

  const [site, setSite] = useState<PublishedSiteRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastRecordedKeyRef = useRef<string>('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    getPublishedSiteBySlug(siteSlug)
      .then((res) => {
        if (!active) return;
        setSite(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load published website.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [siteSlug]);

  useEffect(() => {
    if (!site || site.status === 'disabled') return;
    const normalizedPage = pagePath.trim() || 'index.html';
    const dedupKey = `${site.projectId}:${site.slug}:${normalizedPage}`;
    if (lastRecordedKeyRef.current === dedupKey) return;
    lastRecordedKeyRef.current = dedupKey;

    let referrerHost = 'Direct';
    try {
      if (typeof document !== 'undefined' && document.referrer) {
        referrerHost = new URL(document.referrer).hostname || 'Direct';
      }
    } catch {
      referrerHost = 'Direct';
    }

    void recordPublishedSiteVisit({
      projectId: site.projectId,
      slug: site.slug,
      pagePath: normalizedPage,
      referrerHost,
      deviceType: detectDeviceType(),
    });
  }, [site, pagePath]);

  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (ev.data?.type === 'craftsite-published-nav' && ev.data?.href) {
        const resolved = resolveRelativeAssetPath(
          ev.data.currentPath || 'index.html',
          ev.data.href
        );
        const cleanPage = resolved === 'index.html' ? '' : resolved;
        navigate(cleanPage ? `/${siteSlug}/${cleanPage}` : `/${siteSlug}`);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [navigate, siteSlug]);

  const bundled = useMemo(() => {
    if (!site || site.status === 'disabled') return null;
    const filesList = Object.values(site.files || {});
    return bundlePageToSrcDoc(filesList, pagePath, {
      slugPrefix: siteSlug,
      messageChannel: 'craftsite-published-nav',
    });
  }, [site, pagePath, siteSlug]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50">
        <p className="text-sm text-zinc-500">Loading /{siteSlug}…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 p-6">
        <div className="max-w-md w-full rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 space-y-3">
          <h1 className="font-display text-xl font-bold">Unable to load site</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{error}</p>
          <Link to="/" className="inline-block text-xs font-semibold text-blue-600 hover:underline">
            CraftSite Home
          </Link>
        </div>
      </div>
    );
  }

  if (!site) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 p-6">
        <div className="max-w-md w-full rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 space-y-3">
          <p className="text-xs font-mono text-zinc-500">404</p>
          <h1 className="font-display text-xl font-bold">Site not found</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No published website exists at "/{siteSlug}".
          </p>
          <Link
            to="/"
            className="inline-block px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
          >
            Go to CraftSite
          </Link>
        </div>
      </div>
    );
  }

  if (site.status === 'disabled') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 p-6">
        <div className="max-w-md w-full rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 space-y-3">
          <p className="text-xs font-mono text-amber-600">Site Suspended</p>
          <h1 className="font-display text-xl font-bold">/{site.slug} is currently disabled</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {site.disabledReason || 'This published site was disabled by a CraftSite administrator.'}
          </p>
          <Link to="/" className="inline-block text-xs font-semibold text-blue-600 hover:underline">
            Return to CraftSite
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen overflow-hidden bg-white">
      <iframe
        title={site.siteTitle || site.slug}
        srcDoc={bundled?.html || ''}
        sandbox="allow-scripts allow-forms allow-modals allow-popups"
        className="w-full h-full border-0"
      />
    </div>
  );
}
