import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Mail,
  QrCode,
  RefreshCw,
  Settings,
  Share2,
  X,
} from 'lucide-react';
import type { ProjectFile, ProjectSummary, PublishedSiteRecord } from '../../types/craftsite';
import { checkSlugAvailability, publishProject } from '../../services/firebase/rtdbService';
import { normalizeSlug } from '../../utils/pathValidation';
import {
  buildPostPublishPreviewDoc,
  buildPublishedSharePayload,
  copyTextReliable,
} from '../../utils/publishShare';
import { generateQrCodeSvg } from '../../utils/qrCode';
import { useAuth } from '../../contexts/AuthContext';
import {
  playCompletionChime,
  triggerDevicePushNotification,
  unlockAudioForNotifications,
} from '../../utils/sound';

interface PublishModalProps {
  open: boolean;
  onClose: () => void;
  uid: string;
  actorUid?: string;
  canPublish?: boolean;
  ownerName: string;
  project: ProjectSummary;
  files: ProjectFile[];
  onPublished: (record: PublishedSiteRecord) => void;
}

function formatSnapshotBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PublishModal({
  open,
  onClose,
  uid,
  actorUid,
  canPublish = true,
  ownerName,
  project,
  files,
  onPublished,
}: PublishModalProps) {
  const { profile } = useAuth();
  const [slugInput, setSlugInput] = useState(
    project.publishedSlug || normalizeSlug(project.name)
  );
  const [siteTitle, setSiteTitle] = useState(
    project.settings?.websiteTitle || project.name
  );
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<{
    available: boolean;
    normalized: string;
    reason?: string;
  } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishResult, setPublishResult] = useState<{
    record: PublishedSiteRecord;
    isFirstPublish: boolean;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'url' | 'markdown' | 'embed' | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [qrSvg, setQrSvg] = useState<string>('');

  const prevOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;
    setSlugInput(project.publishedSlug || normalizeSlug(project.name));
    setSiteTitle(project.settings?.websiteTitle || project.name);
    setError(null);
    setPublishResult(null);
    setCopiedField(null);
    setShareOpen(false);
    setQrSvg('');
  }, [open, project]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(async () => {
      if (!slugInput.trim()) {
        setAvailability(null);
        return;
      }
      setChecking(true);
      try {
        const res = await checkSlugAvailability(slugInput, project.id);
        setAvailability(res);
      } catch (err) {
        setAvailability({
          available: false,
          normalized: normalizeSlug(slugInput),
          reason: err instanceof Error ? err.message : 'Unable to verify slug.',
        });
      } finally {
        setChecking(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [slugInput, open, project.id]);

  const publishedUrl = publishResult
    ? `${window.location.origin}/${publishResult.record.slug}`
    : '';

  const sharePayload = useMemo(
    () =>
      publishResult
        ? buildPublishedSharePayload({
            url: publishedUrl,
            siteTitle: publishResult.record.siteTitle,
            projectName: project.name,
          })
        : null,
    [publishResult, publishedUrl, project.name]
  );

  const snapshotPreviewDoc = useMemo(
    () => (publishResult ? buildPostPublishPreviewDoc(publishResult.record) : ''),
    [publishResult]
  );

  useEffect(() => {
    if (!publishedUrl) {
      setQrSvg('');
      return;
    }
    let active = true;
    generateQrCodeSvg(publishedUrl, { width: 152 })
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {
        if (active) setQrSvg('');
      });
    return () => {
      active = false;
    };
  }, [publishedUrl]);

  const handleDownloadQrSvg = () => {
    if (!qrSvg || !publishResult) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${publishResult.record.slug}-qr.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  if (!open) return null;

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioForNotifications();
    setError(null);
    setPublishing(true);
    try {
      const result = await publishProject({
        uid: project.ownerUid || uid,
        actorUid: actorUid || uid,
        ownerName,
        project,
        files,
        rawSlug: slugInput,
        siteTitle,
      });
      setPublishResult(result);
      onPublished(result.record);
      void playCompletionChime({
        enabled: profile?.preferences?.soundEnabled !== false,
        volume: profile?.preferences?.soundVolume ?? 0.7,
        preset: profile?.preferences?.soundPreset || 'fanfare_high',
        highVolume: profile?.preferences?.soundHighVolume ?? true,
      });
      void triggerDevicePushNotification({
        enabled: Boolean(profile?.preferences?.browserNotifications),
        title: `${result.record.siteTitle} Published`,
        body: `Live at /${result.record.slug}`,
        url: `/${result.record.slug}`,
        tag: `craftsite-pub-${result.record.slug}-${result.record.updatedAt}`,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Publishing failed. Your previous live snapshot remains unchanged.'
      );
    } finally {
      setPublishing(false);
    }
  };

  const triggerCopy = async (field: 'url' | 'markdown' | 'embed', text: string) => {
    setShareFeedback(null);
    const ok = await copyTextReliable(text);
    if (ok) {
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2400);
    } else {
      setShareFeedback('Clipboard access was blocked by the browser — select the URL field above and press Ctrl/Cmd+C.');
    }
  };

  const handleShare = async () => {
    if (!publishedUrl || !publishResult) return;
    setShareFeedback(null);
    setShareOpen((prev) => !prev);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: publishResult.record.siteTitle,
          text: `Check out "${publishResult.record.siteTitle}" built with CraftSite:`,
          url: publishedUrl,
        });
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setShareFeedback('Native share is unavailable here — use the Share & Embed options below.');
        }
      }
    }
  };

  const liveUrlPreview = `${window.location.origin}/${availability?.normalized || normalizeSlug(slugInput)}`;
  const watermarkEnabled = project.settings?.watermark?.enabled ?? true;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="max-w-xl w-full max-h-[90vh] overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {publishResult ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Globe className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <div>
              <h2 id="publish-modal-title" className="font-display text-lg font-bold tracking-tight">
                {publishResult
                  ? 'Published Successfully'
                  : project.publishedSlug
                    ? 'Republish Website'
                    : 'Publish Website'}
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {publishResult
                  ? publishResult.isFirstPublish
                    ? 'Your website is now live and publicly accessible on CraftSite hosting.'
                    : 'Your updated website snapshot is now live at your public URL.'
                  : 'Deploy a public snapshot on CraftSite static hosting'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close publish modal"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {publishResult && sharePayload ? (
          <div className="space-y-4">
            {/* Live Snapshot Miniature Preview */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50 dark:bg-zinc-900">
              <div className="px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-[11px] text-zinc-500">
                <span className="font-mono truncate">/{publishResult.record.slug}</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  Live Snapshot · {publishResult.record.fileCount} files
                </span>
              </div>
              <div className="relative h-44 bg-white overflow-hidden">
                <iframe
                  title={`Live snapshot preview of ${publishResult.record.siteTitle}`}
                  srcDoc={snapshotPreviewDoc}
                  sandbox="allow-scripts"
                  className="w-[200%] h-[200%] origin-top-left scale-50 border-0 pointer-events-none"
                />
              </div>
            </div>

            {/* Public URL Bar with Copy */}
            <div className="space-y-1.5">
              <label
                htmlFor="published-live-url"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
              >
                Live URL
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  id="published-live-url"
                  type="text"
                  readOnly
                  value={publishedUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono text-xs text-zinc-950 dark:text-zinc-50 select-all"
                />
                <button
                  type="button"
                  onClick={() => triggerCopy('url', publishedUrl)}
                  className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap shrink-0 transition-colors"
                >
                  {copiedField === 'url' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Primary Actions: Open, Copy, Share */}
            <div className="grid grid-cols-3 gap-2">
              <a
                href={`/${publishResult.record.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 whitespace-nowrap transition-opacity"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Open Website</span>
              </a>

              <button
                type="button"
                onClick={() => triggerCopy('url', publishedUrl)}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap transition-colors"
              >
                {copiedField === 'url' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Copied URL</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>

              <button
                type="button"
                aria-expanded={shareOpen}
                onClick={handleShare}
                className={`inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap transition-colors ${
                  shareOpen
                    ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                    : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Share</span>
              </button>
            </div>

            {shareFeedback && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg px-3 py-2">
                {shareFeedback}
              </p>
            )}

            {/* Expandable Share & Embed Drawer */}
            {shareOpen && (
              <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-semibold">Share &amp; Embed Options</p>
                  <button
                    type="button"
                    onClick={() => setShareOpen(false)}
                    className="text-[11px] text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
                  >
                    Hide
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <a
                    href={sharePayload.socialLinks.x}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                  >
                    Share on X
                  </a>
                  <a
                    href={sharePayload.socialLinks.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                  >
                    LinkedIn
                  </a>
                  <a
                    href={sharePayload.socialLinks.whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                  >
                    WhatsApp
                  </a>
                  <a
                    href={sharePayload.socialLinks.email}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Email</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => triggerCopy('markdown', sharePayload.markdownLink)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    {copiedField === 'markdown' ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedField === 'markdown' ? 'Copied Markdown' : 'Copy Markdown Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerCopy('embed', sharePayload.embedHtml)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    {copiedField === 'embed' ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Code2 className="w-3 h-3" />
                    )}
                    <span>{copiedField === 'embed' ? 'Copied Embed Code' : 'Copy HTML Embed'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Dynamic Mobile QR Code & View Site Analytics Card */}
            <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex flex-col sm:flex-row items-center gap-4">
              <div className="shrink-0 bg-white p-2 rounded-lg border border-zinc-200 flex items-center justify-center w-[152px] h-[152px]">
                {qrSvg ? (
                  <div
                    aria-label={`QR code for ${publishedUrl}`}
                    className="w-full h-full [&>svg]:w-full [&>svg]:h-full"
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                ) : (
                  <QrCode className="w-8 h-8 text-zinc-400" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2.5 text-xs text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-1.5 font-semibold">
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Scan to Open on Mobile</span>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Point any phone camera at this QR code to open <span className="font-mono">{publishedUrl}</span> directly on a mobile device.
                </p>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!qrSvg}
                    onClick={handleDownloadQrSvg}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download QR (SVG)</span>
                  </button>
                  <Link
                    to={`/projects/${project.id}/analytics`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-semibold hover:opacity-90"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>View Site Analytics</span>
                  </Link>
                </div>
              </div>
            </div>

            {/* Deployment Details */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
              <div>
                <p className="text-zinc-500">Website Title</p>
                <p className="font-semibold mt-0.5 truncate" title={publishResult.record.siteTitle}>
                  {publishResult.record.siteTitle}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Bundle</p>
                <p className="font-mono mt-0.5 tabular-nums">
                  {publishResult.record.fileCount} files ·{' '}
                  {formatSnapshotBytes(publishResult.record.totalEncodedBytes)}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Watermark</p>
                <p className="font-semibold mt-0.5">
                  {publishResult.record.watermarkEnabled ? 'Enabled' : 'Disabled'}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Published At</p>
                <p className="font-mono mt-0.5 tabular-nums">
                  {new Date(publishResult.record.updatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            </div>

            {/* Other Useful Post-Publish Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPublishResult(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Edit Slug / Republish</span>
                </button>
                <Link
                  to={`/projects/${project.id}/settings`}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Site &amp; Watermark Settings</span>
                </Link>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePublish} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 space-y-1"
              >
                <p className="font-semibold">Publishing Failed</p>
                <p>{error}</p>
              </div>
            )}

            <div>
              <label htmlFor="pub-title" className="block text-xs font-medium mb-1.5">
                Public site title
              </label>
              <input
                id="pub-title"
                type="text"
                value={siteTitle}
                onChange={(e) => setSiteTitle(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              />
            </div>

            <div>
              <label htmlFor="pub-slug" className="block text-xs font-medium mb-1.5">
                Unique URL slug
              </label>
              <input
                id="pub-slug"
                type="text"
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value)}
                placeholder="my-portfolio"
                required
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm font-mono"
              />
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="font-mono text-zinc-500 truncate max-w-[65%]">
                  {liveUrlPreview}
                </span>
                <span
                  className={
                    checking
                      ? 'text-zinc-500'
                      : availability?.available
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : 'text-red-600 dark:text-red-400 font-medium'
                  }
                >
                  {checking
                    ? 'Checking…'
                    : availability?.available
                      ? 'Available'
                      : availability?.reason || 'Unavailable'}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed space-y-1">
              <p>
                Watermark configuration for this project:{' '}
                <strong className="text-zinc-950 dark:text-zinc-50">
                  {watermarkEnabled ? 'Enabled' : 'Disabled (CraftSite branding removed)'}
                </strong>
                . Configure anytime in Project Settings.
              </p>
              <p>
                Published HTML, CSS, JavaScript, and assets are publicly readable at this slug. Your private workspace and API keys are never exposed.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={publishing || checking || !availability?.available || !canPublish}
                className="px-5 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-50"
              >
                {publishing
                  ? 'Publishing…'
                  : error
                    ? 'Retry Publish'
                    : project.publishedSlug
                      ? 'Confirm & Republish'
                      : 'Confirm & Publish'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

