// Pure helpers for the square analytics image export. Kept DOM-free so the
// layout maths and file naming can be tested with node's built-in runner.

export const ANALYTICS_IMAGE_SIZE = 1080;
export const ANALYTICS_FOOTER_HEIGHT = 120;

// Per-chart WhatsApp exports: always 1080px wide, with a branded footer bar
// appended below the captured card.
export const CHART_EXPORT_WIDTH = 1080;
export const CHART_EXPORT_FOOTER_HEIGHT = 104;
export const CHART_EXPORT_MIN_SCALE = 2;
export const CHART_EXPORT_MAX_SCALE = 4;
export const EXPORT_LOGO_SRC = '/logo.png';
export const EXPORT_WEBSITE = 'ehubmarket.me';

const pad = (value) => String(value).padStart(2, '0');

/** Local YYYY-MM-DD (avoids the UTC off-by-one in toISOString()). */
export function analyticsDateStamp(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function analyticsImageFileName(date = new Date()) {
  return `ehubmarket-stats-${analyticsDateStamp(date)}.png`;
}

/** Per-chart export name, e.g. ehubmarket-revenue-2026-11-22.png. */
export function chartImageFileName(chartName, date = new Date()) {
  const slug =
    String(chartName || 'chart')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'chart';
  return `ehubmarket-${slug}-${analyticsDateStamp(date)}.png`;
}

/**
 * html2canvas scale for a chart card. Never below 2 (retina) and bumped on
 * narrow cards so the 1080px export is downscaled, never upscaled from a
 * blurry small bitmap.
 */
export function chartCaptureScale(
  cssWidth,
  width = CHART_EXPORT_WIDTH,
  minScale = CHART_EXPORT_MIN_SCALE,
  maxScale = CHART_EXPORT_MAX_SCALE
) {
  // Fall back to a typical desktop card width if the node reports 0.
  const cardWidth = Number(cssWidth) > 0 ? Number(cssWidth) : 540;
  const ratio = width / cardWidth;
  return Math.min(maxScale, Math.max(minScale, ratio));
}

/**
 * Final canvas dimensions for a chart export: 1080px wide, the captured card
 * scaled proportionally, plus the footer bar.
 */
export function chartExportSize(
  capturedWidth,
  capturedHeight,
  width = CHART_EXPORT_WIDTH,
  footerHeight = CHART_EXPORT_FOOTER_HEIGHT
) {
  const sourceWidth = Number(capturedWidth) > 0 ? Number(capturedWidth) : 1;
  const sourceHeight = Number(capturedHeight) > 0 ? Number(capturedHeight) : 1;
  const contentHeight = Math.max(1, Math.round(sourceHeight * (width / sourceWidth)));
  return {
    width,
    contentHeight,
    footerHeight,
    height: contentHeight + footerHeight,
  };
}

export function analyticsFooterDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Layout of the brand mark (white plate + logo image) and the two footer text
 * lines inside an exported chart/report footer. Pure maths so the presence and
 * fit of the logo plate can be unit-tested without a DOM.
 */
export function exportBrandMarkLayout(
  contentHeight,
  footerHeight = CHART_EXPORT_FOOTER_HEIGHT,
  width = CHART_EXPORT_WIDTH
) {
  const base = Number(contentHeight) > 0 ? Number(contentHeight) : 0;
  const footer = Number(footerHeight) > 0 ? Number(footerHeight) : CHART_EXPORT_FOOTER_HEIGHT;
  const plateSize = Math.max(44, Math.min(84, footer - 28));
  const plateX = 28;
  const plateY = base + Math.round((footer - plateSize) / 2);
  const inset = Math.round(plateSize * 0.12);
  const textX = plateX + plateSize + 20;
  return {
    plate: { x: plateX, y: plateY, width: plateSize, height: plateSize, radius: 12 },
    logo: {
      x: plateX + inset,
      y: plateY + inset,
      width: plateSize - inset * 2,
      height: plateSize - inset * 2,
    },
    textX,
    titleY: base + Math.round(footer * 0.43),
    subtitleY: base + Math.round(footer * 0.76),
    maxTextWidth: Math.max(0, Number(width) - textX - 28),
  };
}

/**
 * Contain-fit source dimensions inside a destination box, preserving aspect
 * ratio and centring. Used to draw the square logo on the footer plate.
 */
export function containRect(sourceWidth, sourceHeight, box) {
  const sw = Number(sourceWidth) > 0 ? Number(sourceWidth) : 1;
  const sh = Number(sourceHeight) > 0 ? Number(sourceHeight) : 1;
  const scale = Math.min(box.width / sw, box.height / sh);
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));
  return {
    x: box.x + Math.round((box.width - width) / 2),
    y: box.y + Math.round((box.height - height) / 2),
    width,
    height,
  };
}

/**
 * Fit the captured report into the square content area above the footer.
 * Returns a centred destination rectangle for canvas.drawImage().
 */
export function analyticsImageLayout(
  sourceWidth,
  sourceHeight,
  size = ANALYTICS_IMAGE_SIZE,
  footerHeight = ANALYTICS_FOOTER_HEIGHT,
  padding = 32
) {
  const width = Number(sourceWidth) > 0 ? Number(sourceWidth) : 1;
  const height = Number(sourceHeight) > 0 ? Number(sourceHeight) : 1;
  const boxWidth = size - padding * 2;
  const boxHeight = size - footerHeight - padding * 2;
  const scale = Math.min(boxWidth / width, boxHeight / height);
  const drawWidth = Math.max(1, Math.round(width * scale));
  const drawHeight = Math.max(1, Math.round(height * scale));

  return {
    x: Math.round((size - drawWidth) / 2),
    y: Math.round(padding + (boxHeight - drawHeight) / 2),
    width: drawWidth,
    height: drawHeight,
  };
}
