import React, { useMemo, useState } from 'react';
import { X, Search, ScanLine, Minus, Plus, Trash2, ShoppingBag, Banknote, Smartphone, Building, Landmark, NotebookPen } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useToast } from './Toast';
import { backdrop } from '../lib/dismiss';
import { fmt } from '../i18n/fmt';
import { allowsFraction, defaultDueDate, expiryState } from '../data/businessProfiles';
import { loadSales, saveSales, newReceiptNo, type SaleLine, type SalePayment } from '../lib/salesRecords';
import { loadCreditRecords, saveCreditRecords, outstandingForCustomer } from '../lib/creditRecords';
import { cents } from '../lib/debtPayment';
import { localIsoDay } from '../lib/localDay';
import type { CreditRecord } from '../types/inventory';
import { SellerBar } from './SellerBar';
import { CameraScanner } from './CameraScanner';
import { ReceiptPhotoPicker } from './ReceiptPhoto';
import { savePhoto } from '../lib/photos';
import { useActiveStaff, useStaffWithPins } from '../lib/staff';

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/**
 * Quick Sale: tap items, set quantities, pick how the customer paid, confirm. Stock leaves the
 * shelf as "sale" ledger entries, the sale (prices and payment type) is kept for today's totals,
 * and a credit (ዱቤ) sale also opens a credit record for the customer.
 */
