import type { ProjectSettings, ProjectSummary, WatermarkSettings } from '../types/craftsite';

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  enabled: true,
  style: 'badge',
  position: 'bottom-right',
  theme: 'auto',
  text: 'Made with CraftSite',
};

export function getDefaultWatermarkSettings(
  partial?: Partial<WatermarkSettings> | null
): WatermarkSettings {
  return {
    enabled: partial?.enabled ?? DEFAULT_WATERMARK_SETTINGS.enabled,
    style: partial?.style === 'footer_link' ? 'footer_link' : 'badge',
    position: partial?.position === 'bottom-left' ? 'bottom-left' : 'bottom-right',
    theme:
      partial?.theme === 'light' || partial?.theme === 'dark'
        ? partial.theme
        : 'auto',
    text: (partial?.text || DEFAULT_WATERMARK_SETTINGS.text).trim().slice(0, 60),
  };
}

export function getDefaultProjectSettings(
  project?: Pick<ProjectSummary, 'name' | 'description' | 'settings'> | null
): ProjectSettings {
  const existing = project?.settings;
  return {
    websiteTitle: existing?.websiteTitle ?? project?.name ?? 'CraftSite Website',
    websiteDescription: existing?.websiteDescription ?? project?.description ?? '',
    faviconUrl: existing?.faviconUrl ?? '',
    themePreference:
      existing?.themePreference === 'light' || existing?.themePreference === 'dark'
        ? existing.themePreference
        : 'auto',
    customBrandingNote: existing?.customBrandingNote ?? '',
    allowEditorsPublish: existing?.allowEditorsPublish === true,
    watermark: getDefaultWatermarkSettings(existing?.watermark),
    ...(existing?.aiConfig ? { aiConfig: existing.aiConfig } : {}),
    updatedAt: existing?.updatedAt ?? 0,
  };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function stripCraftsiteWatermark(html: string): string {
  let out = html;
  // Remove explicit CraftSite injected marker block
  out = out.replace(
    /<!--\s*craftsite-watermark:start\s*-->[\s\S]*?<!--\s*craftsite-watermark:end\s*-->/gi,
    ''
  );
  // Remove elements explicitly tagged as CraftSite promotional watermark
  out = out.replace(
    /<(?:div|a|aside|footer)\b[^>]*\bdata-craftsite-watermark=["']true["'][^>]*>[\s\S]*?<\/(?:div|a|aside|footer)>/gi,
    ''
  );
  // Remove standalone promotional CraftSite badges if marked by class or href to CraftSite promotional text
  out = out.replace(
    /<(?:div|a)\b[^>]*class=["'][^"']*craftsite-watermark[^"']*["'][^>]*>[\s\S]*?<\/(?:div|a)>/gi,
    ''
  );
  // Remove standalone exact promotional pill containing only "Made with CraftSite" or "Edit with CraftSite"
  out = out.replace(
    /<(div|a|span)\b[^>]*>\s*(?:Made with CraftSite|Edit with CraftSite|Built with CraftSite)\s*<\/\1>/gi,
    ''
  );
  return out.replace(/\n{3,}/g, '\n\n');
}

export function buildWatermarkHtml(watermark: WatermarkSettings): string {
  if (!watermark.enabled) return '';
  const safeText = escapeHtmlAttr(watermark.text || 'Made with CraftSite');
  const isDark = watermark.theme === 'dark';
  const isLight = watermark.theme === 'light';
  const bg = isDark
    ? '#09090b'
    : isLight
      ? '#ffffff'
      : 'rgba(24, 24, 27, 0.92)';
  const fg = isLight ? '#09090b' : '#ffffff';
  const border = isLight ? '#e4e4e7' : 'rgba(255, 255, 255, 0.18)';

  if (watermark.style === 'footer_link') {
    return `<!-- craftsite-watermark:start -->
<div data-craftsite-watermark="true" style="width:100%;padding:12px 16px;text-align:center;font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:${isLight ? '#52525b' : '#a1a1aa'};background:${isLight ? '#fafafa' : isDark ? '#09090b' : 'transparent'};border-top:1px solid ${isLight ? '#e4e4e7' : 'rgba(161,161,170,0.2)'};">
  <span style="letter-spacing:0.01em;">${safeText}</span>
</div>
<!-- craftsite-watermark:end -->`;
  }

  const sideProp =
    watermark.position === 'bottom-left' ? 'left:14px;' : 'right:14px;';

  return `<!-- craftsite-watermark:start -->
<div data-craftsite-watermark="true" aria-label="${safeText}" style="position:fixed;bottom:14px;${sideProp}z-index:2147483000;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:8px;background:${bg};color:${fg};border:1px solid ${border};font-family:system-ui,-apple-system,sans-serif;font-size:11px;font-weight:600;letter-spacing:0.01em;box-shadow:0 4px 14px rgba(0,0,0,0.16);pointer-events:auto;">
  <span style="width:6px;height:6px;border-radius:999px;background:#2563eb;display:inline-block;"></span>
  <span>${safeText}</span>
</div>
<!-- craftsite-watermark:end -->`;
}

/**
 * Applies project settings (title fallback, description meta, favicon, theme hint,
 * and CraftSite watermark injection or physical removal) to an HTML document.
 * Used during Publishing snapshots and Live Preview without modifying source files in RTDB.
 */
export function applyProjectSettingsToHtml(
  html: string,
  settings: ProjectSettings,
  options?: { overrideTitle?: string; includeWatermark?: boolean }
): string {
  // Always strip previous watermark block first to prevent duplication and ensure clean removal
  let out = stripCraftsiteWatermark(html);

  const desiredTitle = (options?.overrideTitle || settings.websiteTitle || '').trim();
  if (desiredTitle && !/<title>[\s\S]*?<\/title>/i.test(out)) {
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(
        /<head([^>]*)>/i,
        `<head$1>\n  <title>${escapeHtmlAttr(desiredTitle)}</title>`
      );
    }
  }

  const desc = (settings.websiteDescription || '').trim();
  if (desc && !/<meta\b[^>]*name=["']description["'][^>]*>/i.test(out)) {
    if (/<\/head>/i.test(out)) {
      out = out.replace(
        /<\/head>/i,
        `  <meta name="description" content="${escapeHtmlAttr(desc)}" />\n</head>`
      );
    }
  }

  const favicon = (settings.faviconUrl || '').trim();
  if (favicon && /^(https?:\/\/|data:image\/|\/)/i.test(favicon)) {
    const escapedFav = escapeHtmlAttr(favicon);
    if (!/<link\b[^>]*rel=["'](?:shortcut )?icon["'][^>]*>/i.test(out) && /<\/head>/i.test(out)) {
      out = out.replace(
        /<\/head>/i,
        `  <link rel="icon" href="${escapedFav}" />\n</head>`
      );
    }
  }

  if (
    settings.themePreference &&
    settings.themePreference !== 'auto' &&
    !/<meta\b[^>]*name=["']color-scheme["'][^>]*>/i.test(out) &&
    /<\/head>/i.test(out)
  ) {
    out = out.replace(
      /<\/head>/i,
      `  <meta name="color-scheme" content="${settings.themePreference}" />\n</head>`
    );
  }

  const shouldIncludeWatermark =
    options?.includeWatermark ?? settings.watermark.enabled;

  if (shouldIncludeWatermark) {
    const badge = buildWatermarkHtml({ ...settings.watermark, enabled: true });
    if (/<\/body>/i.test(out)) {
      out = out.replace(/<\/body>/i, `${badge}\n</body>`);
    } else {
      out += `\n${badge}`;
    }
  }

  return out;
}
