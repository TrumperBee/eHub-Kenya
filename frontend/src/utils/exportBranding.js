// Draws the real eHub logo image on the exports (square analytics image and
// per-chart WhatsApp exports). Kept browser-only; layout maths stays in
// analyticsImage.js so it can be unit-tested in Node.
import { EXPORT_LOGO_SRC, containRect, exportBrandMarkLayout } from './analyticsImage';

let cached = null;

/** Load `/logo.png` once. Resolves null on failure so exports never break. */
export function loadExportLogo(src = EXPORT_LOGO_SRC) {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  if (cached && cached.src === src) return cached.promise;
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  cached = { src, promise };
  return promise;
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Draw the white plate and the logo image inside the footer of `ctx`.
 * `contentHeight` is the pixel offset where the footer starts.
 */
export function drawExportBrandMark(
  ctx,
  logo,
  contentHeight,
  footerHeight,
  width,
  { plateFill = '#FFFFFF' } = {}
) {
  const layout = exportBrandMarkLayout(contentHeight, footerHeight, width);
  roundedRect(
    ctx,
    layout.plate.x,
    layout.plate.y,
    layout.plate.width,
    layout.plate.height,
    layout.plate.radius
  );
  ctx.fillStyle = plateFill;
  ctx.fill();

  if (logo) {
    const naturalWidth =
      logo.naturalWidth || logo.videoWidth || logo.width || layout.logo.width;
    const naturalHeight =
      logo.naturalHeight || logo.videoHeight || logo.height || layout.logo.height;
    const rect = containRect(naturalWidth, naturalHeight, layout.logo);
    try {
      ctx.drawImage(logo, rect.x, rect.y, rect.width, rect.height);
    } catch {
      // A tainted/unsupported image should never abort the export.
    }
  }
  return layout;
}
