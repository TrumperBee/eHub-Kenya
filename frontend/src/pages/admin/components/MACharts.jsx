import { useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import toast from 'react-hot-toast';
import html2canvas from 'html2canvas';
import { formatKES } from '../../../utils/formatters';
import {
  ANALYTICS_IMAGE_SIZE,
  analyticsFooterDate,
  chartImageFileName,
} from '../../../utils/analyticsImage';
import { Icon, Skeleton, T } from './MAUI';

const CHART_AREA = 'h-[220px] md:h-[280px] w-full';
const GRID_STROKE = 'rgba(255,255,255,0.08)';
const AXIS_TICK = { fill: 'rgba(255,255,255,0.45)', fontSize: 10 };

const TOOLTIP_PROPS = {
  contentStyle: {
    background: '#001450',
    border: '1px solid rgba(255,255,255,0.16)',
    borderRadius: 8,
    color: '#FFFFFF',
    fontSize: 12,
  },
  labelStyle: { color: '#FFFFFF', fontWeight: 600 },
  itemStyle: { color: '#E5E7EB' },
  cursor: { fill: 'rgba(255,255,255,0.06)', stroke: 'rgba(255,255,255,0.12)' },
};

const STATUS_META = [
  { status: 'pending_payment', label: 'Pending Payment', color: '#9CA3AF' },
  { status: 'awaiting_seller_delivery', label: 'Awaiting Seller Delivery', color: '#F97316' },
  { status: 'credentials_submitted', label: 'Account Details Submitted', color: '#8B5CF6' },
  { status: 'completed', label: 'Completed', color: '#16a34a' },
  { status: 'disputed', label: 'Disputed', color: '#dc2626' },
  { status: 'payment_failed', label: 'Payment Failed', color: 'rgba(220,38,38,0.5)' },
  { status: 'refunded', label: 'Refunded', color: '#6B7280' },
  { status: 'expired', label: 'Expired', color: '#F87171' },
  { status: 'cancelled', label: 'Cancelled', color: '#4B5563' },
];

const FOOTER_HEIGHT = 104;

function compactKES(value) {
  const amount = Number(value) || 0;
  if (amount >= 1000000) return `${(amount / 1000000).toFixed(1)}M`;
  if (amount >= 1000) return `${Math.round(amount / 1000)}k`;
  return `${amount}`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function injectExportHeader(clonedDoc, dateText) {
  const header = clonedDoc.createElement('div');
  header.style.cssText = [
    'display:flex',
    'align-items:center',
    'justify-content:space-between',
    'flex-wrap:wrap',
    'gap:10px 16px',
    'background:#001450',
    'border-radius:10px',
    'padding:16px 20px',
    'margin-bottom:16px',
    'font-family:Inter,sans-serif',
    'box-sizing:border-box',
  ].join(';');

  const brand = clonedDoc.createElement('div');
  const name = clonedDoc.createElement('p');
  name.textContent = 'eHub Market';
  name.style.cssText = 'margin:0;font-size:24px;font-weight:700;line-height:1;color:#003BFF;';
  const site = clonedDoc.createElement('p');
  site.textContent = 'ehubmarket.me';
  site.style.cssText = 'margin:6px 0 0;font-size:14px;color:#FFFFFF;';
  brand.appendChild(name);
  brand.appendChild(site);

  const date = clonedDoc.createElement('p');
  date.textContent = dateText;
  date.style.cssText =
    'margin:0 0 0 auto;font-size:13px;color:rgba(255,255,255,0.6);white-space:nowrap;';

  header.appendChild(brand);
  header.appendChild(date);
  return header;
}

async function captureChart(node, chartName) {
  const cssWidth = node.offsetWidth || 540;
  // Keep the capture at least 2x (retina) and bump the scale on narrow cards so
  // the 1080px output is never upscaled from a small bitmap.
  const scale = Math.min(3, Math.max(2, ANALYTICS_IMAGE_SIZE / Math.max(cssWidth, 1)));
  const dateText = analyticsFooterDate();

  const captured = await html2canvas(node, {
    backgroundColor: T.card,
    scale,
    useCORS: true,
    logging: false,
    onclone: (clonedDoc) => {
      const card = clonedDoc.querySelector(`[data-ma-chart-export="${chartName}"]`);
      if (!card) return;
      const actions = card.querySelector('[data-ma-chart-actions]');
      if (actions) actions.style.display = 'none';
      card.insertBefore(injectExportHeader(clonedDoc, dateText), card.firstChild);
    },
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const scaledHeight = Math.max(
    1,
    Math.round(captured.height * (ANALYTICS_IMAGE_SIZE / Math.max(captured.width, 1)))
  );
  canvas.width = ANALYTICS_IMAGE_SIZE;
  canvas.height = scaledHeight + FOOTER_HEIGHT;

  ctx.fillStyle = T.card;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(captured, 0, 0, ANALYTICS_IMAGE_SIZE, scaledHeight);

  ctx.fillStyle = T.blue;
  ctx.fillRect(0, scaledHeight, ANALYTICS_IMAGE_SIZE, FOOTER_HEIGHT);

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 30px Inter, sans-serif';
  ctx.fillText(
    'eHub Market Analytics · ehubmarket.me',
    ANALYTICS_IMAGE_SIZE / 2,
    scaledHeight + FOOTER_HEIGHT / 2
  );

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (value) => (value ? resolve(value) : reject(new Error('Could not encode the image'))),
      'image/png'
    );
  });

  return {
    blob,
    filename: chartImageFileName(chartName),
  };
}

function ChartCard({ title, chartName, children }) {
  const cardRef = useRef(null);
  const [busy, setBusy] = useState('');

  const runAction = async (mode) => {
    if (busy) return;
    setBusy(mode);
    try {
      const node = cardRef.current;
      if (!node) throw new Error('Chart is not ready');
      if (document.fonts?.ready) await document.fonts.ready;

      const { blob, filename } = await captureChart(node, chartName);

      if (mode === 'copy') {
        try {
          if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
            throw new Error('Clipboard image copy is not supported');
          }
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          toast.success('Image copied — paste it into WhatsApp.');
        } catch (copyError) {
          console.warn('Clipboard image copy failed:', copyError);
          downloadBlob(blob, filename);
          toast.success('Image downloaded instead');
        }
      } else {
        downloadBlob(blob, filename);
        toast.success('Image downloaded');
      }
    } catch (error) {
      console.error('Chart image export failed:', error);
      toast.error('Could not create the image. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const actionStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '6px 8px',
    borderRadius: 8,
    fontSize: 10,
    fontWeight: 700,
    whiteSpace: 'nowrap',
  };
  const neutralStyle = {
    ...actionStyle,
    background: 'rgba(255,255,255,0.06)',
    border: '1px solid rgba(255,255,255,0.14)',
    color: 'rgba(255,255,255,0.72)',
  };
  const exportStyle = {
    ...actionStyle,
    background: 'rgba(0,59,255,0.18)',
    border: '1px solid rgba(0,59,255,0.35)',
    color: '#B9CBFF',
  };

  return (
    <section
      ref={cardRef}
      data-ma-chart-export={chartName}
      className="ma-fade"
      style={{
        background: T.card,
        border: `1px solid ${T.borderSoft}`,
        borderRadius: 12,
        padding: 20,
      }}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <p
          className="text-[10px] font-bold uppercase tracking-[0.16em]"
          style={{ color: T.muted }}
        >
          {title}
        </p>
        <div data-ma-chart-actions className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => runAction('copy')}
            disabled={!!busy}
            style={neutralStyle}
            aria-label={`Copy ${title} image`}
          >
            <Icon
              name={busy === 'copy' ? 'spinner' : 'copy'}
              size={12}
              className={busy === 'copy' ? 'ma-spin' : ''}
            />
            <span>Copy Image</span>
          </button>
          <button
            type="button"
            onClick={() => runAction('export')}
            disabled={!!busy}
            style={exportStyle}
            aria-label={`Export ${title} image`}
          >
            <Icon
              name={busy === 'export' ? 'spinner' : 'download'}
              size={13}
              className={busy === 'export' ? 'ma-spin' : ''}
            />
            <span>Export Image</span>
          </button>
        </div>
      </div>
      <div className={`${CHART_AREA} mt-3`}>{children}</div>
    </section>
  );
}

export function MAChartsSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <div
          key={index}
          style={{
            background: T.card,
            border: `1px solid ${T.borderSoft}`,
            borderRadius: 12,
            padding: 20,
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <Skeleton style={{ width: 120, height: 10 }} />
            <Skeleton style={{ width: 92, height: 24, borderRadius: 8 }} />
          </div>
          <Skeleton className="mt-4" style={{ height: 220, borderRadius: 8 }} />
        </div>
      ))}
    </div>
  );
}

