import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Archive,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  Share2,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  deleteProject,
  duplicateProject,
  getProjectSummary,
  listProjectFiles,
  setProjectArchiveStatus,
  updateProjectGeneralInfo,
  updateProjectSettings,
} from '../services/firebase/rtdbService';
import { exportProjectAsZip } from '../services/projects/zipService';
import { formatBytes } from '../utils/quotaEngine';
import {
  applyProjectSettingsToHtml,
  getDefaultProjectSettings,
} from '../utils/watermark';
import { PublishModal } from '../components/editor/PublishModal';
import { copyTextReliable } from '../utils/publishShare';
import type { ProjectFile, ProjectSettings, ProjectSummary } from '../types/craftsite';

export function ProjectSettingsPage() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const { firebaseUser, profile, activePlan, isPremium } = useAuth();

  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editable General fields
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');

  // Editable Website & Watermark Settings
  const [settingsDraft, setSettingsDraft] = useState<ProjectSettings>(() =>
    getDefaultProjectSettings(null)
  );
  const [savedSettingsJson, setSavedSettingsJson] = useState('');
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingWebsite, setSavingWebsite] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [watermarkSavedNotice, setWatermarkSavedNotice] = useState(false);
  const [copiedLiveUrl, setCopiedLiveUrl] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  // Modals
  const [publishOpen, setPublishOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteInput, setDeleteInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const load = async () => {
    if (!firebaseUser || !projectId) return;
    setLoading(true);
    try {
      const [proj, fileList] = await Promise.all([
        getProjectSummary(firebaseUser.uid, projectId),
        listProjectFiles(firebaseUser.uid, projectId),
      ]);
      if (!proj) {
        setError('Project not found or you do not have access to modify its settings.');
        setLoading(false);
        return;
      }
      setProject(proj);
      setFiles(fileList);
      setNameInput(proj.name);
      setDescInput(proj.description || '');
      const initialSettings = getDefaultProjectSettings(proj);
      setSettingsDraft(initialSettings);
      setSavedSettingsJson(JSON.stringify(initialSettings));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [firebaseUser?.uid, projectId]);

  const hasUnsavedWebsiteChanges =
    savedSettingsJson !== '' && JSON.stringify(settingsDraft) !== savedSettingsJson;

  // Live Watermark Preview document — never touches publishedSites
  const previewHtml = useMemo(() => {
    const sampleBase =
      files.find((f) => f.type === 'file' && f.path === 'index.html')?.content ||
      `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${settingsDraft.websiteTitle || project?.name || 'Preview'}</title></head>
<body style="margin:0;padding:28px;font-family:system-ui,sans-serif;background:${
        settingsDraft.themePreference === 'dark' ? '#09090b' : '#ffffff'
      };color:${settingsDraft.themePreference === 'dark' ? '#fafafa' : '#09090b'};min-height:190px;display:flex;flex-direction:column;justify-content:space-between;">
  <div>
    <h1 style="margin:0 0 6px;font-size:18px;">${settingsDraft.websiteTitle || project?.name || 'Website Preview'}</h1>
    <p style="margin:0;font-size:13px;opacity:0.72;">${settingsDraft.websiteDescription || 'Your custom website header, content, and footer remain completely untouched.'}</p>
  </div>
  <footer style="margin-top:28px;padding-top:12px;border-top:1px solid rgba(161,161,170,0.25);font-size:12px;opacity:0.75;">
    ${settingsDraft.customBrandingNote || `© ${new Date().getFullYear()} ${project?.name || 'Your Brand'} — User Website Footer`}
  </footer>
</body>
</html>`;

    return applyProjectSettingsToHtml(sampleBase, settingsDraft, {
      overrideTitle: settingsDraft.websiteTitle || project?.name,
      includeWatermark: settingsDraft.watermark.enabled,
    });
  }, [files, settingsDraft, project?.name]);

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !project || !nameInput.trim()) return;
    setSavingGeneral(true);
    setError(null);
    setSaveBanner(null);
    try {
      await updateProjectGeneralInfo({
        uid: firebaseUser.uid,
        projectId: project.id,
        name: nameInput,
        description: descInput,
      });
      setProject((prev) =>
        prev
          ? {
              ...prev,
              name: nameInput.trim(),
              description: descInput.trim(),
              updatedAt: Date.now(),
            }
          : prev
      );
      setSaveBanner('General project details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save general settings.');
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleSaveWebsiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !project) return;
    setSavingWebsite(true);
    setError(null);
    setSaveBanner(null);
    try {
      const saved = await updateProjectSettings({
        uid: firebaseUser.uid,
        projectId: project.id,
        settings: settingsDraft,
      });
      setSettingsDraft(saved);
      setSavedSettingsJson(JSON.stringify(saved));
      setProject((prev) => (prev ? { ...prev, settings: saved, updatedAt: saved.updatedAt } : prev));
      setWatermarkSavedNotice(true);
      setSaveBanner('Website & watermark preferences saved for this project.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save website settings.');
    } finally {
      setSavingWebsite(false);
    }
  };

  const handleDuplicate = async () => {
    if (!firebaseUser || !project) return;
    setBusyAction('duplicate');
    setError(null);
    try {
      const copy = await duplicateProject({
        uid: firebaseUser.uid,
        sourceProjectId: project.id,
        limits: activePlan.limits,
      });
      navigate(`/projects/${copy.id}/settings`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleArchiveToggle = async () => {
    if (!firebaseUser || !project) return;
    setBusyAction('archive');
    setError(null);
    const nextStatus = project.status === 'archived' ? 'active' : 'archived';
    try {
      await setProjectArchiveStatus({
        uid: firebaseUser.uid,
        projectId: project.id,
        status: nextStatus,
      });
      setProject((prev) => (prev ? { ...prev, status: nextStatus, updatedAt: Date.now() } : prev));
      setSaveBanner(
        nextStatus === 'archived' ? 'Project archived.' : 'Project restored to active.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update archive status.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportZip = async () => {
    if (!project) return;
    if (!activePlan.features.zipDownload) {
      setError(`Source ZIP export is disabled on the ${activePlan.name} plan.`);
      return;
    }
    await exportProjectAsZip(project.name, files);
  };

  const handleDeleteProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !project) return;
    if (deleteInput.trim() !== project.name.trim()) return;
    setBusyAction('delete');
    try {
      await deleteProject(firebaseUser.uid, project.id);
      navigate('/projects');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete project.');
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <AppShell title="Project Settings" breadcrumb="Projects / Settings">
        <p className="text-xs text-zinc-500">Loading project settings…</p>
      </AppShell>
    );
  }

  if (!project) {
    return (
      <AppShell title="Project Settings" breadcrumb="Projects / Error">
        <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 max-w-md space-y-3">
          <p className="text-sm font-semibold">{error || 'Project unavailable.'}</p>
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

  const publicUrl = project.publishedSlug
    ? `${window.location.origin}/${project.publishedSlug}`
    : null;

  return (
    <AppShell
      title={`${project.name} — Settings`}
      breadcrumb="Projects / Settings"
      actions={
        <div className="flex items-center gap-2">
          <Link
            to={`/editor/${project.id}`}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
          >
            Open Studio
          </Link>
          <button
            type="button"
            onClick={() => setPublishOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{project.publishedSlug ? 'Republish' : 'Publish'}</span>
          </button>
        </div>
      }
    >
      <div className="max-w-4xl space-y-6">
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        {saveBanner && (
          <div
            role="status"
            className="p-3.5 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveBanner}</span>
          </div>
        )}

        {watermarkSavedNotice && (
          <div className="p-4 rounded-xl border border-blue-300 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-zinc-800 dark:text-zinc-200">
              Your watermark settings have been saved. Publish or republish your website to apply these changes to the live version.
            </p>
            <button
              type="button"
              onClick={() => setPublishOpen(true)}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white font-semibold whitespace-nowrap shrink-0"
            >
              {project.publishedSlug ? 'Republish Now' : 'Publish Now'}
            </button>
          </div>
        )}

        {/* Section 1: General Settings */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold">General Settings</h2>
              <p className="text-xs text-zinc-500">
                Project identity, metadata, and storage overview.
              </p>
            </div>
            <span className="text-[11px] font-mono text-zinc-500">
              {project.status === 'archived' ? 'ARCHIVED' : 'ACTIVE'}
            </span>
          </div>

          <form onSubmit={handleSaveGeneral} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ps-name" className="block font-medium mb-1.5">
                  Project Name
                </label>
                <input
                  id="ps-name"
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
                />
              </div>
              <div>
                <span className="block font-medium mb-1.5">Project Identifier</span>
                <p className="h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono text-xs flex items-center text-zinc-600 dark:text-zinc-400">
                  {project.id}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="ps-desc" className="block font-medium mb-1.5">
                Project Description
              </label>
              <textarea
                id="ps-desc"
                rows={2}
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <div>
                <p className="text-zinc-500">Created Date</p>
                <p className="font-mono mt-0.5">
                  {new Date(project.createdAt).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Last Updated</p>
                <p className="font-mono mt-0.5">
                  {new Date(project.updatedAt).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Files / Folders</p>
                <p className="font-mono mt-0.5 tabular-nums">
                  {project.fileCount || 0} / {project.folderCount || 0}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">RTDB Storage</p>
                <p className="font-mono mt-0.5 tabular-nums">
                  {formatBytes(project.totalEncodedBytes || 0)}
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingGeneral}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingGeneral ? 'Saving…' : 'Save General Info'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Section 2: Website Settings & Independent Per-Project Watermark Control */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold">
                Website Settings &amp; Watermark Control
              </h2>
              <p className="text-xs text-zinc-500">
                Available on all plans (Free, Premium, and Admin-owned projects). Settings apply strictly to this project.
              </p>
            </div>
            {hasUnsavedWebsiteChanges && (
              <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                Unsaved changes
              </span>
            )}
          </div>

          <form onSubmit={handleSaveWebsiteSettings} className="space-y-5 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ws-title" className="block font-medium mb-1.5">
                  Website Title (fallback for HTML pages)
                </label>
                <input
                  id="ws-title"
                  type="text"
                  value={settingsDraft.websiteTitle || ''}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, websiteTitle: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ws-favicon" className="block font-medium mb-1.5">
                  Favicon URL or Data URI (optional)
                </label>
                <input
                  id="ws-favicon"
                  type="text"
                  placeholder="https://example.com/favicon.png"
                  value={settingsDraft.faviconUrl || ''}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, faviconUrl: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="ws-desc" className="block font-medium mb-1.5">
                  Website Meta Description (injected when page has no meta description)
                </label>
                <input
                  id="ws-desc"
                  type="text"
                  value={settingsDraft.websiteDescription || ''}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({
                      ...s,
                      websiteDescription: e.target.value,
                    }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ws-theme" className="block font-medium mb-1.5">
                  Color Scheme Hint
                </label>
                <select
                  id="ws-theme"
                  value={settingsDraft.themePreference || 'auto'}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({
                      ...s,
                      themePreference: e.target.value as 'auto' | 'light' | 'dark',
                    }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                >
                  <option value="auto">Automatic</option>
                  <option value="light">Light Preference</option>
                  <option value="dark">Dark Preference</option>
                </select>
              </div>

              <div>
                <label htmlFor="ws-brand" className="block font-medium mb-1.5">
                  Preview Footer Branding Note (does not overwrite site files)
                </label>
                <input
                  id="ws-brand"
                  type="text"
                  placeholder="e.g. © 2026 Acme Architecture"
                  value={settingsDraft.customBrandingNote || ''}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({
                      ...s,
                      customBrandingNote: e.target.value,
                    }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                />
              </div>

              <div className="md:col-span-2 p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">Team Publishing Permission (Premium Collaboration)</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Allow invited team editors to publish and republish updates to this site&apos;s public URL. Viewers always remain read-only.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                  <input
                    type="checkbox"
                    checked={Boolean(settingsDraft.allowEditorsPublish)}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({
                        ...s,
                        allowEditorsPublish: e.target.checked,
                      }))
                    }
                  />
                  <span className="font-semibold">
                    {settingsDraft.allowEditorsPublish ? 'Editors Can Publish' : 'Owner Publish Only'}
                  </span>
                </label>
              </div>
            </div>

            {/* Watermark Control Card */}
            <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-bold">
                    CraftSite Watermark Control
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    When disabled, CraftSite physically omits and strips all CraftSite promotional badges from the published HTML snapshot while preserving your own branding and footer.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                  <input
                    type="checkbox"
                    checked={settingsDraft.watermark.enabled}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({
                        ...s,
                        watermark: { ...s.watermark, enabled: e.target.checked },
                      }))
                    }
                  />
                  <span className="font-semibold">
                    {settingsDraft.watermark.enabled
                      ? 'Watermark Enabled'
                      : 'Watermark Disabled'}
                  </span>
                </label>
              </div>

              {settingsDraft.watermark.enabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <div>
                    <label htmlFor="wm-style" className="block font-medium mb-1">
                      Display Style
                    </label>
                    <select
                      id="wm-style"
                      value={settingsDraft.watermark.style}
                      onChange={(e) =>
                        setSettingsDraft((s) => ({
                          ...s,
                          watermark: {
                            ...s.watermark,
                            style: e.target.value as 'badge' | 'footer_link',
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      <option value="badge">Floating Corner Badge</option>
                      <option value="footer_link">Subtle Bottom Bar</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="wm-pos" className="block font-medium mb-1">
                      Position
                    </label>
                    <select
                      id="wm-pos"
                      disabled={settingsDraft.watermark.style === 'footer_link'}
                      value={settingsDraft.watermark.position}
                      onChange={(e) =>
                        setSettingsDraft((s) => ({
                          ...s,
                          watermark: {
                            ...s.watermark,
                            position: e.target.value as 'bottom-right' | 'bottom-left',
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 disabled:opacity-50"
                    >
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="wm-theme" className="block font-medium mb-1">
                      Badge Theme
                    </label>
                    <select
                      id="wm-theme"
                      value={settingsDraft.watermark.theme}
                      onChange={(e) =>
                        setSettingsDraft((s) => ({
                          ...s,
                          watermark: {
                            ...s.watermark,
                            theme: e.target.value as 'auto' | 'light' | 'dark',
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      <option value="auto">Adaptive Contrast</option>
                      <option value="dark">Black &amp; White (Dark)</option>
                      <option value="light">White &amp; Black (Light)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="wm-text" className="block font-medium mb-1">
                      Watermark Text
                    </label>
                    <input
                      id="wm-text"
                      type="text"
                      maxLength={60}
                      value={settingsDraft.watermark.text}
                      onChange={(e) =>
                        setSettingsDraft((s) => ({
                          ...s,
                          watermark: { ...s.watermark, text: e.target.value },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                  </div>
                </div>
              )}

              {/* Live Watermark Preview */}
              <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Eye className="w-3.5 h-3.5" />
                    Live Watermark Preview (Does not alter live site until Republish)
                  </span>
                  <span className="font-mono text-[11px] text-zinc-500">
                    {settingsDraft.watermark.enabled
                      ? 'CraftSite badge included'
                      : 'No CraftSite watermark will be included'}
                  </span>
                </div>

                {!settingsDraft.watermark.enabled && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    Disabled state confirmed: no CraftSite promotional watermark will appear in the next published snapshot.
                  </p>
                )}

                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white">
                  <iframe
                    title="Watermark Live Preview"
                    srcDoc={previewHtml}
                    sandbox="allow-scripts"
                    className="w-full h-52 border-0"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-zinc-500">
                Saved at RTDB path: <code className="font-mono">userProjects/{firebaseUser?.uid}/{project.id}/settings/watermark</code>
              </span>
              <button
                type="submit"
                disabled={savingWebsite}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingWebsite ? 'Saving…' : 'Save Website Settings'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Section 3: Publishing Settings */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold">Publishing Settings</h2>
              <p className="text-zinc-500">
                Manage public snapshot deployment and public URL slug.
              </p>
            </div>
            <span className="font-mono text-[11px] px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-800">
              {project.publishedSlug ? 'PUBLISHED' : 'DRAFT (UNPUBLISHED)'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <div>
              <p className="text-zinc-500">Public Website URL</p>
              {publicUrl ? (
                <a
                  href={`/${project.publishedSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-blue-400 hover:underline mt-1 break-all"
                >
                  <span>{publicUrl}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ) : (
                <p className="font-mono mt-1 text-zinc-500">Not published yet</p>
              )}
            </div>
            <div>
              <p className="text-zinc-500">Custom URL Slug</p>
              <p className="font-mono mt-1">
                {project.publishedSlug ? `/${project.publishedSlug}` : 'Configured on publish'}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Last Published Date</p>
              <p className="font-mono mt-1">
                {project.lastPublishedAt
                  ? new Date(project.lastPublishedAt).toLocaleString()
                  : '—'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            {shareStatus && (
              <span className="text-[11px] text-amber-700 dark:text-amber-300 mr-auto">
                {shareStatus}
              </span>
            )}
            {publicUrl && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    setShareStatus(null);
                    const ok = await copyTextReliable(publicUrl);
                    if (ok) {
                      setCopiedLiveUrl(true);
                      setTimeout(() => setCopiedLiveUrl(false), 2200);
                    } else {
                      setShareStatus('Clipboard blocked — select and copy the URL above manually.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  {copiedLiveUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied URL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy URL</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setShareStatus(null);
                    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
                      try {
                        await navigator.share({
                          title: project.settings?.websiteTitle || project.name,
                          url: publicUrl,
                        });
                        return;
                      } catch {
                        // Fall back to copy
                      }
                    }
                    const ok = await copyTextReliable(publicUrl);
                    if (ok) {
                      setCopiedLiveUrl(true);
                      setTimeout(() => setCopiedLiveUrl(false), 2200);
                    } else {
                      setShareStatus('Native share & clipboard unavailable here — copy the URL above.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share</span>
                </button>
                <a
                  href={`/${project.publishedSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Website</span>
                </a>
                <Link
                  to={`/projects/${project.id}/analytics`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>View Site Analytics</span>
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => setPublishOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>
                {project.publishedSlug
                  ? 'Republish Updated Snapshot'
                  : 'Publish Website'}
              </span>
            </button>
          </div>
        </section>

        {/* Section 4: Project Management */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs">
          <div>
            <h2 className="font-display text-base font-bold">Project Management</h2>
            <p className="text-zinc-500">
              Duplicate, archive, export, or permanently delete this project.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              disabled={busyAction === 'duplicate'}
              onClick={handleDuplicate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{busyAction === 'duplicate' ? 'Duplicating…' : 'Duplicate Project'}</span>
            </button>

            <button
              type="button"
              disabled={busyAction === 'archive'}
              onClick={handleArchiveToggle}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              {project.status === 'archived' ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore from Archive</span>
                </>
              ) : (
                <>
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive Project</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportZip}
              title={
                activePlan.features.zipDownload
                  ? 'Download ZIP'
                  : 'ZIP Export disabled on active plan'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {activePlan.features.zipDownload
                  ? 'Export Project ZIP'
                  : 'Export ZIP (Restricted)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDeleteInput('');
                setDeleteConfirmOpen(true);
              }}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 font-semibold hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Project</span>
            </button>
          </div>
        </section>
      </div>

      <PublishModal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        uid={project.ownerUid || firebaseUser?.uid || ''}
        actorUid={firebaseUser?.uid || ''}
        ownerName={profile?.name || firebaseUser?.email || 'CraftSite User'}
        project={project}
        files={files}
        onPublished={(rec) => {
          setWatermarkSavedNotice(false);
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  publishedSlug: rec.slug,
                  lastPublishedAt: rec.updatedAt,
                }
              : prev
          );
        }}
      />

      {deleteConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-proj-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <form
            onSubmit={handleDeleteProject}
            className="max-w-md w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2 text-red-600">
              <SettingsIcon className="w-4 h-4" />
              <h2 id="delete-proj-title" className="font-display text-base font-bold">
                Confirm Project Deletion
              </h2>
            </div>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              This permanently removes <strong className="text-zinc-950 dark:text-zinc-50">{project.name}</strong>, all its files, memory, chat history, versions, and any published site at{' '}
              {project.publishedSlug ? `/${project.publishedSlug}` : 'its slug'}.
            </p>
            <div>
              <label htmlFor="confirm-del-name" className="block font-medium mb-1">
                Type "{project.name}" to confirm
              </label>
              <input
                id="confirm-del-name"
                type="text"
                required
                value={deleteInput}
                onChange={(e) => setDeleteInput(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleteInput.trim() !== project.name.trim() || busyAction === 'delete'}
                className="px-4 py-2 rounded-lg bg-red-600 text-white font-semibold disabled:opacity-40"
              >
                {busyAction === 'delete' ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
