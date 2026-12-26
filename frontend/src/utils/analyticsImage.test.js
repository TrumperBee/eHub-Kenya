import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ANALYTICS_IMAGE_SIZE,
  ANALYTICS_FOOTER_HEIGHT,
  CHART_EXPORT_FOOTER_HEIGHT,
  CHART_EXPORT_WIDTH,
  analyticsDateStamp,
  analyticsImageFileName,
  analyticsFooterDate,
  analyticsImageLayout,
  chartCaptureScale,
  chartExportSize,
  chartImageFileName,
  exportBrandMarkLayout,
  containRect,
} from './analyticsImage.js';

test('export is a square image with a footer bar', () => {
  assert.equal(ANALYTICS_IMAGE_SIZE, 1080);
  assert.equal(ANALYTICS_FOOTER_HEIGHT, 120);
});

test('file name uses local date in YYYY-MM-DD form', () => {
  const date = new Date(2026, 10, 22, 23, 45);
  assert.equal(analyticsDateStamp(date), '2026-11-22');
  assert.equal(analyticsImageFileName(date), 'ehubmarket-stats-2026-11-22.png');
});

test('single digit months and days are zero padded', () => {
  assert.equal(analyticsDateStamp(new Date(2026, 0, 5)), '2026-01-05');
});

test('footer date is readable', () => {
  assert.equal(analyticsFooterDate(new Date(2026, 10, 22)), '22 Nov 2026');
});

test('capture is scaled to fit the square without stretching', () => {
  const layout = analyticsImageLayout(1000, 500);
  assert.equal(layout.width, 1016);
  assert.equal(layout.height, 508);
  assert.equal(layout.x, 32);
  assert.ok(layout.y > 32);
});

test('tall captures stay above the branded footer', () => {
  const layout = analyticsImageLayout(600, 1800);
  assert.ok(layout.y >= 32);
  assert.ok(layout.y + layout.height <= ANALYTICS_IMAGE_SIZE - ANALYTICS_FOOTER_HEIGHT);
});

test('degenerate dimensions do not produce NaN', () => {
  const layout = analyticsImageLayout(0, 0);
  assert.ok(Number.isFinite(layout.x) && Number.isFinite(layout.y));
  assert.ok(layout.width > 0 && layout.height > 0);
});

test('chart exports use a readable slug and local date', () => {
  const date = new Date(2026, 10, 22);
  assert.equal(chartImageFileName('revenue', date), 'ehubmarket-revenue-2026-11-22.png');
  assert.equal(
    chartImageFileName('Orders By Status', date),
    'ehubmarket-orders-by-status-2026-11-22.png'
  );
  assert.equal(chartImageFileName('', date), 'ehubmarket-chart-2026-11-22.png');
});

test('chart capture scale is at least retina (2x) for wide cards', () => {
  assert.equal(chartCaptureScale(700), 2);
  assert.equal(chartCaptureScale(0), 2);
});

test('chart capture scale rises on narrow cards but stays capped', () => {
  // 360px phone card -> 3x so the 1080px export is not upscaled
  assert.ok(Math.abs(chartCaptureScale(360) - 3) < 0.001);
  assert.equal(chartCaptureScale(200), 4);
});

test('chart export is always 1080px wide with the footer appended', () => {
  assert.equal(CHART_EXPORT_WIDTH, 1080);
  const size = chartExportSize(1040, 760);
  assert.equal(size.width, 1080);
  assert.equal(size.contentHeight, Math.round(760 * (1080 / 1040)));
  assert.equal(size.footerHeight, CHART_EXPORT_FOOTER_HEIGHT);
  assert.equal(size.height, size.contentHeight + CHART_EXPORT_FOOTER_HEIGHT);
});

test('chart export size handles degenerate dimensions', () => {
  const size = chartExportSize(0, 0);
  assert.ok(Number.isFinite(size.height) && size.height > CHART_EXPORT_FOOTER_HEIGHT);
  assert.equal(size.width, 1080);
});

test('brand mark plate and logo sit inside the export footer', () => {
  const layout = exportBrandMarkLayout(700, CHART_EXPORT_FOOTER_HEIGHT, CHART_EXPORT_WIDTH);
  assert.ok(layout.plate.y >= 700);
  assert.ok(layout.plate.y + layout.plate.height <= 700 + CHART_EXPORT_FOOTER_HEIGHT);
  assert.ok(layout.logo.x > layout.plate.x && layout.logo.width > 0);
  assert.ok(layout.logo.x + layout.logo.width <= layout.plate.x + layout.plate.width);
  assert.ok(layout.textX > layout.plate.x + layout.plate.width);
  assert.ok(layout.maxTextWidth > 500);
  assert.ok(layout.titleY > layout.plate.y && layout.titleY < layout.subtitleY);
  assert.ok(layout.subtitleY < 700 + CHART_EXPORT_FOOTER_HEIGHT);
});

test('logo is contain-fitted and centred on the plate without distortion', () => {
  const box = { x: 10, y: 20, width: 80, height: 60 };
  const square = containRect(1254, 1254, box);
  assert.equal(square.width, 60);
  assert.equal(square.height, 60);
  assert.equal(square.x, 20);
  assert.equal(square.y, 20);
  const wide = containRect(200, 100, box);
  assert.equal(wide.width, 80);
  assert.equal(wide.height, 40);
  assert.equal(wide.x, 10);
  assert.equal(wide.y, 30);
});
