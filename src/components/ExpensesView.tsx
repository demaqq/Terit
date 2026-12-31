import React, { useEffect, useMemo, useState } from 'react';
import { Wallet, Plus, Trash2 } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useToast } from './Toast';
import { fmt } from '../i18n/fmt';
import { useFormatDate } from '../lib/dates';
import { EXPENSE_CATEGORIES, loadExpenses, saveExpenses, localDay, type Expense, type ExpenseCategory, type ExpensePayment } from '../lib/expenses';
import { summariseSales } from '../lib/salesSummary';
import { savePhoto, deletePhoto } from '../lib/photos';
import { ReceiptPhotoPicker, ReceiptPhotoLink } from './ReceiptPhoto';
import { useActiveStaff } from '../lib/staff';

const money = (n: number) => Math.round(n).toLocaleString();

/** Shop expenses (rent, salaries, utilities…) and the month's true profit: sales profit minus expenses. */
export const ExpensesView: React.FC = () => {
  const { items, transactions, businessType, t } = useInventory();
  const { toast } = useToast();
  const fd = useFormatDate();
  const staff = useActiveStaff();
  const [list, setList] = useState<Expense[]>(() => loadExpenses(businessType));
  useEffect(() => setList(loadExpenses(businessType)), [businessType]);
  // Expenses recorded or deleted on another device of this account (cloud sync).
  useEffect(() => {
    const onCloud = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.kind === 'expenses' && d?.biz === businessType) setList(loadExpenses(businessType));
    };
    window.addEventListener('terit:cloud-records', onCloud);
    return () => window.removeEventListener('terit:cloud-records', onCloud);
  }, [businessType]);

  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('rent');
  const [date, setDate] = useState(localDay());
  const [payment, setPayment] = useState<ExpensePayment>('cash');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  // A recorded expense is deleted only on a second, explicit tap: one stray tap must not lose it.
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const monthList = useMemo(() => list.filter((e) => e.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date)), [list, month]);
  const spent = monthList.reduce((s, e) => s + e.amount, 0);
  const byCat = EXPENSE_CATEGORIES.map((c) => [c, monthList.filter((e) => e.category === c).reduce((s, e) => s + e.amount, 0)] as const).filter(([, v]) => v > 0);
  const sales = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    return summariseSales(businessType, items, transactions, new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime());
  }, [month, businessType, items, transactions]);
  const net = sales.profit - spent;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast(t('adjust_amount_invalid'), 'error');
      return;
    }
    const id = `exp-${Date.now()}`;
    let photoId: string | undefined;
    if (photo && (await savePhoto(id, photo))) photoId = id;
    // Start from what is saved now, not this screen's copy: another tab may have added one since.
    const next = [{ id, date, category, amount: amt, payment, note: note.trim() || undefined, recordedBy: staff?.name, receiptPhoto: photoId }, ...loadExpenses(businessType)];
    if (!saveExpenses(businessType, next)) {
      toast(t('photo_storage_full'), 'error');
      return;
    }
    setList(next);
    setAmount('');
    setNote('');
    setPhoto(null);
    toast(fmt(t('exp_added_toast'), [money(amt), t(`exp_cat_${category}`)]), 'success');
  };
  const remove = (x: Expense) => {
    setConfirmRemoveId(null);
    const next = loadExpenses(businessType).filter((e) => e.id !== x.id);
    saveExpenses(businessType, next);
    if (x.receiptPhoto) void deletePhoto(x.receiptPhoto);
    setList(next);
  };

  const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500';

  return (
    <div className="space-y-5 pb-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-amber-600" />
            {t('nav_expenses')}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t('exp_subtitle')}</p>
        </div>
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label={t('exp_month')} className={`${inputCls} sm:w-44`} />
      </div>

      {/* The month's true profit */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          [t('exp_sales_month'), sales.total, ''],
          [t('exp_gross_profit'), sales.profit, 'text-emerald-700 dark:text-emerald-400'],
          [t('exp_spent_month'), spent, 'text-rose-700 dark:text-rose-400'],
          [t('exp_net_profit'), net, net >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'],
        ].map(([label, value, tone]) => (
          <div key={label as string} className="terit-glass rounded-2xl p-4 min-w-0">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</div>
            <div className={`mt-1 text-xl sm:text-2xl font-bold tabular-nums break-words ${tone}`}>
              {money(value as number)} <span className="text-xs font-medium text-slate-500">{t('currency_etb')}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,380px)_1fr] gap-4 items-start">
        {/* Add an expense */}
        <form onSubmit={add} className="terit-glass rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('exp_add_title')}</h2>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 space-y-1">
              <span>{t('exp_amount')}</span>
              <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} required />
            </label>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 space-y-1">
              <span>{t('exp_date')}</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} required />
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('category_label')}>
            {EXPENSE_CATEGORIES.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={category === c} onClick={() => setCategory(c)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${category === c ? 'bg-amber-500 border-amber-500 text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-500'}`}>
                {t(`exp_cat_${c}`)}
              </button>
            ))}
          </div>
          <select value={payment} onChange={(e) => setPayment(e.target.value as ExpensePayment)} aria-label={t('payment_method_received')} className={inputCls}>
            {(['cash', 'telebirr', 'cbe_birr', 'bank_transfer'] as ExpensePayment[]).map((p) => (
              <option key={p} value={p}>{t(`qs_pay_${p}`)}</option>
            ))}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('exp_note_ph')} aria-label={t('exp_note_ph')} className={inputCls} maxLength={160} />
          <ReceiptPhotoPicker value={photo} onChange={setPhoto} />
          <button type="submit" className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold cursor-pointer">
            <Plus className="w-4 h-4" />
            {t('exp_add_btn')}
          </button>
        </form>

        {/* The month's expenses */}
        <div className="terit-glass rounded-2xl p-4 space-y-3 min-w-0">
          {byCat.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {byCat.map(([c, v]) => (
                <span key={c} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs tabular-nums">
                  {t(`exp_cat_${c}`)} · <strong>{money(v)}</strong>
                </span>
              ))}
            </div>
          )}
          {monthList.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">{t('exp_empty')}</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {monthList.map((e) => (
                <li key={e.id} className="py-2.5 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t(`exp_cat_${e.category}`)} <span className="font-normal text-slate-500">· {t(`qs_pay_${e.payment}`)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                      <span>{fd(e.date)}</span>
                      {e.note && <span>· {e.note}</span>}
                      {e.recordedBy && <span>· {e.recordedBy}</span>}
                      <ReceiptPhotoLink photoId={e.receiptPhoto} />
                    </div>
                  </div>
                  <div className="text-sm font-bold tabular-nums whitespace-nowrap">{fmt(t('barcode_etb'), [money(e.amount)])}</div>
                  {confirmRemoveId === e.id ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" onClick={() => remove(e)} className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer">
                        {t('confirm_delete_btn')}
                      </button>
                      <button type="button" onClick={() => setConfirmRemoveId(null)} className="px-2 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                        {t('cancel_btn')}
                      </button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setConfirmRemoveId(e.id)} aria-label={t('remove_btn')} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
