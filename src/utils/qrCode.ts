import QRCode from 'qrcode';
import type { SiteAnalyticsEvent, SiteAnalyticsSummary } from '../types/craftsite';

/**
 * Generates an inline SVG QR code encoding a published website URL.
 */
export async function generateQrCodeSvg(
  url: string,
  options?: { width?: number; darkColor?: string; lightColor?: string }
): Promise<string> {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    throw new Error('Published URL is required to generate a QR code.');
  }
  return QRCode.toString(cleanUrl, {
    type: 'svg',
    margin: 2,
    width: options?.width ?? 168,
    errorCorrectionLevel: 'M',
    color: {
      dark: options?.darkColor || '#09090b',
      light: options?.lightColor || '#ffffff',
    },
  });
}

/**
 * Aggregates raw published-site visit events into a clean analytics summary
 * with real counts only (never fabricates metrics).
 */
export function summarizeSiteAnalytics(
  events: SiteAnalyticsEvent[],
  now = Date.now()
): SiteAnalyticsSummary {
  const sorted = [...events].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  const dayMs = 24 * 60 * 60 * 1000;
  const last24Threshold = now - dayMs;
  const last7Threshold = now - 7 * dayMs;

  let last24HoursViews = 0;
  let last7DaysViews = 0;
  const devices = { desktop: 0, mobile: 0, tablet: 0 };
  const pageMap = new Map<string, number>();
  const refMap = new Map<string, number>();

  // Prepare 7 daily date buckets ending at `now`
  const dailyMap = new Map<string, number>();
  const orderedDates: string[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(now - i * dayMs).toISOString().slice(0, 10);
    orderedDates.push(d);
    dailyMap.set(d, 0);
  }

  for (const ev of sorted) {
    const ts = ev.timestamp || 0;
    if (ts >= last24Threshold) last24HoursViews += 1;
    if (ts >= last7Threshold) last7DaysViews += 1;

    if (ev.deviceType === 'mobile') devices.mobile += 1;
    else if (ev.deviceType === 'tablet') devices.tablet += 1;
    else devices.desktop += 1;

    const p = (ev.pagePath || 'index.html').trim() || 'index.html';
    pageMap.set(p, (pageMap.get(p) || 0) + 1);

    const refHost = (ev.referrerHost || 'Direct').trim() || 'Direct';
    refMap.set(refHost, (refMap.get(refHost) || 0) + 1);

    if (ts > 0) {
      const dayKey = new Date(ts).toISOString().slice(0, 10);
      if (dailyMap.has(dayKey)) {
        dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + 1);
      }
    }
  }

  const topPages = Array.from(pageMap.entries())
    .map(([path, views]) => ({ path, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 8);

  const topReferrers = Array.from(refMap.entries())
    .map(([host, views]) => ({ host, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 6);

  const dailyCounts = orderedDates.map((date) => ({
    date,
    views: dailyMap.get(date) || 0,
  }));

  return {
    totalViews: sorted.length,
    last24HoursViews,
    last7DaysViews,
    lastVisitedAt: sorted[0]?.timestamp ?? null,
    topPages,
    dailyCounts,
    devices,
    topReferrers,
    recentEvents: sorted.slice(0, 20),
  };
}
