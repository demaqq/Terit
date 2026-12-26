import React, { useState, useMemo, useCallback } from 'react';
import {
  TrendingUp,
  Calendar,
  Layers,
  Sparkles,
  Printer,
  Package,
  DollarSign,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Building,
  Building2,
  Store,
  ShoppingCart,
  ShoppingBag,
  Warehouse,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  ComposedChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { useInventory } from '../context/InventoryContext';
import { BUSINESS_TYPES } from '../i18n/translations';
import { fmt } from '../i18n/fmt';
import { ledgerDirection, signedLedgerQuantity } from '../lib/ledger';
import { loadSales } from '../lib/salesRecords';

interface ReportsViewProps {
  onOpenCreatePO?: (supplierId?: string, itemId?: string) => void;
  onNavigateTab?: (tab: string) => void;
}


const PIE_COLORS = ['#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

// Computed demand index -> translation key (the index values double as logic keys).
const DEMAND_LABEL_KEYS: Record<string, string> = {
  'Critical Spike': 'demand_critical_spike',
  Overstocked: 'status_overstocked',
  High: 'demand_high',
  Moderate: 'demand_moderate',
};

export const ReportsView: React.FC<ReportsViewProps> = ({ onOpenCreatePO }) => {
  const { items, businessType, theme, t, transactions, profile, locations } = useInventory();
  const safeItems = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const safeTransactions = useMemo(() => (Array.isArray(transactions) ? transactions : []), [transactions]);
  const safeT = typeof t === 'function' ? t : (key: string) => key;
  const safeBusinessType = (typeof businessType === 'string' ? businessType : 'other') as any;
  const [timeRange, setTimeRange] = useState<'30d' | '90d' | '12m'>('12m');

  const currentBiz = BUSINESS_TYPES.find((b) => b.id === safeBusinessType) || BUSINESS_TYPES[0] || { id: 'other', titleKey: 'biz_other_title' };

  // Aggregate metrics (current stock)
  const totalValuation = safeItems.reduce((sum, i) => sum + (Number(i?.quantity) || 0) * (Number(i?.unitPrice) || 0), 0);
  const totalCost = safeItems.reduce((sum, i) => sum + (Number(i?.quantity) || 0) * (Number(i?.costPrice) || 0), 0);
  const totalUnits = safeItems.reduce((sum, i) => sum + (Number(i?.quantity) || 0), 0);
  // Low, out of stock, or at/below the item's own alert level.
  const lowStockCount = safeItems.filter(
    (i) => i?.status === 'low_stock' || i?.status === 'out_of_stock' || (Number(i?.quantity) || 0) <= (Number(i?.minStockAlert) || 0)
  ).length;

  // ---- Everything below comes from the stock ledger (real movements), not estimates ----
  const DAY = 86_400_000;
  const periodDays = timeRange === '30d' ? 30 : timeRange === '90d' ? 90 : 365;
  const costById = useMemo(() => new Map(safeItems.map((i) => [i.id, Number(i.costPrice) || 0])), [safeItems]);
  const priceById = useMemo(() => new Map(safeItems.map((i) => [i.id, Number(i.unitPrice) || 0])), [safeItems]);
  const categoryById = useMemo(() => new Map(safeItems.map((i) => [i.id, i.category || 'Uncategorized'])), [safeItems]);
  // A movement out of stock to a customer (sales and credit sales); transfers and opening balances are not sales.
  const isSale = (tx: any) =>
    ledgerDirection(tx) === 'out' && (tx?.type === 'sale' || tx?.type === 'outbound' || tx?.referenceType === 'sale');
  const txTime = (tx: any) => new Date(tx?.createdAt || 0).getTime();
  const saleCost = (tx: any) => Math.abs(Number(tx?.quantity) || 0) * (Number(tx?.unitCost) || costById.get(tx?.itemId) || 0);

  const soldPrice = useMemo(() => {
    const m = new Map<string, number>();
    for (const sale of loadSales(safeBusinessType)) for (const l of sale.lines) m.set(`${sale.receiptNo}|${l.itemId}`, l.unitPrice);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeBusinessType, safeTransactions]);

  const salesStats = useMemo(() => {
    const now = Date.now();
    let cogs = 0;
    let revenue = 0;
    let prevCogs = 0;
    const byCategory = new Map<string, number>();
    for (const tx of safeTransactions) {
      if (!isSale(tx)) continue;
      const age = now - txTime(tx);
      if (age < 0) continue;
      if (age <= periodDays * DAY) {
        const c = saleCost(tx);
        cogs += c;
        // Revenue at the price actually charged (Quick Sale keeps it), else the item's current price.
        const charged = soldPrice.get(`${tx?.referenceId}|${tx?.itemId}`);
        revenue += Math.abs(Number(tx?.quantity) || 0) * (charged ?? (priceById.get(tx?.itemId) || 0));
        const cat = categoryById.get(tx.itemId) || 'Uncategorized';
        byCategory.set(cat, (byCategory.get(cat) || 0) + c);
      } else if (age <= 2 * periodDays * DAY) {
        prevCogs += saleCost(tx);
      }
    }
    return { cogs, revenue, prevCogs, byCategory };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeTransactions, periodDays, costById, priceById, categoryById, soldPrice]);

  const dailyCogs = salesStats.cogs / periodDays;
  // Turnover = cost of goods sold per year / stock held at cost. Days of supply = stock at cost / daily COGS.
  const turnoverRatio = totalCost > 0 && dailyCogs > 0 ? Number(((dailyCogs * 365) / totalCost).toFixed(1)) : 0;
  const daysOfSupply = dailyCogs > 0 ? Math.round(totalCost / dailyCogs) : null;
  const turnoverChangePct = salesStats.prevCogs > 0 ? ((salesStats.cogs - salesStats.prevCogs) / salesStats.prevCogs) * 100 : null;
  // Target: hold no more than lead time + cover days of stock for this business model.
  const targetDays = profile.reorder.defaultLeadTimeDays + profile.reorder.coverDays;
  const targetTurns = Number((365 / Math.max(1, targetDays)).toFixed(1));

  // Chart Colors (harmonious palette that shines on both white and dark themes)
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#334155' : '#e2e8f0';
  const textColor = isDark ? '#94a3b8' : '#475569';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#cbd5e1';

  const tooltipContentStyle = useMemo(() => ({ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: '1rem', fontSize: '11px', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }), [tooltipBg, tooltipBorder]);
  const tooltipContentStyleSm = useMemo(() => ({ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: '1rem', fontSize: '11px' }), [tooltipBg, tooltipBorder]);
  const legendWrapperStyle = useMemo(() => ({ fontSize: '11px', paddingTop: '10px' }), []);
  const legendWrapperStyleSm = useMemo(() => ({ fontSize: '10px', paddingTop: '10px' }), []);
  const chartMarginTall = useMemo(() => ({ top: 10, right: 10, left: -20, bottom: 20 }), []);
  const chartMargin = useMemo(() => ({ top: 10, right: 10, left: -20, bottom: 5 }), []);

  const turnoverTooltipFmt = useCallback((val: any, name: any) => [fmt(safeT('rp_turns_value'), [val]), name === 'turnoverRate' ? safeT('rp_actual_turnover') : safeT('rp_target_turnover')], [safeT]);
  const turnoverLegendFmt = useCallback((value: any) => (value === 'turnoverRate' ? safeT('rp_actual_turnover') : safeT('rp_target_turnover')), [safeT]);
  const seasonalTooltipFmt = useCallback((val: any, name: any) => [fmt(safeT('rp_units_value'), [val]), name === 'actualDemand' ? safeT('rp_units_sold') : name === 'forecastedDemand' ? safeT('rp_forecast') : safeT('rp_safety_buffer')], [safeT]);
  const seasonalLegendFmt = useCallback((value: any) => (value === 'actualDemand' ? safeT('rp_units_sold') : value === 'forecastedDemand' ? safeT('rp_forecast') : safeT('rp_safety_buffer')), [safeT]);
  const velocityTooltipFmt = useCallback((val: any, name: any) => [fmt(safeT('rp_units_value'), [val]), name === 'inbound' ? safeT('rp_units_received') : safeT('rp_units_out')], [safeT]);
  const velocityLegendFmt = useCallback((value: any) => (value === 'inbound' ? safeT('rp_units_received') : safeT('rp_units_out')), [safeT]);
  const valuationTooltipFmt = useCallback((val: any) => [fmt(safeT('barcode_etb'), [Number(val || 0).toLocaleString()]), safeT('rp_stock_value')], [safeT]);
  const supermarketTooltipFmt = useCallback((val: any) => [fmt(safeT('rp_units_sold_value'), [val]), safeT('rp_volume')], [safeT]);
  const storeUtilTooltipFmt = useCallback((val: any, name: any) => [name === 'capacityPct' ? `${val}%` : fmt(safeT('rp_units_value'), [val]), name === 'capacityPct' ? safeT('rp_capacity_used') : safeT('rp_units_in_stock')], [safeT]);


  // 1. Turnover by category, from sales in the selected period
  const turnoverByCategory = useMemo(() => {
    const stockCost = new Map<string, number>();
    safeItems.forEach((item) => {
      const c = item?.category || 'Uncategorized';
      stockCost.set(c, (stockCost.get(c) || 0) + (Number(item?.quantity) || 0) * (Number(item?.costPrice) || 0));
    });
    const data = Array.from(stockCost.entries()).map(([category, cost]) => {
      const sold = salesStats.byCategory.get(category) || 0;
      const turnRate = cost > 0 ? Number((((sold / periodDays) * 365) / cost).toFixed(1)) : 0;
      return {
        category: category.length > 15 ? category.slice(0, 14) + '…' : category,
        fullCategory: category,
        turnoverRate: turnRate,
        benchmark: targetTurns,
        daysSales: turnRate > 0 ? Math.round(365 / turnRate) : 0,
      };
    });
    return data.length > 0
      ? data
      : [{ category: safeT('rp_no_data'), fullCategory: safeT('rp_no_data'), turnoverRate: 0, benchmark: 0, daysSales: 0 }];
  }, [safeItems, salesStats, periodDays, targetTurns, safeT]);

  // Month buckets ending with the current month.
  const monthBuckets = (count: number) => {
    const now = new Date();
    return Array.from({ length: count }, (_, k) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (count - 1 - k), 1);
      return { key: `${d.getFullYear()}-${d.getMonth()}`, month: d.toLocaleString(undefined, { month: 'short' }) };
    });
  };
  const monthKey = (tx: any) => {
    const d = new Date(tx?.createdAt || 0);
    return `${d.getFullYear()}-${d.getMonth()}`;
  };

  // 2. Demand trend: units sold per month for the last 12 months, a 3-month moving-average
  //    forecast, and the safety buffer this business model keeps.
  const seasonalDemandData = useMemo(() => {
    const buckets = monthBuckets(12);
    const sold = new Map<string, number>();
    for (const tx of safeTransactions) {
      if (!isSale(tx)) continue;
      const k = monthKey(tx);
      sold.set(k, (sold.get(k) || 0) + Math.abs(Number(tx.quantity) || 0));
    }
    const actual = buckets.map((b) => sold.get(b.key) || 0);
    return buckets.map((b, idx) => {
      const window = actual.slice(Math.max(0, idx - 3), idx);
      const forecast = window.length ? Math.round(window.reduce((x, y) => x + y, 0) / window.length) : actual[idx];
      return {
        month: b.month,
        actualDemand: actual[idx],
        forecastedDemand: forecast,
        safetyStock: Math.round(forecast * profile.reorder.safetyFactor),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeTransactions, profile.reorder.safetyFactor]);

  // 3. Units received vs units sent out, per month for the last 6 months (transfers and opening balances excluded).
  const movementVelocityData = useMemo(() => {
    const buckets = monthBuckets(6);
    const inb = new Map<string, number>();
    const outb = new Map<string, number>();
    for (const tx of safeTransactions) {
      if (tx?.type === 'transfer' || tx?.type === 'initial' || tx?.referenceType === 'initial') continue;
      const q = signedLedgerQuantity(tx);
      const k = monthKey(tx);
      if (q > 0) inb.set(k, (inb.get(k) || 0) + q);
      else if (q < 0) outb.set(k, (outb.get(k) || 0) - q);
    }
    return buckets.map((b) => {
      const inbound = Math.round(inb.get(b.key) || 0);
      const outbound = Math.round(outb.get(b.key) || 0);
      return { month: b.month, inbound, outbound, netChange: inbound - outbound };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeTransactions]);

  // 4. Category Valuation Distribution
  const categoryValuationData = useMemo(() => {
    const catMap: Record<string, number> = {};
    safeItems.forEach((i) => {
      const name = i?.category || 'Uncategorized';
      catMap[name] = (catMap[name] || 0) + (Number(i?.quantity) || 0) * (Number(i?.unitPrice) || 0);
    });
    const data = Object.entries(catMap).map(([name, value]) => ({
      name,
      value: Math.round(value),
    }));
    const total = data.reduce((sum, d) => sum + d.value, 0);
    return data.length > 0 && total > 0 ? data : [{ name: safeT('rp_no_data'), value: 1 }];
  }, [safeItems, safeT]);

  // 5. Industry-Specific Deep Analytics
  const pharmacyExpiryTiers = useMemo(() => {
    const nowMs = Date.now();
    const tiers = [
      { tier: safeT('rp_exp_30'), count: 0, atRiskVal: 0, color: '#ef4444' },
      { tier: safeT('rp_exp_60'), count: 0, atRiskVal: 0, color: '#f59e0b' },
      { tier: safeT('rp_exp_90'), count: 0, atRiskVal: 0, color: '#3b82f6' },
      { tier: safeT('rp_exp_180'), count: 0, atRiskVal: 0, color: '#10b981' },
      { tier: safeT('rp_exp_long'), count: 0, atRiskVal: 0, color: '#8b5cf6' },
    ];
    safeItems.forEach((item) => {
      if (!item?.expiryDate) return;
      const daysLeft = Math.ceil((new Date(item.expiryDate).getTime() - nowMs) / (1000 * 3600 * 24));
      const val = Math.round((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0));
      if (daysLeft <= 30) {
        tiers[0].count += 1;
        tiers[0].atRiskVal += val;
      } else if (daysLeft <= 60) {
        tiers[1].count += 1;
        tiers[1].atRiskVal += val;
      } else if (daysLeft <= 90) {
        tiers[2].count += 1;
        tiers[2].atRiskVal += val;
      } else if (daysLeft <= 180) {
        tiers[3].count += 1;
        tiers[3].atRiskVal += val;
      } else {
        tiers[4].count += 1;
        tiers[4].atRiskVal += val;
      }
    });
    return tiers;
  }, [safeItems, safeT]);

  const supermarketDayDemand = useMemo(() => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const buckets = days.map((day) => ({ day, volume: 0, peakHourCounts: {} as Record<string, number> }));
    safeTransactions.forEach((tx: any) => {
      const d = tx?.createdAt ? new Date(tx.createdAt) : null;
      if (!d || isNaN(d.getTime())) return;
      const b = buckets[d.getDay()];
      b.volume += Math.abs(Number(tx?.quantity) || 0);
      const h = `${String(d.getHours()).padStart(2, '0')}:00`;
      b.peakHourCounts[h] = (b.peakHourCounts[h] || 0) + 1;
    });
    return buckets.map((b) => {
      const peakHour = Object.entries(b.peakHourCounts).sort((a, c) => c[1] - a[1])[0]?.[0] || '—';
      return { day: b.day, volume: b.volume, peakHour };
    });
  }, [safeTransactions]);

  // Stock held at each month end (units) against the total capacity of all locations.
  const storeBayUtilizationHistory = useMemo(() => {
    const buckets = monthBuckets(6);
    const capacity = (Array.isArray(locations) ? locations : []).reduce((s2, l) => s2 + (Number(l?.capacity) || 0), 0);
    const nowUnits = safeItems.reduce((s2, i) => s2 + (Number(i?.quantity) || 0), 0);
    // Walk back from today's stock, undoing movements after each month end.
    const sorted = [...safeTransactions].filter((tx) => tx?.type !== 'transfer').sort((x, y) => txTime(y) - txTime(x));
    let units = nowUnits;
    let idx = 0;
    const closing: number[] = [];
    for (let k = buckets.length - 1; k >= 0; k--) {
      const [yy, mm] = buckets[k].key.split('-').map(Number);
      const monthEnd = new Date(yy, mm + 1, 1).getTime();
      while (idx < sorted.length && txTime(sorted[idx]) >= monthEnd) {
        units -= signedLedgerQuantity(sorted[idx]);
        idx++;
      }
      closing[k] = Math.max(0, Math.round(units));
    }
    return buckets.map((b, k) => ({
      month: b.month,
      baysOccupied: closing[k],
      totalWeightTons: 0,
      capacityPct: capacity > 0 ? Math.round((closing[k] / capacity) * 100) : 0,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeItems, safeTransactions, locations]);

  const shopSizeSellThrough = useMemo(() => {
    // Live-derived: aggregate real inventory SKUs by size variant.
    const bySize = new Map<string, { stock: number; minAlert: number }>();
    safeItems.forEach((item) => {
      const size = (item?.size || '').trim();
      if (!size) return;
      const cur = bySize.get(size) || { stock: 0, minAlert: 0 };
      cur.stock += Number(item?.quantity) || 0;
      cur.minAlert += Number(item?.minStockAlert) || 0;
      bySize.set(size, cur);
    });
    if (bySize.size === 0) return [];
    const maxStock = Math.max(...Array.from(bySize.values()).map((v) => v.stock), 1);
    return Array.from(bySize.entries())
      .map(([size, v]) => {
        const soldPct = Math.max(0, Math.min(100, Math.round(100 - (v.stock / maxStock) * 100)));
        let demandIndex = 'Moderate';
        if (v.stock <= 0) demandIndex = 'Critical Spike';
        else if (v.stock <= v.minAlert) demandIndex = 'Critical Spike';
        else if (v.stock >= maxStock * 0.8) demandIndex = 'Overstocked';
        else if (v.stock <= maxStock * 0.4) demandIndex = 'High';
        return { size, stock: v.stock, soldPct, demandIndex };
      })
      .sort((a, b) => a.size.localeCompare(b.size));
  }, [safeItems]);

  const minimarketPeakHours = useMemo(() => {
    const slots = [
      { slot: safeT('rp_slot_breakfast'), range: [6, 9], count: 0, topItems: {} as Record<string, number> },
      { slot: safeT('rp_slot_morning'), range: [9, 12], count: 0, topItems: {} as Record<string, number> },
      { slot: safeT('rp_slot_lunch'), range: [12, 14], count: 0, topItems: {} as Record<string, number> },
      { slot: safeT('rp_slot_afternoon'), range: [14, 17], count: 0, topItems: {} as Record<string, number> },
      { slot: safeT('rp_slot_evening'), range: [17, 21], count: 0, topItems: {} as Record<string, number> },
    ];
    safeTransactions.forEach((tx: any) => {
      const d = tx?.createdAt ? new Date(tx.createdAt) : null;
      if (!d || isNaN(d.getTime())) return;
      const h = d.getHours();
      const slot = slots.find((s) => h >= s.range[0] && h < s.range[1]);
      if (!slot) return;
      slot.count += 1;
      const name = tx?.itemName || tx?.sku;
      if (name) slot.topItems[name] = (slot.topItems[name] || 0) + 1;
    });
    return slots.map((s) => {
      const topItem = Object.entries(s.topItems).sort((a, c) => c[1] - a[1])[0]?.[0] || '—';
      return { slot: s.slot, count: s.count, topItem };
    });
  }, [safeTransactions]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 pb-12 transition-colors">
      {/* Top Banner & Title Bar */}
      <div className="terit-glass rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              {safeT('nav_reports')}
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {safeT('reports_subtitle')}
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto">
          {/* Time range selector */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
            {(['30d', '90d', '12m'] as const).map((range) => (
              <button
                key={range}
                onClick={() => setTimeRange(range)}
                className={`px-2.5 py-1 rounded-lg font-mono font-semibold transition-all ${
                  timeRange === range
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {range.toUpperCase()}
              </button>
            ))}
          </div>

          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-300 dark:border-slate-700 transition-colors"
            title={safeT('reports_print_btn')}
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span className="hidden sm:inline">{safeT('reports_print_btn')}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Turnover Ratio */}
        <div className="min-w-0 terit-glass rounded-2xl p-4 sm:p-5 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate">{safeT('total_turnover')}</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold shrink-0">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-black font-mono tracking-tight text-slate-900 dark:text-white tabular-nums">
            {turnoverRatio}x <span className="text-xs font-normal text-slate-500">/ {safeT('per_year_short')}</span>
          </div>
          <div
            className={`mt-1 flex items-center gap-1 text-[11px] font-semibold truncate ${
              turnoverChangePct === null ? 'text-slate-500' : turnoverChangePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            <span>
              {salesStats.cogs === 0
                ? safeT('reports_no_sales_period')
                : turnoverChangePct === null
                  ? fmt(safeT('reports_target_turns'), [targetTurns])
                  : fmt(safeT('reports_vs_previous'), [`${turnoverChangePct >= 0 ? '+' : ''}${turnoverChangePct.toFixed(1)}%`])}
            </span>
          </div>
        </div>

        {/* Days Sales of Inventory (DSI) */}
        <div className="min-w-0 terit-glass rounded-2xl p-4 sm:p-5 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate">{safeT('reports_days_supply')}</span>
            <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold shrink-0">
              <Clock className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-black font-mono tracking-tight text-slate-900 dark:text-white tabular-nums">
            {daysOfSupply ?? '—'} <span className="text-xs font-normal text-slate-500">{safeT('reports_days_unit')}</span>
          </div>
          <div
            className={`mt-1 text-[11px] truncate ${
              daysOfSupply !== null && daysOfSupply > targetDays * 1.5 ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {fmt(safeT('reports_target_days'), [targetDays])}
          </div>
        </div>

        {/* Gross Margin Potential */}
        <div className="min-w-0 terit-glass rounded-2xl p-4 sm:p-5 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate">{safeT('gross_margin')}</span>
            <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold shrink-0">
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-black font-mono tracking-tight text-slate-900 dark:text-white tabular-nums">
            {salesStats.revenue > 0
              ? (((salesStats.revenue - salesStats.cogs) / salesStats.revenue) * 100).toFixed(1)
              : totalValuation > 0
                ? (((totalValuation - totalCost) / totalValuation) * 100).toFixed(1)
                : 0}
            %
          </div>
          <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 truncate">
            {salesStats.revenue > 0
              ? fmt(safeT('reports_sales_in_period'), [Math.round(salesStats.revenue).toLocaleString()])
              : fmt(safeT('reports_margin_on_stock'), [Math.round(totalValuation - totalCost).toLocaleString()])}
          </div>
        </div>

        {/* Stockout Risk Level */}
        <div className="min-w-0 terit-glass rounded-2xl p-4 sm:p-5 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate">{safeT('reports_stock_health')}</span>
            <div className="w-7 h-7 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center font-bold shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-black font-mono tracking-tight text-slate-900 dark:text-white tabular-nums">
            {lowStockCount}{' '}
            <span className="text-xs font-normal text-slate-500">{safeT('reports_at_risk')}</span>
          </div>
          <div className={`mt-1 text-[11px] font-semibold truncate ${lowStockCount > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {lowStockCount > 0 ? safeT('requires_restock') : safeT('all_items_safe')}
          </div>
        </div>
      </div>

      {/* Main Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* CHART 1: Stock Turnover Rate by Category */}
        <div className="min-w-0 terit-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-500" />
                <span>{safeT('reports_chart_turnover_title')}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {safeT('reports_chart_turnover_desc')}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400">{safeT('reports_times_per_year')}</span>
          </div>

          <div className="h-64 sm:h-72 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={1}>
              <BarChart data={turnoverByCategory} margin={chartMarginTall}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="category" stroke={textColor} fontSize={10} tickLine={false} interval={0} angle={-15} textAnchor="end" />
                <YAxis stroke={textColor} fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipContentStyle}
                  formatter={turnoverTooltipFmt}
                />
                <Legend
                  wrapperStyle={legendWrapperStyle}
                  formatter={turnoverLegendFmt}
                />
                <Bar isAnimationActive={false} dataKey="turnoverRate" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={40} />
                <Bar isAnimationActive={false} dataKey="benchmark" fill="#94a3b8" radius={[6, 6, 0, 0]} maxBarSize={40} opacity={0.6} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* CHART 2: Seasonal Demand Trends */}
        <div className="min-w-0 terit-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-500" />
                <span>{safeT('reports_sales_forecast_title')}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {safeT(currentBiz.titleKey)}
              </p>
            </div>
            <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">
              {safeT('reports_last_12m_sold')}
            </span>
          </div>

          <div className="h-64 sm:h-72 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={1}>
              <ComposedChart data={seasonalDemandData} margin={chartMargin}>
                <defs>
                  <linearGradient id="actualGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="forecastGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="month" stroke={textColor} fontSize={10} tickLine={false} />
                <YAxis stroke={textColor} fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipContentStyle}
                  formatter={seasonalTooltipFmt}
                />
                <Legend
                  wrapperStyle={legendWrapperStyle}
                  formatter={seasonalLegendFmt}
                />
                <Area isAnimationActive={false} type="monotone" dataKey="actualDemand" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#actualGradient)" />
                <Area isAnimationActive={false} type="monotone" dataKey="forecastedDemand" stroke="#f59e0b" strokeWidth={2} strokeDasharray="4 4" fillOpacity={1} fill="url(#forecastGradient)" />
                <Line isAnimationActive={false} type="monotone" dataKey="safetyStock" stroke="#ef4444" strokeWidth={1.5} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* CHART 3: Inbound vs Outbound Movement Velocity */}
        <div className="min-w-0 terit-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-500" />
                <span>{safeT('reports_chart_velocity_title')}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {safeT('reports_velocity_ledger_desc')}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400">{safeT('reports_past_6_months')}</span>
          </div>

          <div className="h-64 sm:h-72 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={1}>
              <BarChart data={movementVelocityData} margin={chartMargin}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="month" stroke={textColor} fontSize={10} tickLine={false} />
                <YAxis stroke={textColor} fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipContentStyleSm}
                  formatter={velocityTooltipFmt}
                />
                <Legend
                  wrapperStyle={legendWrapperStyle}
                  formatter={velocityLegendFmt}
                />
                <Bar isAnimationActive={false} dataKey="inbound" fill="#3b82f6" radius={[6, 6, 0, 0]} maxBarSize={36} />
                <Bar isAnimationActive={false} dataKey="outbound" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* CHART 4: Category Stock Valuation Distribution */}
        <div className="min-w-0 terit-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Package className="w-4 h-4 text-purple-500" />
                <span>{safeT('category_valuation_title')}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {safeT('reports_chart_valuation_desc')}
              </p>
            </div>
            <span className="text-[11px] font-mono text-purple-700 dark:text-purple-400 font-bold">
              {fmt(t('barcode_etb'), [totalValuation.toLocaleString(undefined, { maximumFractionDigits: 0 })])}</span>
          </div>

          <div className="h-64 sm:h-72 w-full pt-2 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={1}>
              <PieChart>
                <Pie isAnimationActive={false}
                  data={categoryValuationData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={95}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {categoryValuationData.map((_entry, index) => (
                    <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipContentStyleSm}
                  formatter={valuationTooltipFmt}
                />
                <Legend
                  wrapperStyle={legendWrapperStyleSm}
                  layout="horizontal"
                  align="center"
                  verticalAlign="bottom"
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* EXTENSIVE STORE CUSTOMIZATION SECTION */}
      <div className="terit-glass rounded-3xl p-5 sm:p-6 space-y-5 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800/80 pb-4">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25 flex items-center justify-center shrink-0">
              {safeBusinessType === 'pharmacy' && <ShieldCheck className="w-5 h-5 text-rose-500" />}
              {safeBusinessType === 'building' && <Building2 className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
              {safeBusinessType === 'supermarket' && <ShoppingCart className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
              {safeBusinessType === 'minimarket' && <Store className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
              {safeBusinessType === 'store' && <Warehouse className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
              {safeBusinessType === 'shop' && <ShoppingBag className="w-5 h-5 text-purple-600 dark:text-purple-400" />}
              {safeBusinessType === 'other' && <Building className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>{safeT(currentBiz.titleKey)} · {safeT('reports_operational_intel')}</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-800 dark:text-amber-300 border border-amber-500/25 whitespace-nowrap">
                  {safeT('reports_custom_metrics')}
                </span>
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {safeT('reports_industry_desc')}
              </p>
            </div>
          </div>
        </div>

        {/* 1. Pharmacy Specific Analytics */}
        {safeBusinessType === 'pharmacy' && (
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">{t('reports_efda_medication_expiry_timeline_at')}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
              {pharmacyExpiryTiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-2xl terit-glass-sub space-y-2"
                >
                  <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    {tier.tier}
                  </div>
                  <div className="text-xl font-black font-mono tabular-nums" style={{ color: tier.color }}>
                    {fmt(t('barcode_etb'), [tier.atRiskVal.toLocaleString()])}</div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                    {fmt(t('reports_affected'), [tier.count, tier.count === 1 ? t('rp_batch_one') : t('rp_batch_many')])}</div>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-800/40 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>{t('reports_efda_clinical_advisory')}</strong>{' '}{t('reports_prioritize_fefo_dispensing_for_batches')}</span>
              </div>
              <button
                onClick={() => onOpenCreatePO && onOpenCreatePO()}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >{t('reports_create_advance_po')}</button>
            </div>
          </div>
        )}

        {/* 1B. Building Materials Yard Analytics */}
        {safeBusinessType === 'building' && (
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">{t('reports_structural_yard_material_value_cement')}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {categoryValuationData.map((cat, idx) => (
                <div key={idx} className="p-4 rounded-2xl terit-glass-sub space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">{cat.name}</div>
                  <div className="text-xl font-black font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                    {fmt(t('barcode_etb'), [cat.value.toLocaleString()])}</div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400 font-mono">
                    {totalValuation > 0 ? `${Math.round((cat.value / totalValuation) * 100)}% of yard capital` : t('reports_yard_allocation')}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-800/40 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>{t('reports_yard_advisory')}</strong>{' '}{t('reports_keep_portland_50kg_cement_stacked')}</span>
              </div>
              <button
                onClick={() => onOpenCreatePO && onOpenCreatePO()}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >{t('reports_restock_cement_rebar_po')}</button>
            </div>
          </div>
        )}

        {/* 2. Supermarket Specific Analytics */}
        {safeBusinessType === 'supermarket' && (
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">{t('reports_day_of_week_shopping_traffic')}</h4>
            <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={1}>
              <BarChart data={supermarketDayDemand} margin={chartMargin}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="day" stroke={textColor} fontSize={10} tickLine={false} />
                  <YAxis stroke={textColor} fontSize={10} tickLine={false} />
                  <Tooltip
                    contentStyle={tooltipContentStyleSm}
                    formatter={supermarketTooltipFmt}
                  />
                  <Bar isAnimationActive={false} dataKey="volume" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={45} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-500">{t('reports_peak_retail_traffic_occurs_friday')}</p>
          </div>
        )}

        {/* 3. Wholesale Store / Depot Specific Analytics */}
        {safeBusinessType === 'store' && (
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">{t('reports_pallet_bay_utilization_floor_load')}</h4>
            <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={1}>
              <AreaChart data={storeBayUtilizationHistory} margin={chartMargin}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="month" stroke={textColor} fontSize={10} tickLine={false} />
                <YAxis stroke={textColor} fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipContentStyleSm}
                  formatter={storeUtilTooltipFmt}
                />
                <Area isAnimationActive={false} type="monotone" dataKey="capacityPct" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.2} strokeWidth={2} />
                <Area isAnimationActive={false} type="monotone" dataKey="baysOccupied" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.1} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* 4. Boutique / Retail Shop Specific Analytics */}
        {safeBusinessType === 'shop' && (
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">{t('reports_size_variant_sell_through_matrix')}</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {shopSizeSellThrough.map((sz, i) => (
                <div key={i} className="p-3.5 rounded-2xl terit-glass-sub text-center space-y-1">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">{fmt(t('reports_size'), [sz.size])}</div>
                  <div className="text-xl font-bold font-mono text-slate-900 dark:text-white">{sz.soldPct}%</div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400 font-mono">{t('reports_sell_through')}</div>
                  <div className={`text-[10px] font-bold ${sz.demandIndex === 'Critical Spike' ? 'text-rose-600 dark:text-rose-400' : sz.demandIndex === 'Overstocked' ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {t(DEMAND_LABEL_KEYS[sz.demandIndex] || 'demand_moderate')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. Minimarket Specific Analytics */}
        {safeBusinessType === 'minimarket' && (
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">{t('reports_hourly_checkout_distribution_morning_evening')}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {minimarketPeakHours.map((slot, i) => (
                <div key={i} className="p-4 rounded-2xl terit-glass-sub space-y-1.5">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-200">{slot.slot}</div>
                  <div className="text-xl font-bold font-mono text-amber-700 dark:text-amber-400">{fmt(t('reports_transactions'), [slot.count])}</div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">{t('reports_top_basket')}{' '}<span className="text-slate-800 dark:text-slate-200 font-semibold">{slot.topItem}</span></div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 6. Other Commercial Enterprise */}
        {safeBusinessType === 'other' && (
          <div className="p-4 rounded-2xl terit-glass-sub space-y-2 text-xs">
            <h4 className="font-bold text-slate-900 dark:text-white">{t('reports_commercial_enterprise_inventory_health_index')}</h4>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed text-[11px]">{t('reports_active_stock_valuation_across_branches')}{' '}<span className="font-mono font-bold text-slate-900 dark:text-white">{fmt(t('barcode_etb'), [totalValuation.toLocaleString()])}</span> ({totalUnits.toLocaleString()}{' '}{t('reports_units')}{' '}{lowStockCount > 0 ? fmt(t('reports_skus_need_restock'), [lowStockCount]) : t('reports_all_tracked_skus_meet_minimum')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
