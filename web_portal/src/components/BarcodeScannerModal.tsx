import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  ImagePlus,
  Loader2,
  QrCode,
  RefreshCw,
  ScanBarcode,
  X,
} from 'lucide-react';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';

interface BarcodeDetectorResult {
  rawValue: string;
  format: string;
}

interface BarcodeDetectorInstance {
  detect: (source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap) => Promise<BarcodeDetectorResult[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

export interface BarcodeScanOutcome {
  code: string;
  format?: string;
  rawText?: string;
}

interface BarcodeScannerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  placeholder?: string;
  onClose: () => void;
  onDetected: (outcome: BarcodeScanOutcome) => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  title = 'ماسح الباركود ورمز QR بالكاميرا',
  subtitle = 'وجّه الكاميرا نحو باركود الشحنة أو القطعة (SHEIN SKU / رقم التتبع / رقم الطلب)',
  placeholder = 'أو أدخل الباركود / رقم التتبع / Goods ID يدوياً...',
  onClose,
  onDetected,
}) => {
  const { isOnline, registerRetryAction } = useSeloo();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectedOnceRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [hasNativeDetector, setHasNativeDetector] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const emitDetection = useCallback(
    (code: string, format?: string, rawText?: string) => {
      const clean = code.trim();
      if (!clean || detectedOnceRef.current) return;
      detectedOnceRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(60);
        } catch {
          // ignore
        }
      }
      stopCamera();
      onDetected({ code: clean, format, rawText: rawText || clean });
      onClose();
    },
    [onClose, onDetected, stopCamera],
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      detectedOnceRef.current = false;
      setCameraError('');
      return;
    }

    detectedOnceRef.current = false;
    let cancelled = false;
    const DetectorCtor = (
      window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
    ).BarcodeDetector;
    setHasNativeDetector(Boolean(DetectorCtor));

    const startStream = async () => {
      setCameraError('');
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'المتصفح الحالي لا يدعم بث الكاميرا المباشر — يمكنك التقاط صورة للملصق أو إدخال الرمز يدوياً بالأسفل.',
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraActive(true);

        const videoTrack = stream.getVideoTracks()[0];
        const caps =
          videoTrack && typeof videoTrack.getCapabilities === 'function'
            ? (videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean })
            : null;
        setTorchSupported(Boolean(caps?.torch));

        if (DetectorCtor && videoRef.current) {
          const detector = new DetectorCtor({
            formats: [
              'qr_code',
              'code_128',
              'code_39',
              'ean_13',
              'ean_8',
              'upc_a',
              'upc_e',
              'itf',
              'data_matrix',
            ],
          });
          let lastDetectAt = 0;
          const tick = async (ts: number) => {
            if (cancelled || detectedOnceRef.current || !videoRef.current) return;
            if (ts - lastDetectAt > 180 && videoRef.current.readyState >= 2) {
              lastDetectAt = ts;
              try {
                const hits = await detector.detect(videoRef.current);
                if (hits && hits.length > 0 && hits[0].rawValue) {
                  emitDetection(hits[0].rawValue, hits[0].format);
                  return;
                }
              } catch {
                // keep scanning
              }
            }
            rafRef.current = window.requestAnimationFrame(tick);
          };
          rafRef.current = window.requestAnimationFrame(tick);
        }
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error && /permission|denied|NotAllowed/i.test(err.message)
              ? 'يرجى السماح بصلاحية الكاميرا في المتصفح ثم إعادة المحاولة، أو استخدام زر رفع صورة الملصق.'
              : 'تعذر تشغيل الكاميرا مباشرة هنا — يمكنك التقاط/رفع صورة الباركود أو كتابته يدوياً.';
          setCameraError(msg);
          setCameraActive(false);
        }
      }
    };

    void startStream();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, facingMode, emitDetection, stopCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore unsupported torch
    }
  };

  const scanImageDataUrl = async (dataUrl: string) => {
    if (!isOnline) {
      registerRetryAction('قراءة الباركود من الصورة', () => scanImageDataUrl(dataUrl));
      setCameraError(
        'لا يوجد اتصال بالإنترنت لقراءة الملصق بالخادم — أدخل الرمز يدوياً أو أعد المحاولة بعد عودة الاتصال.',
      );
      return;
    }
    setAiBusy(true);
    setCameraError('');
    try {
      const resp = await fetch('/api/scan-barcode-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: dataUrl }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        code?: string;
        kind?: string;
        rawText?: string;
        error?: string;
      };
      if (resp.ok && data.ok && data.code) {
        emitDetection(data.code, data.kind, data.rawText);
        return;
      }
      setCameraError(data.error || 'لم يتم العثور على باركود واضح — قرّب الكاميرا أو أدخله يدوياً.');
    } catch {
      setCameraError('تعذر الاتصال بخدمة قراءة الباركود — أدخل الرمز يدوياً.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    void scanImageDataUrl(dataUrl);
  };

  const handleUploadBarcodeImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void scanImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-md rounded-t-3xl p-4 shadow-2xl space-y-3 sm:rounded-2xl ${T.card}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-t-surface-muted text-t-brand-accent">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-t-ink">{title}</h3>
              <p className={`text-[11px] leading-snug ${T.muted}`}>{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الماسح"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-t-muted hover:bg-t-surface"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Live Camera Viewport */}
        <div className="relative overflow-hidden rounded-2xl border border-t-border bg-black aspect-[4/3]">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="h-full w-full object-cover"
          />

          {/* Aiming reticle */}
          {cameraActive && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-40 w-64 rounded-2xl border-2 border-[#A855F7]/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]">
                <span className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-tr-xl border-t-4 border-r-4 border-white" />
                <span className="absolute -top-0.5 -left-0.5 h-5 w-5 rounded-tl-xl border-t-4 border-l-4 border-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-br-xl border-b-4 border-r-4 border-white" />
                <span className="absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-bl-xl border-b-4 border-l-4 border-white" />
                <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 bg-gradient-to-r from-transparent via-purple-400 to-transparent opacity-90" />
              </div>
            </div>
          )}

          {/* Top Floating Camera Controls */}
          <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-2">
            <span className="rounded-lg bg-black/65 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xs">
              {cameraActive
                ? hasNativeDetector
                  ? 'المسح التلقائي نشط ●'
                  : 'جاهز للالتقاط ●'
                : 'الكاميرا متوقفة'}
            </span>
            <div className="flex items-center gap-1.5">
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`flex h-9 w-9 items-center justify-center rounded-xl text-white backdrop-blur-xs ${
                    torchOn ? 'bg-amber-500' : 'bg-black/60'
                  }`}
                  title="تشغيل الفلاش"
                >
                  <Flashlight className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-black/60 text-white backdrop-blur-xs"
                title="تبديل الكاميرا"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          {!cameraActive && !cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs font-bold text-white/85">
              <Loader2 className="h-6 w-6 animate-spin text-purple-400" />
              <span>جاري فتح كاميرا الجوال...</span>
            </div>
          )}
        </div>

        {cameraError && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
            {cameraError}
          </div>
        )}

        {/* Capture Frame & Upload Image Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!cameraActive || aiBusy || !isOnline}
            onClick={handleCaptureFrame}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold disabled:opacity-50 disabled:cursor-not-allowed ${T.brandBtn}`}
          >
            {aiBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            <span>
              {aiBusy
                ? 'جاري القراءة...'
                : !isOnline
                ? 'قراءة الملصق (بلا إنترنت)'
                : 'التقاط وقراءة الملصق'}
            </span>
          </button>

          <label
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold ${
              !isOnline || aiBusy
                ? 'cursor-not-allowed opacity-50'
                : 'cursor-pointer'
            } ${T.brandOutlineBtn}`}
          >
            <ImagePlus className="h-4 w-4" />
            <span>{!isOnline ? 'اختيار صورة (بلا إنترنت)' : 'اختيار صورة باركود'}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={!isOnline || aiBusy}
              onChange={handleUploadBarcodeImage}
              className="hidden"
            />
          </label>
        </div>

        {/* Manual Barcode Input Fallback */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualCode.trim()) emitDetection(manualCode.trim(), 'manual');
          }}
          className="flex gap-2 border-t border-t-subtle pt-2.5"
        >
          <div className="relative flex-1">
            <ScanBarcode className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-t-brand-accent" />
            <input
              type="text"
              dir="ltr"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder={placeholder}
              className={`w-full rounded-xl py-2.5 pr-9 pl-3 text-xs font-bold ${T.input}`}
            />
          </div>
          <button
            type="submit"
            disabled={!manualCode.trim()}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>تطبيق</span>
          </button>
        </form>
      </div>
    </div>
  );
};
