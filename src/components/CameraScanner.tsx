import React, { useEffect, useRef, useState } from 'react';
import { X, ScanLine } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => Detector;
  }
}

/**
 * Scan a barcode or QR code with the device camera. Uses the browser's own BarcodeDetector when
 * it has one (Chrome on Android) and otherwise loads the ZXing decoder on demand, so the
 * library costs nothing until someone opens the scanner.
 */
export const CameraScanner: React.FC<{ onResult: (code: string) => void; onClose: () => void }> = ({ onResult, onClose }) => {
  const { t } = useInventory();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let zxingControls: { stop: () => void } | null = null;
    let raf = 0;
    const done = (code: string) => {
      if (stopped) return;
      stopped = true;
      try {
        navigator.vibrate?.(60);
      } catch {
        /* no vibration */
      }
      onResult(code.trim());
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocamera');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        if (window.BarcodeDetector) {
          const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] });
          const tick = async () => {
            if (stopped || !video.current) return;
            try {
              const found = await det.detect(video.current);
              if (found[0]?.rawValue) return done(found[0].rawValue);
            } catch {
              /* frame not ready */
            }
            raf = requestAnimationFrame(tick);
          };
          tick();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const reader = new BrowserMultiFormatReader();
          zxingControls = await reader.decodeFromVideoElement(video.current, (result) => {
            if (result) done(result.getText());
          });
        }
      } catch (e) {
        setError((e as Error)?.name === 'NotAllowedError' ? t('scan_denied') : t('scan_unavailable'));
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      zxingControls?.stop();
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onResult, t]);

  return (
    <div data-backdrop="" className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-4 p-4 bg-slate-950/90" role="dialog" aria-label={t('scan_title')}>
      <button type="button" onClick={onClose} aria-label={t('close_btn')} className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white cursor-pointer">
        <X className="w-6 h-6" />
      </button>
      <div className="text-white text-sm font-semibold flex items-center gap-2">
        <ScanLine className="w-5 h-5 text-amber-400" />
        {t('scan_title')}
      </div>
      {error ? (
        <p className="max-w-xs text-center text-sm text-rose-300">{error}</p>
      ) : (
        <div className="relative w-full max-w-sm aspect-[3/4] rounded-2xl overflow-hidden bg-black">
          <video ref={video} playsInline muted className="w-full h-full object-cover" />
          <div className="absolute inset-x-8 top-1/2 h-0.5 bg-amber-400/90 shadow-[0_0_12px_rgba(251,191,36,0.9)]" />
          <div className="absolute inset-6 border-2 border-white/40 rounded-xl" />
        </div>
      )}
      <p className="text-xs text-white/70 text-center max-w-xs">{t('scan_hint')}</p>
    </div>
  );
};
