import React, { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import type { InventoryItem } from '../../types/inventory';
import { isSaleEntry, ledgerDirection } from '../../lib/ledger';
import { roundToPack } from '../../data/businessProfiles';
import { fmt } from '../../i18n/fmt';
import { useFormatDate } from '../../lib/dates';

type SizeStatus = 'out' | 'low' | 'ordered' | 'over' | 'slow' | 'ok';
const RANK: Record<SizeStatus, number> = { out: 0, low: 1, ordered: 2, over: 3, slow: 4, ok: 5 };
const DAY = 86_400_000;

interface SizeRow {
  item: InventoryItem;
  size: string;
  status: SizeStatus;
  sold30: number;
  daysCover: number | null;
  suggestedOrder: number;
  onOrder: number;
  arrives?: string;
  poNumber?: string;
}

/**
 * Size runs for a boutique: sizes of the same product (and colour) are grouped, each size gets a
 * status from its real sales speed and the supplier lead time, and a sold-out size next to sizes
 * still in stock is flagged as a broken run.
 */
export const ShopSizeRun: React.FC<{
  onReorder: (supplierId?: string, itemId?: string) => void;
  onAdjust: (itemId: string) => void;
  onMarkdown: () => void;
  /** Opens the Purchase Orders screen (to send or receive an order). */
  onViewOrders?: () => void;
}> = ({ onReorder, onAdjust, onMarkdown, onViewOrders }) => {
  const { items, transactions, suppliers, purchaseOrders, profile, t } = useInventory();
  const fd = useFormatDate();

  const groups = useMemo(() => {
    const now = Date.now();
    const sold = new Map<string, number>();
    const lastSale = new Map<string, number>();
    const lastIn = new Map<string, number>();
    for (const tx of transactions) {
      if (ledgerDirection(tx) === 'in') {
        const t0 = new Date(tx.createdAt).getTime();
        lastIn.set(tx.itemId, Math.max(lastIn.get(tx.itemId) || 0, t0));
      }
      if (!isSaleEntry(tx)) continue;
      const at = new Date(tx.createdAt).getTime();
      if (now - at <= 30 * DAY) sold.set(tx.itemId, (sold.get(tx.itemId) || 0) + Math.abs(tx.quantity));
      lastSale.set(tx.itemId, Math.max(lastSale.get(tx.itemId) || 0, at));
    }
    // Ordered (sent or draft) but not yet received.
    const open = new Map<string, { qty: number; arrives?: string; poNumber?: string }>();
    for (const po of purchaseOrders) {
      if (po.status !== 'ordered' && po.status !== 'draft') continue;
      for (const line of po.items || []) {
        const cur = open.get(line.itemId) || { qty: 0 };
        cur.qty += Number(line.quantity) || 0;
        if (!cur.arrives || (po.expectedDate && po.expectedDate < cur.arrives)) {
          cur.arrives = po.expectedDate;
          cur.poNumber = po.poNumber;
        }
        open.set(line.itemId, cur);
      }
    }
    const map = new Map<string, { title: string; rows: SizeRow[] }>();
    for (const item of items) {
      // "Oxford Shirt (White / L)" -> product "Oxford Shirt", colour "White", size "L"
      const m = item.name.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
      const base = (m ? m[1] : item.name).trim();
      const parts = m ? m[2].split('/').map((p) => p.trim()).filter(Boolean) : [];
      const color = item.color || (parts.length > 1 ? parts[0] : '');
      const size = item.size || (parts.length ? parts[parts.length - 1] : '—');
      const key = `${base.toLowerCase()}|${color.toLowerCase()}`;

      const sold30 = sold.get(item.id) || 0;
      const perDay = sold30 / 30;
      const lead = suppliers.find((s) => s.id === item.supplierId)?.leadTimeDays || profile.reorder.defaultLeadTimeDays;
      const targetDays = lead + profile.reorder.coverDays;
      const daysCover = perDay > 0 ? Math.round(item.quantity / perDay) : null;
      // Slow = stock has sat unsold for 30 days, counted from the last sale or delivery.
      const noRecentSale = now - Math.max(lastSale.get(item.id) || 0, lastIn.get(item.id) || 0) > 30 * DAY;

      let status: SizeStatus = 'ok';
      if (item.quantity <= 0) status = 'out';
      else if (item.quantity <= item.minStockAlert) status = 'low';
      else if (daysCover !== null && daysCover > targetDays * 2) status = 'over';
      else if (perDay === 0 && noRecentSale && item.quantity > Math.max(1, item.minStockAlert) * 2) status = 'slow';

      // Enough for lead time + cover days (or twice the alert level without sales), minus what is on hand.
      const need = perDay > 0 ? perDay * targetDays * (1 + profile.reorder.safetyFactor) : item.minStockAlert * 2;
      const pending = open.get(item.id);
      const onOrder = pending?.qty || 0;
      const shortfall = Math.ceil(need - Math.max(0, item.quantity) - onOrder);
      const suggestedOrder = roundToPack(Math.max(1, shortfall), item.packSize, profile);
      // A shortage that an open order already covers is "on order", not something to reorder again.
      if ((status === 'out' || status === 'low') && onOrder > 0 && shortfall <= 0) status = 'ordered';

      const g = map.get(key) || { title: color ? `${base} · ${color}` : base, rows: [] };
      g.rows.push({ item, size, status, sold30, daysCover, suggestedOrder, onOrder, arrives: pending?.arrives, poNumber: pending?.poNumber });
      map.set(key, g);
    }
    return Array.from(map.values())
      .map((g) => {
        g.rows.sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true }));
        const worst = g.rows.reduce((w, r) => (RANK[r.status] < RANK[w.status] ? r : w), g.rows[0]);
        const brokenSizes = g.rows.length > 1 && g.rows.some((r) => r.item.quantity > 0) ? g.rows.filter((r) => r.status === 'out').map((r) => r.size) : [];
        return { ...g, worst, brokenSizes };
      })
      .sort((a, b) => RANK[a.worst.status] - RANK[b.worst.status]);
  }, [items, transactions, suppliers, purchaseOrders, profile]);

  const statusText = (r: SizeRow) => {
    switch (r.status) {
      case 'out':
        return t('sr_out');
      case 'low':
        return r.onOrder > 0
          ? fmt(t('sr_low_more'), [r.onOrder, r.suggestedOrder, r.item.unitOfMeasure])
          : fmt(t('sr_low'), [r.suggestedOrder, r.item.unitOfMeasure]);
      case 'ordered':
        return r.arrives
          ? fmt(t('sr_on_order_eta'), [r.onOrder, r.item.unitOfMeasure, fd(r.arrives)])
          : fmt(t('sr_on_order'), [r.onOrder, r.item.unitOfMeasure]);
      case 'over':
        return fmt(t('sr_over'), [r.daysCover]);
      case 'slow':
        return t('sr_slow');
      default:
        return r.daysCover !== null ? fmt(t('sr_ok_days'), [r.daysCover]) : t('sr_ok');
    }
  };
  const tone: Record<SizeStatus, { card: string; text: string; chip: string }> = {
    out: { card: 'border-rose-300 dark:border-rose-800', text: 'text-rose-700 dark:text-rose-400', chip: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30' },
    ordered: { card: 'border-sky-300 dark:border-sky-800', text: 'text-sky-700 dark:text-sky-400', chip: 'bg-sky-500/10 text-sky-800 dark:text-sky-300 border-sky-500/25' },
    low: { card: 'border-rose-300 dark:border-rose-800', text: 'text-rose-700 dark:text-rose-400', chip: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25' },
    over: { card: 'border-amber-300 dark:border-amber-800', text: 'text-amber-800 dark:text-amber-400', chip: 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30' },
    slow: { card: 'border-amber-300 dark:border-amber-800', text: 'text-amber-800 dark:text-amber-400', chip: 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30' },
    ok: { card: 'border-slate-200 dark:border-slate-800', text: 'text-emerald-700 dark:text-emerald-400', chip: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25' },
  };

  if (groups.length === 0) return <p className="text-xs text-slate-500">{t('inv_empty_state')}</p>;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
      {groups.map((g) => {
        const w = g.worst;
        const prices = g.rows.map((r) => r.item.unitPrice);
        const minP = Math.min(...prices), maxP = Math.max(...prices);
        const action =
          w.status === 'out' || w.status === 'low'
            ? { label: t('nav_reorder'), run: () => onReorder(w.item.supplierId, w.item.id) }
            : w.status === 'ordered'
              ? onViewOrders
                ? { label: fmt(t('sr_view_order'), [w.poNumber || '']), run: onViewOrders }
                : { label: t('industry_tools_adjust'), run: () => onAdjust(w.item.id) }
              : w.status === 'over' || w.status === 'slow'
              ? { label: t('sr_markdown_btn'), run: onMarkdown }
              : { label: t('industry_tools_adjust'), run: () => onAdjust(w.item.id) };
        return (
          <div key={g.title} className={`p-3.5 rounded-2xl border bg-white dark:bg-slate-950/60 ${tone[w.status].card} flex flex-col gap-2.5`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-slate-900 dark:text-white leading-snug">{g.title}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {g.rows.length > 1 ? fmt(t('sr_sizes'), [g.rows.length]) : `${w.item.sku} · ${w.item.location || ''}`}
                </div>
              </div>
              <span className="font-bold text-slate-900 dark:text-white shrink-0 tabular-nums">
                {fmt(t('barcode_etb'), [minP === maxP ? minP.toLocaleString() : `${minP.toLocaleString()}–${maxP.toLocaleString()}`])}
              </span>
            </div>

            {/* One chip per size: size and units on hand, coloured by its status */}
            <div className="flex flex-wrap gap-1.5">
              {g.rows.map((r) => (
                <button
                  key={r.item.id}
                  type="button"
                  onClick={() => onAdjust(r.item.id)}
                  title={`${r.item.name}: ${statusText(r)}`}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-semibold tabular-nums cursor-pointer ${tone[r.status].chip}`}
                >
                  {r.size} · {r.item.quantity}
                </button>
              ))}
            </div>

            {g.brokenSizes.length > 0 && (
              <div className="flex items-start gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                <span>{fmt(t('sr_broken'), [g.brokenSizes.join(', ')])}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 mt-auto">
              <div className="min-w-0">
                <div className={`text-[11px] font-bold ${tone[w.status].text}`}>{statusText(w)}</div>
                <div className="text-[10px] text-slate-500">{fmt(t('sr_sold_30'), [g.rows.reduce((s, r) => s + r.sold30, 0)])}</div>
              </div>
              <button
                type="button"
                onClick={action.run}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold text-[11px] cursor-pointer shrink-0"
              >
                {action.label}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