export default function MAChartsSection({ analytics }) {
  const revenueSeries = Array.isArray(analytics?.revenueSeries)
    ? analytics.revenueSeries
    : [];
  const registrationSeries = Array.isArray(analytics?.registrationSeries)
    ? analytics.registrationSeries
    : [];
  const statusBreakdown = Array.isArray(analytics?.statusBreakdown)
    ? analytics.statusBreakdown
    : [];
  const topSellers = Array.isArray(analytics?.topSellers) ? analytics.topSellers : [];

  const statusData = STATUS_META.map((meta) => {
    const found = statusBreakdown.find((entry) => entry.status === meta.status);
    return { ...meta, count: Number(found?.count) || 0 };
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ChartCard title="Revenue over time" chartName="revenue">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={revenueSeries} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID_STROKE} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={26}
            />
            <YAxis
              tick={AXIS_TICK}
              tickFormatter={compactKES}
              axisLine={false}
              tickLine={false}
              width={42}
            />
            <Tooltip {...TOOLTIP_PROPS} formatter={(value) => [formatKES(value), 'Revenue']} />
            <Line
              type="monotone"
              dataKey="value"
              stroke={T.blue}
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4, fill: T.blue, stroke: T.card, strokeWidth: 2 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Orders by status" chartName="orders-by-status">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={statusData}
            layout="vertical"
            margin={{ top: 2, right: 24, bottom: 0, left: 2 }}
          >
            <CartesianGrid stroke={GRID_STROKE} horizontal={false} />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={104}
              tick={{ ...AXIS_TICK, fill: 'rgba(255,255,255,0.65)' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip {...TOOLTIP_PROPS} formatter={(value) => [value, 'Orders']} />
            <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={16}>
              {statusData.map((entry) => (
                <Cell key={entry.status} fill={entry.color} />
              ))}
              <LabelList dataKey="count" position="right" fill="#E5E7EB" fontSize={10} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="New user registrations" chartName="registrations">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={registrationSeries} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID_STROKE} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={26}
            />
            <YAxis
              allowDecimals={false}
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              width={32}
            />
            <Tooltip {...TOOLTIP_PROPS} formatter={(value) => [value, 'Registrations']} />
            <Line
              type="monotone"
              dataKey="value"
              stroke={T.yellow}
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4, fill: T.yellow, stroke: T.card, strokeWidth: 2 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Top 5 sellers by completed sales" chartName="top-sellers">
        {topSellers.length === 0 ? (
          <div
            className="flex h-full items-center justify-center text-xs"
            style={{ color: T.muted }}
          >
            No completed orders yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={topSellers}
              layout="vertical"
              margin={{ top: 2, right: 26, bottom: 0, left: 2 }}
            >
              <defs>
                <linearGradient id="maTopSellerGradient" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor={T.blue} />
                  <stop offset="100%" stopColor={T.card} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={GRID_STROKE} horizontal={false} />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={AXIS_TICK}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={104}
                tick={{ ...AXIS_TICK, fill: 'rgba(255,255,255,0.65)' }}
                tickFormatter={(value) =>
                  String(value).length > 14 ? `${String(value).slice(0, 13)}…` : value
                }
                axisLine={false}
                tickLine={false}
              />
              <Tooltip {...TOOLTIP_PROPS} formatter={(value) => [value, 'Completed orders']} />
              <Bar
                dataKey="orders"
                fill="url(#maTopSellerGradient)"
                radius={[0, 6, 6, 0]}
                maxBarSize={16}
              >
                <LabelList dataKey="orders" position="right" fill="#E5E7EB" fontSize={10} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>
    </div>
  );
}
