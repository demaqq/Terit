import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, Image as ImageIcon } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useToast } from './Toast';
import { compressImage, loadPhoto } from '../lib/photos';

/** Pick or take a receipt photo; hands back a compressed data URL (or null when removed). */
export const ReceiptPhotoPicker: React.FC<{ value: string | null; onChange: (dataUrl: string | null) => void }> = ({ value, onChange }) => {
  const { t } = useInventory();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            onChange(await compressImage(f));
          } catch {
            toast(t('photo_read_error'), 'error');
          }
        }}
      />
      {value ? (
        <div className="relative">
          <img src={value} alt={t('photo_receipt')} className="w-14 h-14 object-cover rounded-lg border border-slate-300 dark:border-slate-700" />
          <button type="button" onClick={() => onChange(null)} aria-label={t('remove_btn')} className="absolute -top-1.5 -right-1.5 p-0.5 rounded-full bg-slate-900 text-white cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-400 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
      >
        <Camera className="w-4 h-4" />
        {value ? t('photo_replace') : t('photo_attach')}
      </button>
    </div>
  );
};

/** A small "view receipt" button that opens the stored photo full size. */
export const ReceiptPhotoLink: React.FC<{ photoId?: string }> = ({ photoId }) => {
  const { t } = useInventory();
  const [src, setSrc] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && photoId && !src) loadPhoto(photoId).then(setSrc);
  }, [open, photoId, src]);
  if (!photoId) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={t('photo_view')} aria-label={t('photo_view')} className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer">
        <ImageIcon className="w-3.5 h-3.5" />
        {t('photo_view')}
      </button>
      {open && (
        <div data-backdrop="" onClick={() => setOpen(false)} className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/80">
          {src ? <img src={src} alt={t('photo_receipt')} className="max-w-full max-h-[90dvh] rounded-xl shadow-2xl" /> : <span className="text-white text-sm">{t('loading')}</span>}
        </div>
      )}
    </>
  );
};
