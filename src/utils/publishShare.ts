import type { PublishedSiteRecord } from '../types/craftsite';
import { bundlePageToSrcDoc } from './previewBundler';

export interface PublishedSharePayload {
  url: string;
  title: string;
  shareText: string;
  markdownLink: string;
  embedHtml: string;
  socialLinks: {
    x: string;
    linkedin: string;
    whatsapp: string;
    email: string;
  };
}

export function buildPublishedSharePayload(params: {
  url: string;
  siteTitle?: string;
  projectName?: string;
}): PublishedSharePayload {
  const cleanUrl = params.url.trim();
  const title = (params.siteTitle || params.projectName || 'My CraftSite Website').trim();
  const shareText = `Check out "${title}" built and published with CraftSite:`;
  const encodedUrl = encodeURIComponent(cleanUrl);
  const encodedText = encodeURIComponent(shareText);
  const safeAttrTitle = title.replace(/"/g, '&quot;');
  const safeMdTitle = title.replace(/[\[\]]/g, '');

  return {
    url: cleanUrl,
    title,
    shareText,
    markdownLink: `[${safeMdTitle}](${cleanUrl})`,
    embedHtml: `<iframe src="${cleanUrl}" title="${safeAttrTitle}" style="width:100%;height:640px;border:0;" loading="lazy"></iframe>`,
    socialLinks: {
      x: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      whatsapp: `https://wa.me/?text=${encodeURIComponent(`${shareText} ${cleanUrl}`)}`,
      email: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${shareText}\n\n${cleanUrl}`)}`,
    },
  };
}

export function buildPostPublishPreviewDoc(record: PublishedSiteRecord): string {
  const entries = Object.values(record.files || {});
  if (entries.length === 0) {
    return '<!doctype html><html><body style="font-family:sans-serif;padding:24px;">No preview available.</body></html>';
  }
  const bundled = bundlePageToSrcDoc(entries, '', {
    slugPrefix: `/${record.slug}`,
  });
  return bundled.html;
}

export async function copyTextReliable(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted iframe or HTTP contexts
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  }
  return false;
}
