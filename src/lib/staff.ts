import { useEffect, useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import type { StaffMember } from '../types/inventory';
import type { BusinessType } from '../i18n/translations';
import { BUSINESS_PRESET_STAFF } from '../data/businessPresets';

/**
 * Staff PINs: each staff member can have a 4-digit PIN (stored only as a hash). The person
 * selling unlocks with their PIN once per session on a shared phone or till; sales and
 * expenses then record who made them.
 */
export async function hashPin(staffId: string, pin: string): Promise<string> {
  const data = new TextEncoder().encode(`terit:${staffId}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function loadStaffList(biz: BusinessType): StaffMember[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(`terit_staff_${biz}`) || 'null');
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    /* fall back to the demo roster */
  }
  return BUSINESS_PRESET_STAFF[biz] || BUSINESS_PRESET_STAFF.shop || [];
}

export interface ActiveStaff {
  id: string;
  name: string;
}
const activeKey = (biz: BusinessType) => `terit_active_staff_${biz}`;

export function getActiveStaff(biz: BusinessType): ActiveStaff | null {
  try {
    return JSON.parse(sessionStorage.getItem(activeKey(biz)) || 'null');
  } catch {
    return null;
  }
}

export function setActiveStaff(biz: BusinessType, s: ActiveStaff | null) {
  try {
    if (s) sessionStorage.setItem(activeKey(biz), JSON.stringify(s));
    else sessionStorage.removeItem(activeKey(biz));
  } catch {
    /* session storage blocked: the unlock lasts until the page reloads */
  }
  window.dispatchEvent(new CustomEvent('terit:active-staff'));
}

/** Check a PIN for a staff member; on success they become the active seller. */
export async function unlockStaff(biz: BusinessType, staff: StaffMember, pin: string): Promise<boolean> {
  if (!staff.pinHash || !/^\d{4}$/.test(pin)) return false;
  const ok = (await hashPin(staff.id, pin)) === staff.pinHash;
  if (ok) setActiveStaff(biz, { id: staff.id, name: staff.name });
  return ok;
}

/** The staff member currently unlocked on this device (null = owner / nobody). */
export function useActiveStaff(): ActiveStaff | null {
  const { businessType } = useInventory();
  const [active, setActive] = useState<ActiveStaff | null>(() => getActiveStaff(businessType));
  useEffect(() => {
    const sync = () => setActive(getActiveStaff(businessType));
    sync();
    window.addEventListener('terit:active-staff', sync);
    return () => window.removeEventListener('terit:active-staff', sync);
  }, [businessType]);
  return active;
}

/** Staff with a PIN set (when there are any, sales need an unlocked seller). */
export function useStaffWithPins(): StaffMember[] {
  const { businessType } = useInventory();
  const [list, setList] = useState<StaffMember[]>(() => loadStaffList(businessType).filter((s) => s.pinHash));
  useEffect(() => {
    const sync = () => setList(loadStaffList(businessType).filter((s) => s.pinHash));
    sync();
    window.addEventListener('terit:staff', sync);
    return () => window.removeEventListener('terit:staff', sync);
  }, [businessType]);
  return list;
}

/** The owner PIN can reset any seller's PIN. Stored only as a hash, like seller PINs. */
const ownerKey = (biz: BusinessType) => `terit_owner_pin_${biz}`;
export const getOwnerPinHash = (biz: BusinessType): string | null => {
  try {
    return localStorage.getItem(ownerKey(biz));
  } catch {
    return null;
  }
};
export async function checkOwnerPin(biz: BusinessType, pin: string): Promise<boolean> {
  const stored = getOwnerPinHash(biz);
  return !!stored && /^\d{4}$/.test(pin) && (await hashPin('owner', pin)) === stored;
}
export async function setOwnerPin(biz: BusinessType, pin: string) {
  try {
    localStorage.setItem(ownerKey(biz), await hashPin('owner', pin));
  } catch {
    /* storage blocked: owner PIN not saved */
  }
}
