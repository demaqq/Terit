import React, { useEffect, useMemo, useState } from 'react';
import { ShoppingBag, ArrowRight } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { summariseSales } from '../lib/salesSummary';
import { loadExpenses, localDay } from '../lib/expenses';
import { fmt } from '../i18n/fmt';

const money = (n: number) => Math.round(n).toLocaleString();

/**
 * "How much did I sell today?": sales, profit and the split by payment type. Quick Sale
 * checkouts carry their real prices and payment type; other sales today (credit sales, Stock
 * Out as "Sale", site dispatches) are counted from the ledger at the item's current price.
 */
export const TodaySalesCard: React.FC<{ onSell: () => void }> = ({ onSell }) => {
  const { items, transactions, businessType, t } = useInventory();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    window.addEventListener('terit:sales', bump);
    window.addEventListener('terit:credit-records', bump);
    window.addEventListener('terit:expenses', bump);
    return () => {
      window.removeEventListener('terit:sales', bump);
      window.removeEventListener('terit:credit-records', bump);
      window.removeEventListener('terit:expenses', bump);
    };
  }, []);

  const today = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const sum = summariseSales(businessType, items, transactions, start.getTime());
    const spent = loadExpenses(businessType).filter((e) => e.date === localDay()).reduce((x, e) => x + e.amount, 0);
    return { ...sum, spent, byPay: sum.byPayment };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, transactions, businessType, tick]);

  return (
    <div className="terit-glass rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4">
      <div className="flex-1 min-w-0 grid grid-cols-3 gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('today_sales')}</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold tabular-nums truncate">
            {money(today.total)} <span className="text-xs font-medium text-slate-500">{t('currency_etb')}</span>
          </div>
          <div className="text-[11px] text-slate-500">{fmt(t('today_sales_count'), [today.count])}</div>
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('today_profit')}</div>
          <div className={`mt-1 text-xl sm:text-2xl font-bold tabular-nums truncate ${today.profit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
            {money(today.profit)} <span className="text-xs font-medium text-slate-500">{t('currency_etb')}</span>
          </div>
          {today.spent > 0 && (
            <div className="text-[11px] text-slate-500 tabular-nums">{fmt(t('today_after_expenses'), [money(today.profit - today.spent)])}</div>
          )}
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('today_by_payment')}</div>
          {today.byPay.length === 0 ? (
            <div className="mt-1 text-[11px] text-slate-500">{t('today_none')}</div>
          ) : (
            <ul className="mt-1 space-y-0.5 text-[11px]">
              {today.byPay.slice(0, 4).map(([pm, amt]) => (
                <li key={pm} className="flex justify-between gap-2 tabular-nums">
                  <span className="truncate">{t(`qs_pay_${pm}`)}</span>
                  <span className="font-semibold">{money(amt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={onSell}
        className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold cursor-pointer"
      >
        <ShoppingBag className="w-4 h-4" />
        {t('qs_sell_btn')}
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
};
