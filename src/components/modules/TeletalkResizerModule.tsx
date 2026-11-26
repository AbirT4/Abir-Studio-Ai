import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ImagePlus,
  PenTool,
  Printer,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { PrintJobPayload } from '../../types/studio';
import {
  applyScannerFilter,
  applyStudioRetouchAndFilters,
  compressToTargetSize,
  imageToCanvas,
  loadImageElement,
  removeBackgroundSmart,
} from '../../utils/imageProcessing';
import {
  DEMO_PASSPORT_PORTRAIT_URL,
  generateDemoSignatureDataUrl,
} from '../../utils/demoGenerators';

const PHOTO_BG_OPTIONS = [
  { name: 'Studio Blue', hex: '#0052cc' },
  { name: 'Pure White', hex: '#ffffff' },
  { name: 'Sky Blue', hex: '#38bdf8' },
] as const;

interface ProcessedOutput {
  dataUrl: string;
  sizeKB: number;
  quality: number;
}

interface TeletalkResizerModuleProps {
  onTriggerPrint?: (payload: PrintJobPayload) => void;
}

export const TeletalkResizerModule: React.FC<TeletalkResizerModuleProps> = ({
  onTriggerPrint,
}) => {
  // --- PHOTO PANEL STATE (300 x 300 px, < 100 KB) ---
  const [photoSrc, setPhotoSrc] = useState<string | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const [photoZoom, setPhotoZoom] = useState(1.0);
  const [photoPan, setPhotoPan] = useState({ x: 0, y: 0 });
  const [photoOut, setPhotoOut] = useState<ProcessedOutput | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const photoDragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  // --- SIGNATURE PANEL STATE (300 x 80 px, < 60 KB) ---
  const [sigSrc, setSigSrc] = useState<string | null>(null);
  const sigImgRef = useRef<HTMLImageElement | null>(null);
  const [sigZoom, setSigZoom] = useState(1.0);
  const [sigPan, setSigPan] = useState({ x: 0, y: 0 });
  const [whitenSig, setWhitenSig] = useState(true);
  const [inkThreshold, setInkThreshold] = useState(172);
  const [sigOut, setSigOut] = useState<ProcessedOutput | null>(null);
  const sigInputRef = useRef<HTMLInputElement | null>(null);
  const sigDragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  const [photoAiBg, setPhotoAiBg] = useState<(typeof PHOTO_BG_OPTIONS)[number]>(PHOTO_BG_OPTIONS[0]);

  // Load Photo
  const loadPhoto = async (src: string) => {
    const img = await loadImageElement(src);
    photoImgRef.current = img;
    setPhotoZoom(1.0);
    setPhotoPan({ x: 0, y: 0 });
    setPhotoSrc(src);
  };

  // Load Signature
  const loadSignature = async (src: string) => {
    const img = await loadImageElement(src);
    sigImgRef.current = img;
    setSigZoom(1.0);
    setSigPan({ x: 0, y: 0 });
    setSigSrc(src);
  };

  // 100% Free Local Studio Polish: Smart Backdrop Cutout + Studio Lighting & Clarity Retouch
  const handleLocalPolishPhoto = async () => {
    const img = photoImgRef.current;
    if (!img) return;
    const baseCanvas = imageToCanvas(img, 900);
    const cutout = removeBackgroundSmart(baseCanvas, 34);
    const retouched = applyStudioRetouchAndFilters(cutout, {
      brightness: 6,
      contrast: 10,
      saturation: 8,
      warmth: 4,
      exposure: 6,
      smoothing: 38,
      sharpness: 36,
    });
    const outCanvas = document.createElement('canvas');
    outCanvas.width = retouched.width;
    outCanvas.height = retouched.height;
    const ctx = outCanvas.getContext('2d')!;
    ctx.fillStyle = photoAiBg.hex;
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    ctx.drawImage(retouched, 0, 0);
    await loadPhoto(outCanvas.toDataURL('image/png'));
  };

  // 100% Free Local Deep Paper Signature Cleaner (Remove shadows, stains & paper grain via Magic Pro)
  const handleLocalCleanSignature = async () => {
    const img = sigImgRef.current;
    if (!img) return;
    const baseCanvas = imageToCanvas(img, 900);
    const cleanedDataUrl = applyScannerFilter(baseCanvas, 'magic_pro', 0, 10, 82);
    setWhitenSig(true);
    await loadSignature(cleanedDataUrl);
  };

  // Recompute 300x300 <100KB Photo
  const processPhoto = useCallback(async () => {
    const img = photoImgRef.current;
    if (!img) return;
    const work = document.createElement('canvas');
    work.width = 600;
    work.height = 600;
    const ctx = work.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 600, 600);

    const baseScale = Math.max(600 / img.naturalWidth, 600 / img.naturalHeight);
    const totalScale = baseScale * photoZoom;
    const drawW = img.naturalWidth * totalScale;
    const drawH = img.naturalHeight * totalScale;
    ctx.drawImage(
      img,
      300 + photoPan.x * 2 - drawW / 2,
      300 + photoPan.y * 2 - drawH / 2,
      drawW,
      drawH
    );

    const res = await compressToTargetSize(work, 300, 300, 99 * 1024);
    setPhotoOut({
      dataUrl: res.dataUrl,
      sizeKB: res.sizeKB,
      quality: res.quality,
    });
  }, [photoZoom, photoPan]);

  useEffect(() => {
    if (photoSrc) processPhoto();
  }, [photoSrc, processPhoto]);

  // Recompute 300x80 <60KB Signature
  const processSignature = useCallback(async () => {
    const img = sigImgRef.current;
    if (!img) return;
    const work = document.createElement('canvas');
    work.width = 600;
    work.height = 160;
    const ctx = work.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 600, 160);

    const baseScale = Math.min(600 / img.naturalWidth, 160 / img.naturalHeight);
    const totalScale = baseScale * sigZoom;
    const drawW = img.naturalWidth * totalScale;
    const drawH = img.naturalHeight * totalScale;
    ctx.drawImage(
      img,
      300 + sigPan.x * 2 - drawW / 2,
      80 + sigPan.y * 2 - drawH / 2,
      drawW,
      drawH
    );

    const res = await compressToTargetSize(work, 300, 80, 59 * 1024, {
      whitenSignature: whitenSig,
      inkThreshold,
    });
    setSigOut({
      dataUrl: res.dataUrl,
      sizeKB: res.sizeKB,
      quality: res.quality,
    });
  }, [sigZoom, sigPan, whitenSig, inkThreshold]);

  useEffect(() => {
    if (sigSrc) processSignature();
  }, [sigSrc, processSignature]);

  const handleFileRead = (
    files: FileList | null,
    cb: (dataUrl: string) => void
  ) => {
    if (!files || !files[0]) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') cb(reader.result);
    };
    reader.readAsDataURL(files[0]);
  };

  const downloadFile = (dataUrl: string, filename: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    a.click();
  };

  const handleDirectPrintProof = async () => {
    if (!onTriggerPrint || (!photoOut && !sigOut)) return;
    const sheet = document.createElement('canvas');
    sheet.width = 2480;
    sheet.height = 3508;
    const ctx = sheet.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheet.width, sheet.height);

    ctx.fillStyle = '#0F4C81';
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Teletalk & BD Govt Job Photo / Signature Sheet', 1240, 220);

    ctx.fillStyle = '#64748b';
    ctx.font = '28px monospace';
    ctx.fillText('Exact 300x300 px Photo & 300x80 px Signature Proof (300 DPI A4)', 1240, 280);

    let y = 420;
    if (photoOut) {
      const pImg = await loadImageElement(photoOut.dataUrl);
      const drawSize = 600;
      const x = Math.round((2480 - drawSize) / 2);
      ctx.drawImage(pImg, x, y, drawSize, drawSize);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, drawSize, drawSize);
      ctx.fillStyle = '#334155';
      ctx.font = '30px sans-serif';
      ctx.fillText(`Applicant Photo (300×300 px · ${photoOut.sizeKB} KB)`, 1240, y + drawSize + 54);
      y += drawSize + 180;
    }

    if (sigOut) {
      const sImg = await loadImageElement(sigOut.dataUrl);
      const drawW = 900;
      const drawH = 240;
      const x = Math.round((2480 - drawW) / 2);
      ctx.drawImage(sImg, x, y, drawW, drawH);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, drawW, drawH);
      ctx.fillStyle = '#334155';
      ctx.font = '30px sans-serif';
      ctx.fillText(`Applicant Signature (300×80 px · ${sigOut.sizeKB} KB)`, 1240, y + drawH + 54);
    }

    onTriggerPrint({
      type: 'sheet-image',
      title: 'Teletalk Photo & Signature Proof (A4)',
      dataUrl: sheet.toDataURL('image/png'),
      pageSize: 'A4',
    });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            BD Govt Job Photo & Signature Resizer
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Teletalk & Bangladesh Bank Standard · Exact 300×300 px (&lt; 100 KB) & 300×80 px (&lt; 60 KB) JPG Compression
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              loadPhoto(DEMO_PASSPORT_PORTRAIT_URL);
              loadSignature(generateDemoSignatureDataUrl());
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F4B400]/50 bg-[#F4B400]/15 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-[#F4B400]/25 dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Load Demo Photo & Signature
          </button>
          {onTriggerPrint && (
            <button
              type="button"
              disabled={!photoOut && !sigOut}
              onClick={handleDirectPrintProof}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-[#F4B400]" />
              Direct Print A4
            </button>
          )}
        </div>
      </div>

      {/* Dual-Panel Resizer Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start">
        {/* LEFT PANEL: 300x300 PHOTO */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Applicant Photo (300 × 300 px)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Strict JPG under 100 KB · Drag image to center face
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileRead(e.target.files, loadPhoto)}
              />
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Upload Photo
              </button>
            </div>
          </div>

          {!photoSrc ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileRead(e.dataTransfer.files, loadPhoto);
              }}
              className="flex min-h-[300px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center dark:border-slate-700 dark:bg-slate-800/40"
            >
              <ImagePlus className="mb-2.5 h-8 w-8 text-[#0F4C81] dark:text-sky-400" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Drop applicant photo here or click Upload Photo
              </p>
              <button
                type="button"
                onClick={() => loadPhoto(DEMO_PASSPORT_PORTRAIT_URL)}
                className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Load Demo Photo
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-2">
                <div
                  onPointerDown={(e) => {
                    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                    photoDragRef.current = { active: true, x: e.clientX, y: e.clientY };
                  }}
                  onPointerMove={(e) => {
                    if (!photoDragRef.current.active) return;
                    const dx = e.clientX - photoDragRef.current.x;
                    const dy = e.clientY - photoDragRef.current.y;
                    photoDragRef.current.x = e.clientX;
                    photoDragRef.current.y = e.clientY;
                    setPhotoPan((p) => ({ x: p.x + dx, y: p.y + dy }));
                  }}
                  onPointerUp={() => {
                    photoDragRef.current.active = false;
                  }}
                  className="relative h-[260px] w-[260px] cursor-grab overflow-hidden rounded-lg border-2 border-[#0F4C81] bg-white shadow-sm active:cursor-grabbing touch-none dark:border-[#F4B400]"
                >
                  {photoOut && (
                    <img
                      src={photoOut.dataUrl}
                      alt="300x300 Teletalk Photo"
                      draggable={false}
                      className="h-full w-full select-none object-cover"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  Zoom ({Math.round(photoZoom * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.6}
                  max={2.4}
                  step={0.02}
                  value={photoZoom}
                  onChange={(e) => setPhotoZoom(parseFloat(e.target.value))}
                  className="studio-slider flex-1 bg-slate-200 dark:bg-slate-700"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPhotoZoom(1.0);
                    setPhotoPan({ x: 0, y: 0 });
                  }}
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                  title="Reset Crop"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Instant Local Studio Photo Polish */}
              <div className="space-y-2 rounded-lg border border-[#0F4C81]/20 bg-[#0F4C81]/5 p-3 dark:border-[#F4B400]/25 dark:bg-slate-800/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {PHOTO_BG_OPTIONS.map((opt) => (
                      <button
                        key={opt.hex}
                        type="button"
                        onClick={() => setPhotoAiBg(opt)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                          photoAiBg.hex === opt.hex
                            ? 'border-[#0F4C81] bg-white text-[#0F4C81] dark:border-[#F4B400] dark:bg-slate-900 dark:text-[#F4B400]'
                            : 'border-slate-200 bg-white/70 text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-xs border border-slate-300"
                          style={{ backgroundColor: opt.hex }}
                        />
                        {opt.name}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleLocalPolishPhoto}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-[#F4B400]" />
                    Studio BG &amp; Retouch
                  </button>
                </div>
              </div>

              {photoOut && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="space-y-0.5 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Teletalk Photo Ready</span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      300 × 300 px · {photoOut.sizeKB} KB / 100 KB · Q{photoOut.quality}%
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadFile(photoOut.dataUrl, 'teletalk-photo-300x300.jpg')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download JPG
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT PANEL: 300x80 SIGNATURE */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Applicant Signature (300 × 80 px)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Strict JPG under 60 KB · Auto-whiten paper background
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={sigInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileRead(e.target.files, loadSignature)}
              />
              <button
                type="button"
                onClick={() => sigInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
              >
                <PenTool className="h-3.5 w-3.5" />
                Upload Signature
              </button>
            </div>
          </div>

          {!sigSrc ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileRead(e.dataTransfer.files, loadSignature);
              }}
              className="flex min-h-[300px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center dark:border-slate-700 dark:bg-slate-800/40"
            >
              <PenTool className="mb-2.5 h-8 w-8 text-[#0F4C81] dark:text-sky-400" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Drop paper signature photo here or click Upload Signature
              </p>
              <button
                type="button"
                onClick={() => loadSignature(generateDemoSignatureDataUrl())}
                className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Load Demo Signature
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col items-center justify-center py-6">
                <div
                  onPointerDown={(e) => {
                    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                    sigDragRef.current = { active: true, x: e.clientX, y: e.clientY };
                  }}
                  onPointerMove={(e) => {
                    if (!sigDragRef.current.active) return;
                    const dx = e.clientX - sigDragRef.current.x;
                    const dy = e.clientY - sigDragRef.current.y;
                    sigDragRef.current.x = e.clientX;
                    sigDragRef.current.y = e.clientY;
                    setSigPan((p) => ({ x: p.x + dx, y: p.y + dy }));
                  }}
                  onPointerUp={() => {
                    sigDragRef.current.active = false;
                  }}
                  className="relative h-[88px] w-[330px] max-w-full cursor-grab overflow-hidden rounded-lg border-2 border-[#0F4C81] bg-white shadow-sm active:cursor-grabbing touch-none dark:border-[#F4B400]"
                >
                  {sigOut && (
                    <img
                      src={sigOut.dataUrl}
                      alt="300x80 Teletalk Signature"
                      draggable={false}
                      className="h-full w-full select-none object-contain"
                    />
                  )}
                </div>
                <span className="mt-2 text-[11px] text-slate-500">
                  Drag inside box to position signature
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    Zoom ({Math.round(sigZoom * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.5}
                    max={2.4}
                    step={0.02}
                    value={sigZoom}
                    onChange={(e) => setSigZoom(parseFloat(e.target.value))}
                    className="studio-slider flex-1 bg-slate-200 dark:bg-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSigZoom(1.0);
                      setSigPan({ x: 0, y: 0 });
                    }}
                    className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                    title="Reset Crop"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200 cursor-pointer">
                  <span>Auto-Whiten Paper Background (Pure #FFFFFF)</span>
                  <input
                    type="checkbox"
                    checked={whitenSig}
                    onChange={(e) => setWhitenSig(e.target.checked)}
                    className="h-4 w-4 accent-[#0F4C81]"
                  />
                </label>

                {whitenSig && (
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">Ink Threshold Sensitivity</span>
                      <span className="font-mono tabular-nums">{inkThreshold}</span>
                    </div>
                    <input
                      type="range"
                      min={90}
                      max={225}
                      value={inkThreshold}
                      onChange={(e) => setInkThreshold(parseInt(e.target.value, 10))}
                      className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                    />
                  </div>
                )}
                {/* Instant Local Paper Signature Deep Cleaner */}
                <div className="space-y-2 rounded-lg border border-[#0F4C81]/20 bg-[#0F4C81]/5 p-3 dark:border-[#F4B400]/25 dark:bg-slate-800/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      Remove shadows, dark spots &amp; paper stains (Magic Pro)
                    </span>
                    <button
                      type="button"
                      onClick={handleLocalCleanSignature}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
                    >
                      <Wand2 className="h-3.5 w-3.5 text-[#F4B400]" />
                      Deep Clean Signature
                    </button>
                  </div>
                </div>
              </div>

              {sigOut && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="space-y-0.5 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Teletalk Signature Ready</span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      300 × 80 px · {sigOut.sizeKB} KB / 60 KB · Q{sigOut.quality}%
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadFile(sigOut.dataUrl, 'teletalk-signature-300x80.jpg')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download JPG
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