export const QuickSaleModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { items, businessType, profile, quickAdjustStock, t } = useInventory();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<(SaleLine & { max: number; unit: string })[]>([]);
  const [payment, setPayment] = useState<SalePayment>('cash');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('+251 9');
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const seller = useActiveStaff();
  const pinStaff = useStaffWithPins();
  const needsSeller = pinStaff.length > 0 && !seller;

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((i) => !i.isBundle || i.quantity > 0)
      .filter((i) => !q || i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q) || (i.barcode || '').includes(q))
      .slice(0, q ? 30 : 12);
  }, [items, search]);

  if (!isOpen) return null;

  const addItem = (id: string) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    if (item.quantity <= 0) {
      toast(fmt(t('adjust_not_enough'), [0, item.unitOfMeasure]), 'error');
      return;
    }
    setLines((prev) => {
      const ex = prev.find((l) => l.itemId === id);
      if (ex) return prev.map((l) => (l.itemId === id ? { ...l, qty: Math.min(l.max, l.qty + 1) } : l));
      return [...prev, { itemId: id, name: item.name, qty: 1, unitPrice: item.unitPrice, unitCost: item.costPrice, max: item.quantity, unit: item.unitOfMeasure }];
    });
    setSearch('');
  };
  const setQty = (id: string, qty: number) => setLines((prev) => prev.map((l) => (l.itemId === id ? { ...l, qty } : l)));
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0);
  const cost = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unitCost) || 0), 0);

  const confirm = async () => {
    if (lines.length === 0) return;
    if (needsSeller) {
      toast(t('seller_required'), 'error');
      return;
    }
    for (const l of lines) {
      const item = items.find((i) => i.id === l.itemId);
      if (!item) continue;
      const qty = Number(l.qty);
      if (!Number.isFinite(qty) || qty <= 0 || !(Number(l.unitPrice) >= 0)) {
        toast(t('adjust_amount_invalid'), 'error');
        return;
      }
      if (!allowsFraction(item.unitOfMeasure, profile) && !Number.isInteger(qty)) {
        toast(t('add_item_error_whole_units'), 'error');
        return;
      }
      if (qty > item.quantity) {
        toast(`${item.name}: ${fmt(t('adjust_not_enough'), [item.quantity, item.unitOfMeasure])}`, 'error');
        return;
      }
      if (profile.expiry.blockExpiredIssue && expiryState(item, profile) === 'expired') {
        toast(`${t('expired_issue_blocked')} (${item.name})`, 'error');
        return;
      }
    }
    let credits: CreditRecord[] | null = null;
    if (payment === 'credit') {
      if (!custName.trim() || custPhone.replace(/\D/g, '').length < 9) {
        toast(t('credit_customer_required'), 'error');
        return;
      }
      credits = loadCreditRecords(businessType);
      const limit = profile.credit.limitPerCustomer;
      const owes = outstandingForCustomer(credits, custName, custPhone);
      if (limit !== null && owes + total > limit) {
        toast(t('credit_limit_exceeded').replace('{limit}', limit.toLocaleString()).replace('{owes}', owes.toLocaleString()), 'error');
        return;
      }
    }

    setSaving(true);
    const receiptNo = newReceiptNo();
    const done: SaleLine[] = [];
    const failed: string[] = [];
    for (const l of lines) {
      const ok = await quickAdjustStock(l.itemId, -Number(l.qty), `${t('qs_sale_reason')} ${receiptNo} · ${t(`qs_pay_${payment}`)}`, receiptNo, 'sale');
      if (ok) done.push({ itemId: l.itemId, name: l.name, qty: Number(l.qty), unitPrice: Number(l.unitPrice), unitCost: l.unitCost });
      else failed.push(l.name);
    }
    if (done.length) {
      // To the cent, like the credit record (3 x 0.10 is 0.30000000000000004 in floating point).
      const saleTotal = cents(done.reduce((s, l) => s + l.qty * l.unitPrice, 0));
      const saleCost = cents(done.reduce((s, l) => s + l.qty * (Number(l.unitCost) || 0), 0));
      const photoId = photo && (await savePhoto(`sale-${receiptNo}`, photo)) ? `sale-${receiptNo}` : undefined;
      saveSales(businessType, [
        { id: `sale-${Date.now()}`, receiptNo, createdAt: new Date().toISOString(), payment, lines: done, total: saleTotal, cost: saleCost, customerName: custName.trim() || undefined, staffName: seller?.name, photoId },
        ...loadSales(businessType),
      ]);
      if (credits) {
        const rec: CreditRecord = {
          id: `cr-${Date.now()}`,
          customerName: custName.trim(),
          customerPhone: custPhone,
          invoiceNumber: receiptNo,
          totalAmount: cents(saleTotal),
          paidAmount: 0,
          remainingAmount: cents(saleTotal),
          dueDate: defaultDueDate(profile),
          status: 'unpaid',
          itemsPurchased: done.map((l) => ({ itemId: l.itemId, itemName: l.name, sku: items.find((i) => i.id === l.itemId)?.sku || '', quantity: l.qty, unitPrice: l.unitPrice })),
          createdAt: localIsoDay(),
        };
        // Re-read: another tab may have recorded a credit sale while the stock was being updated.
        saveCreditRecords(businessType, [rec, ...loadCreditRecords(businessType)]);
      }
      toast(fmt(t('qs_done_toast'), [receiptNo, money(saleTotal)]), 'success');
      if (failed.length) {
        // Keep the lines that could not be taken from stock so the seller sees them.
        toast(fmt(t('qs_partial_failed'), [failed.join(', ')]), 'error');
        setLines((prev) => prev.filter((l) => failed.includes(l.name)));
        setSaving(false);
        return;
      }
      setLines([]);
      setCustName('');
      setCustPhone('+251 9');
      setPayment('cash');
      setPhoto(null);
      onClose();
    }
    setSaving(false);
  };

  const PAYMENTS: [SalePayment, React.ElementType][] = [
    ['cash', Banknote],
    ['telebirr', Smartphone],
    ['cbe_birr', Building],
    ['bank_transfer', Landmark],
    ['credit', NotebookPen],
  ];
  const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500';

  return (
    <div {...backdrop(onClose)} className="fixed inset-0 z-50 flex p-3 sm:p-5 bg-slate-900/55 dark:bg-slate-950/75 backdrop-blur-md overflow-y-auto">
      <div role="dialog" aria-label={t('qs_title')} className="terit-modal rounded-3xl max-w-lg w-full p-5 sm:p-6 relative m-auto max-h-[94dvh] overflow-y-auto space-y-4 text-slate-900 dark:text-slate-100">
        <button onClick={onClose} aria-label={t('close_btn')} className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">
          <X className="w-5 h-5" />
        </button>
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-amber-600" />
            {t('qs_title')}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">{t('qs_subtitle')}</p>
        </div>

        <SellerBar />

        {/* Find items */}
        <div className="space-y-2">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('qs_search_ph')} aria-label={t('qs_search_ph')} className={`${inputCls} pl-9`} />
            </div>
            <button type="button" onClick={() => setScanning(true)} aria-label={t('scan_title')} title={t('scan_title')} className="px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-500 cursor-pointer">
              <ScanLine className="w-5 h-5" />
            </button>
          </div>
          {scanning && (
            <CameraScanner
              onClose={() => setScanning(false)}
              onResult={(code) => {
                setScanning(false);
                const hit = items.find((i) => (i.barcode && i.barcode.trim() === code) || i.sku.trim().toLowerCase() === code.toLowerCase());
                if (hit) addItem(hit.id);
                else {
                  setSearch(code);
                  toast(fmt(t('scan_not_found'), [code]), 'info');
                }
              }}
            />
          )}
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {matches.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => addItem(i.id)}
                disabled={i.quantity <= 0}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-left hover:border-amber-500 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="font-semibold block max-w-[11rem] truncate">{i.name}</span>
                <span className="text-[10px] text-slate-500 tabular-nums">
                  {fmt(t('barcode_etb'), [money(i.unitPrice)])} · {i.quantity} {i.unitOfMeasure}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Cart */}
        {lines.length > 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {lines.map((l) => (
              <div key={l.itemId} className="p-2.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-semibold leading-snug min-w-0">{l.name}</div>
                  <button type="button" onClick={() => setLines((p) => p.filter((x) => x.itemId !== l.itemId))} aria-label={t('remove_btn')} className="p-1 -mt-0.5 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"><Trash2 className="w-4 h-4" /></button>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <label className="flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={l.unitPrice}
                      onChange={(e) => setLines((prev) => prev.map((x) => (x.itemId === l.itemId ? { ...x, unitPrice: Number(e.target.value) } : x)))}
                      aria-label={`${t('unit_price')} ${l.name}`}
                      className="w-20 px-1.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                    <span className="whitespace-nowrap">{t('currency_etb')}/{l.unit}</span>
                  </label>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => setQty(l.itemId, Math.max(1, Number(l.qty) - 1))} aria-label="−" className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"><Minus className="w-3.5 h-3.5" /></button>
                    <input type="number" min="0" step="any" value={l.qty} onChange={(e) => setQty(l.itemId, Number(e.target.value))} aria-label={`${t('ledger_quantity')} ${l.name}`} className="w-12 px-1 py-1 text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold tabular-nums" />
                    <button type="button" onClick={() => setQty(l.itemId, Math.min(l.max, Number(l.qty) + 1))} aria-label="+" className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"><Plus className="w-3.5 h-3.5" /></button>
                  </div>
                  <div className="ml-auto text-sm font-bold tabular-nums whitespace-nowrap">{money((Number(l.qty) || 0) * (Number(l.unitPrice) || 0))}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500 text-center py-3">{t('qs_empty')}</p>
        )}

        {/* Payment */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('payment_method_received')}</div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5" role="radiogroup" aria-label={t('payment_method_received')}>
            {PAYMENTS.map(([pm, Icon]) => (
              <button
                key={pm}
                type="button"
                role="radio"
                aria-checked={payment === pm}
                onClick={() => setPayment(pm)}
                className={`px-2 py-2 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer ${
                  payment === pm ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 hover:border-amber-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t(`qs_pay_${pm}`)}
              </button>
            ))}
          </div>
          {payment !== 'cash' && payment !== 'credit' && <ReceiptPhotoPicker value={photo} onChange={setPhoto} />}
          {payment === 'credit' && (
            <div className="grid grid-cols-2 gap-2">
              <input value={custName} onChange={(e) => setCustName(e.target.value)} placeholder={t('qs_customer_ph')} aria-label={t('qs_customer_ph')} className={inputCls} />
              <input type="tel" value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder={t('add_supplier_phone_label')} aria-label={t('add_supplier_phone_label')} className={inputCls} />
            </div>
          )}
        </div>

        {/* Total + confirm */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500">{t('qs_total')}</div>
            <div className="text-2xl font-bold tabular-nums">{money(total)} <span className="text-xs font-medium text-slate-500">{t('currency_etb')}</span></div>
            {total > 0 && <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">{fmt(t('qs_profit'), [money(total - cost)])}</div>}
          </div>
          <button
            type="button"
            onClick={confirm}
            disabled={saving || lines.length === 0 || needsSeller}
            className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold cursor-pointer"
          >
            {t('qs_confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};
