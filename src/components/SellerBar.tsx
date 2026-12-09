import React, { useState } from 'react';
import { Lock, UserCheck } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useToast } from './Toast';
import { setActiveStaff, unlockStaff, useActiveStaff, useStaffWithPins } from '../lib/staff';

/**
 * Who is selling. Hidden when no staff have a PIN (owner-only shop). Otherwise the seller picks
 * their name and enters their PIN once per session; "Switch" hands the till to someone else.
 */
export const SellerBar: React.FC = () => {
  const { businessType, t } = useInventory();
  const { toast } = useToast();
  const staff = useStaffWithPins();
  const active = useActiveStaff();
  const [who, setWho] = useState('');
  const [pin, setPin] = useState('');
  if (staff.length === 0) return null;

  if (active) {
    return (
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
          <UserCheck className="w-4 h-4" />
          {t('seller_label')}: {active.name}
        </span>
        <button type="button" onClick={() => setActiveStaff(businessType, null)} className="font-semibold text-slate-700 dark:text-slate-300 hover:underline cursor-pointer">
          {t('seller_switch')}
        </button>
      </div>
    );
  }

  const unlock = async () => {
    const member = staff.find((s) => s.id === (who || staff[0].id));
    if (!member) return;
    if (await unlockStaff(businessType, member, pin)) {
      setPin('');
    } else {
      toast(t('seller_wrong_pin'), 'error');
      setPin('');
    }
  };

  return (
    <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/5 space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
        <Lock className="w-3.5 h-3.5 text-amber-600" />
        {t('seller_unlock_title')}
      </div>
      <div className="flex gap-2">
        <select value={who || staff[0].id} onChange={(e) => setWho(e.target.value)} aria-label={t('seller_label')} className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm">
          {staff.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void unlock();
            }
          }}
          placeholder="PIN"
          aria-label="PIN"
          className="w-20 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-center tracking-[0.4em]"
        />
        <button type="button" onClick={unlock} disabled={pin.length !== 4} className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold disabled:opacity-40 cursor-pointer">
          {t('seller_unlock_btn')}
        </button>
      </div>
    </div>
  );
};
