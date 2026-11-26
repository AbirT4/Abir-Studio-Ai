import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Eraser,
  FileDown,
  FlipHorizontal2,
  ImagePlus,
  Layers,
  Move,
  Paintbrush,
  Printer,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import {
  PassportAdjustments,
  PassportCropPreset,
  PrintJobPayload,
  SheetPackagePreset,
  SheetPaperType,
  SuitOverlayState,
} from '../../types/studio';
import {
  applyStudioRetouchAndFilters,
  exportImageToPdf,
  imageToCanvas,
  loadImageElement,
  removeBackgroundNeural,
  removeBackgroundSmart,
} from '../../utils/imageProcessing';
import { DEMO_PASSPORT_PORTRAIT_URL } from '../../utils/demoGenerators';
import { loadSuitOverlayImage, SUIT_OPTIONS } from '../../utils/suitOverlays';

interface PassportStudioModuleProps {
  onTriggerPrint: (payload: PrintJobPayload) => void;
  onUseInCv?: (dataUrl: string) => void;
}

type ToolTab = 'crop' | 'bg' | 'retouch' | 'suit' | 'sheet';
type CanvasPointerMode = 'pan-subject' | 'move-suit' | 'brush-erase' | 'brush-restore';

const CROP_PRESETS: Record<
  PassportCropPreset,
  { label: string; mmLabel: string; width: number; height: number }
> = {
  passport: { label: 'Passport', mmLabel: '40 × 50 mm', width: 472, height: 590 },
  stamp: { label: 'Stamp', mmLabel: '20 × 25 mm', width: 236, height: 295 },
  visa: { label: 'Visa Square', mmLabel: '2 × 2 in', width: 600, height: 600 },
};

const BG_PRESETS = [
  { name: 'Studio Blue', hex: '#0052cc' },
  { name: 'Sky Blue', hex: '#38bdf8' },
  { name: 'Pure White', hex: '#ffffff' },
  { name: 'Light Gray', hex: '#e5e7eb' },
  { name: 'Crimson Red', hex: '#dc2626' },
];

const DEFAULT_ADJUSTMENTS: PassportAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  exposure: 0,
  smoothing: 0,
  sharpness: 0,
};

export const PassportStudioModule: React.FC<PassportStudioModuleProps> = ({
  onTriggerPrint,
  onUseInCv,
}) => {
  const [activeTab, setActiveTab] = useState<ToolTab>('crop');
  const [pointerMode, setPointerMode] = useState<CanvasPointerMode>('pan-subject');

  // Source image canvases
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null); // original resized photo
  const cutoutCanvasRef = useRef<HTMLCanvasElement | null>(null); // subject with alpha mask
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null); // cutout + retouch filters
  const [hasImage, setHasImage] = useState(false);
  const [imageVersion, setImageVersion] = useState(0);

  // Background removal state
  const [bgTolerance, setBgTolerance] = useState(34);
  const [bgColor, setBgColor] = useState<string>('#0052cc');
  const [bgRemoved, setBgRemoved] = useState(false);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  const [bgStatusText, setBgStatusText] = useState<string | null>(null);
  const [brushSize, setBrushSize] = useState(26);

  // Crop & transform state
  const [cropPreset, setCropPreset] = useState<PassportCropPreset>('passport');
  const [zoom, setZoom] = useState(1.0);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [borderPx, setBorderPx] = useState<0 | 1 | 2>(1);
  const [innerPaddingPx, setInnerPaddingPx] = useState(6);

  // Retouch adjustments
  const [adjustments, setAdjustments] = useState<PassportAdjustments>(DEFAULT_ADJUSTMENTS);

  // Suit overlay
  const [suit, setSuit] = useState<SuitOverlayState>({
    id: 'none',
    x: 0,
    y: 120,
    scale: 1.05,
  });
  const [suitImg, setSuitImg] = useState<HTMLImageElement | null>(null);

  // Print sheet configuration
  const [paperType, setPaperType] = useState<SheetPaperType>('A4');
  const [packagePreset, setPackagePreset] = useState<SheetPackagePreset>('6p4s');
  const [customPassportCount, setCustomPassportCount] = useState(6);
  const [customStampCount, setCustomStampCount] = useState(4);
  const [sheetGapMm, setSheetGapMm] = useState(3);
  const [showCropMarks, setShowCropMarks] = useState(true);
  const [sheetPreviewUrl, setSheetPreviewUrl] = useState<string | null>(null);

  // Webcam modal state
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Canvas & interaction refs
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    lastX: number;
    lastY: number;
  }>({ dragging: false, lastX: 0, lastY: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load suit image whenever suit.id changes
  useEffect(() => {
    let active = true;
    loadSuitOverlayImage(suit.id).then((img) => {
      if (active) setSuitImg(img);
    });
    return () => {
      active = false;
    };
  }, [suit.id]);

  // Helper: load any image source into editor
  const loadPhotoFromSrc = useCallback(async (src: string) => {
    const img = await loadImageElement(src);
    const canvas = imageToCanvas(img, 1100);
    baseCanvasRef.current = canvas;

    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d')!.drawImage(canvas, 0, 0);
    cutoutCanvasRef.current = copy;
    processedCanvasRef.current = copy;

    setHasImage(true);
    setBgRemoved(false);
    setBgStatusText(null);
    setAdjustments(DEFAULT_ADJUSTMENTS);
    setZoom(1.0);
    setPanX(0);
    setPanY(0);
    setRotation(0);
    setFlipH(false);
    setSuit((s) => ({ ...s, id: 'none', x: 0, y: 120, scale: 1.05 }));
    setImageVersion((v) => v + 1);
  }, []);

  const handleFileChange = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadPhotoFromSrc(reader.result);
      }
    };
    reader.readAsDataURL(files[0]);
  };

  // Recompute retouched subject canvas whenever cutout or adjustments change
  useEffect(() => {
    if (!cutoutCanvasRef.current) return;
    const hasAdj =
      adjustments.brightness !== 0 ||
      adjustments.contrast !== 0 ||
      adjustments.saturation !== 0 ||
      adjustments.warmth !== 0 ||
      adjustments.exposure !== 0 ||
      adjustments.smoothing !== 0 ||
      adjustments.sharpness !== 0;

    if (!hasAdj) {
      processedCanvasRef.current = cutoutCanvasRef.current;
    } else {
      processedCanvasRef.current = applyStudioRetouchAndFilters(
        cutoutCanvasRef.current,
        adjustments
      );
    }
    setImageVersion((v) => v + 1);
  }, [adjustments, bgRemoved, hasImage]);

  // Render a single crop tile at exact target resolution (e.g. 472x590 or 236x295 or 600x600)
  const renderCroppedTile = useCallback(
    (targetW: number, targetH: number): HTMLCanvasElement => {
      const tile = document.createElement('canvas');
      tile.width = targetW;
      tile.height = targetH;
      const ctx = tile.getContext('2d')!;

      // Outer white inner-padding area (if border & padding enabled)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);

      const scaleFactor = targetW / CROP_PRESETS[cropPreset].width;
      const pad = borderPx > 0 ? Math.round(innerPaddingPx * scaleFactor) : 0;
      const innerW = targetW - pad * 2;
      const innerH = targetH - pad * 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(pad, pad, innerW, innerH);
      ctx.clip();

      // Background Fill inside photo frame
      if (bgRemoved) {
        ctx.fillStyle = bgColor;
        ctx.fillRect(pad, pad, innerW, innerH);
      } else {
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(pad, pad, innerW, innerH);
      }

      const subject = processedCanvasRef.current;
      if (subject) {
        const baseScale = Math.max(innerW / subject.width, innerH / subject.height);
        const totalScale = baseScale * zoom;

        ctx.save();
        ctx.translate(
          targetW / 2 + panX * scaleFactor,
          targetH / 2 + panY * scaleFactor
        );
        ctx.rotate((rotation * Math.PI) / 180);
        if (flipH) ctx.scale(-1, 1);

        const drawW = subject.width * totalScale;
        const drawH = subject.height * totalScale;
        ctx.drawImage(subject, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }

      // Formal Suit / Attire Overlay
      if (suit.id !== 'none' && suitImg) {
        const suitW = innerW * 1.05 * suit.scale;
        const suitH = suitW * (suitImg.height / suitImg.width);
        const sx = targetW / 2 + suit.x * scaleFactor - suitW / 2;
        const sy = targetH / 2 + suit.y * scaleFactor - suitH / 2;
        ctx.drawImage(suitImg, sx, sy, suitW, suitH);
      }

      ctx.restore();

      // Optional Black Frame Border
      if (borderPx > 0) {
        const b = Math.max(1, Math.round(borderPx * scaleFactor));
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = b;
        ctx.strokeRect(b / 2, b / 2, targetW - b, targetH - b);
      }

      return tile;
    },
    [
      cropPreset,
      borderPx,
      innerPaddingPx,
      bgRemoved,
      bgColor,
      zoom,
      panX,
      panY,
      rotation,
      flipH,
      suit,
      suitImg,
    ]
  );

  // Redraw interactive studio preview canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const preset = CROP_PRESETS[cropPreset];
    canvas.width = preset.width;
    canvas.height = preset.height;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!hasImage) return;
    const tile = renderCroppedTile(preset.width, preset.height);
    ctx.drawImage(tile, 0, 0);

    // Subtle studio head-guide overlay (never exported in final print/PNG)
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 180, 0, 0.45)';
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.2;
    // Head oval guide
    ctx.beginPath();
    ctx.ellipse(
      preset.width / 2,
      preset.height * 0.41,
      preset.width * 0.24,
      preset.height * 0.27,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    // Center vertical hairline
    ctx.beginPath();
    ctx.moveTo(preset.width / 2, 12);
    ctx.lineTo(preset.width / 2, preset.height - 12);
    ctx.stroke();
    ctx.restore();
  }, [hasImage, imageVersion, cropPreset, renderCroppedTile]);

  // Compute exact package copy counts
  const getPackageCounts = useCallback((): { passport: number; stamp: number } => {
    switch (packagePreset) {
      case '4p':
        return { passport: 4, stamp: 0 };
      case '6p4s':
        return { passport: 6, stamp: 4 };
      case '8p8s':
        return { passport: 8, stamp: 8 };
      case '12p':
        return { passport: 12, stamp: 0 };
      case 'custom':
        return { passport: customPassportCount, stamp: customStampCount };
    }
  }, [packagePreset, customPassportCount, customStampCount]);

  // Render full 300 DPI A4 or 4R print sheet
  const buildPrintSheetCanvas = useCallback((): HTMLCanvasElement => {
    const DPI = 300;
    const MM_TO_PX = DPI / 25.4;

    const sheetW = paperType === 'A4' ? 2480 : 1200; // 210mm vs 4in
    const sheetH = paperType === 'A4' ? 3508 : 1800; // 297mm vs 6in

    const sheet = document.createElement('canvas');
    sheet.width = sheetW;
    sheet.height = sheetH;
    const ctx = sheet.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheetW, sheetH);

    const { passport: pCount, stamp: sCount } = getPackageCounts();
    const gapPx = Math.round(sheetGapMm * MM_TO_PX);
    const marginPx = Math.round((paperType === 'A4' ? 10 : 4) * MM_TO_PX);

    // Tile dimensions at 300 DPI
    const passW = cropPreset === 'visa' ? 600 : 472; // 40mm or 2in
    const passH = cropPreset === 'visa' ? 600 : 590; // 50mm or 2in
    const stampW = 236; // 20mm
    const stampH = 295; // 25mm

    const passportTile = renderCroppedTile(passW, passH);
    const stampTile = renderCroppedTile(stampW, stampH);

    const drawCropMarks = (x: number, y: number, w: number, h: number) => {
      if (!showCropMarks) return;
      const m = 12;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x - m, y);
      ctx.lineTo(x - 3, y);
      ctx.moveTo(x, y - m);
      ctx.lineTo(x, y - 3);
      // Top-right
      ctx.moveTo(x + w + 3, y);
      ctx.lineTo(x + w + m, y);
      ctx.moveTo(x + w, y - m);
      ctx.lineTo(x + w, y - 3);
      // Bottom-left
      ctx.moveTo(x - m, y + h);
      ctx.lineTo(x - 3, y + h);
      ctx.moveTo(x, y + h + 3);
      ctx.lineTo(x, y + h + m);
      // Bottom-right
      ctx.moveTo(x + w + 3, y + h);
      ctx.lineTo(x + w + m, y + h);
      ctx.moveTo(x + w, y + h + 3);
      ctx.lineTo(x + w, y + h + m);
      ctx.stroke();
    };

    let cursorY = marginPx;

    // Pack Passport copies
    if (pCount > 0) {
      const cols = Math.max(1, Math.floor((sheetW - marginPx * 2 + gapPx) / (passW + gapPx)));
      const totalRowW = (Math.min(pCount, cols) * passW) + (Math.min(pCount, cols) - 1) * gapPx;
      const startX = Math.max(marginPx, Math.round((sheetW - totalRowW) / 2));

      for (let i = 0; i < pCount; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = startX + col * (passW + gapPx);
        const y = cursorY + row * (passH + gapPx);
        if (y + passH <= sheetH - marginPx) {
          ctx.drawImage(passportTile, x, y);
          drawCropMarks(x, y, passW, passH);
        }
      }
      const rowsUsed = Math.ceil(pCount / cols);
      cursorY += rowsUsed * (passH + gapPx) + Math.round(gapPx * 1.2);
    }

    // Pack Stamp copies
    if (sCount > 0) {
      const cols = Math.max(1, Math.floor((sheetW - marginPx * 2 + gapPx) / (stampW + gapPx)));
      const totalRowW = (Math.min(sCount, cols) * stampW) + (Math.min(sCount, cols) - 1) * gapPx;
      const startX = Math.max(marginPx, Math.round((sheetW - totalRowW) / 2));

      for (let i = 0; i < sCount; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = startX + col * (stampW + gapPx);
        const y = cursorY + row * (stampH + gapPx);
        if (y + stampH <= sheetH - marginPx) {
          ctx.drawImage(stampTile, x, y);
          drawCropMarks(x, y, stampW, stampH);
        }
      }
    }

    return sheet;
  }, [paperType, getPackageCounts, sheetGapMm, cropPreset, renderCroppedTile, showCropMarks]);

  // Refresh Sheet preview whenever sheet tab is open or relevant settings change
  useEffect(() => {
    if (!hasImage) {
      setSheetPreviewUrl(null);
      return;
    }
    const timer = setTimeout(() => {
      const c = buildPrintSheetCanvas();
      setSheetPreviewUrl(c.toDataURL('image/png'));
    }, 60);
    return () => clearTimeout(timer);
  }, [hasImage, imageVersion, buildPrintSheetCanvas]);

  // Background removal handlers
  const handleInstantBgRemove = () => {
    if (!baseCanvasRef.current) return;
    setIsRemovingBg(true);
    setBgStatusText('Running smart color-threshold cutout...');
    setTimeout(() => {
      const res = removeBackgroundSmart(baseCanvasRef.current!, bgTolerance);
      cutoutCanvasRef.current = res;
      processedCanvasRef.current = applyStudioRetouchAndFilters(res, adjustments);
      setBgRemoved(true);
      setIsRemovingBg(false);
      setBgStatusText('Smart cutout applied');
      setImageVersion((v) => v + 1);
    }, 20);
  };

  const handleNeuralBgRemove = async () => {
    if (!baseCanvasRef.current) return;
    setIsRemovingBg(true);
    try {
      const res = await removeBackgroundNeural(baseCanvasRef.current, (s) =>
        setBgStatusText(s)
      );
      cutoutCanvasRef.current = res;
      processedCanvasRef.current = applyStudioRetouchAndFilters(res, adjustments);
      setBgRemoved(true);
      setBgStatusText('AI neural cutout complete');
      setImageVersion((v) => v + 1);
    } catch {
      // Seamless fallback to Smart Cutout if offline/blocked
      const fallback = removeBackgroundSmart(baseCanvasRef.current, bgTolerance);
      cutoutCanvasRef.current = fallback;
      processedCanvasRef.current = applyStudioRetouchAndFilters(fallback, adjustments);
      setBgRemoved(true);
      setBgStatusText('Offline fallback: Smart edge cutout applied');
      setImageVersion((v) => v + 1);
    } finally {
      setIsRemovingBg(false);
    }
  };

  const handleResetMask = () => {
    if (!baseCanvasRef.current) return;
    const copy = document.createElement('canvas');
    copy.width = baseCanvasRef.current.width;
    copy.height = baseCanvasRef.current.height;
    copy.getContext('2d')!.drawImage(baseCanvasRef.current, 0, 0);
    cutoutCanvasRef.current = copy;
    processedCanvasRef.current = applyStudioRetouchAndFilters(copy, adjustments);
    setBgRemoved(false);
    setBgStatusText('Original background restored');
    setImageVersion((v) => v + 1);
  };

  // Manual Erase / Restore brush coordinate mapping
  const applyBrushAtClientPoint = (clientX: number, clientY: number, mode: 'brush-erase' | 'brush-restore') => {
    const canvas = previewCanvasRef.current;
    const cutout = cutoutCanvasRef.current;
    const base = baseCanvasRef.current;
    if (!canvas || !cutout || !base) return;

    const rect = canvas.getBoundingClientRect();
    const preset = CROP_PRESETS[cropPreset];
    const px = ((clientX - rect.left) / rect.width) * preset.width;
    const py = ((clientY - rect.top) / rect.height) * preset.height;

    const pad = borderPx > 0 ? innerPaddingPx : 0;
    const innerW = preset.width - pad * 2;
    const innerH = preset.height - pad * 2;
    const baseScale = Math.max(innerW / cutout.width, innerH / cutout.height);
    const totalScale = baseScale * zoom;

    // Inverse transform from preview canvas coordinates back to cutout image coordinates
    let dx = px - (preset.width / 2 + panX);
    let dy = py - (preset.height / 2 + panY);
    const rad = (-rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    const fx = flipH ? -rx : rx;
    const imgX = fx / totalScale + cutout.width / 2;
    const imgY = ry / totalScale + cutout.height / 2;
    const r = (brushSize / totalScale) * 0.5;

    const cCtx = cutout.getContext('2d')!;
    if (mode === 'brush-erase') {
      cCtx.save();
      cCtx.globalCompositeOperation = 'destination-out';
      cCtx.beginPath();
      cCtx.arc(imgX, imgY, r, 0, Math.PI * 2);
      cCtx.fill();
      cCtx.restore();
      setBgRemoved(true);
    } else {
      cCtx.save();
      cCtx.beginPath();
      cCtx.arc(imgX, imgY, r, 0, Math.PI * 2);
      cCtx.clip();
      cCtx.drawImage(base, 0, 0);
      cCtx.restore();
    }
    processedCanvasRef.current = applyStudioRetouchAndFilters(cutout, adjustments);
    setImageVersion((v) => v + 1);
  };

  // Pointer handlers on preview canvas
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage) return;
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    dragStateRef.current = { dragging: true, lastX: e.clientX, lastY: e.clientY };

    if (pointerMode === 'brush-erase' || pointerMode === 'brush-restore') {
      applyBrushAtClientPoint(e.clientX, e.clientY, pointerMode);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.dragging || !hasImage) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    const dx = (e.clientX - dragStateRef.current.lastX) * scaleX;
    const dy = (e.clientY - dragStateRef.current.lastY) * scaleY;
    dragStateRef.current.lastX = e.clientX;
    dragStateRef.current.lastY = e.clientY;

    if (pointerMode === 'pan-subject') {
      setPanX((p) => Math.round(p + dx));
      setPanY((p) => Math.round(p + dy));
    } else if (pointerMode === 'move-suit') {
      setSuit((s) => ({
        ...s,
        x: Math.round(s.x + dx),
        y: Math.round(s.y + dy),
      }));
    } else if (pointerMode === 'brush-erase' || pointerMode === 'brush-restore') {
      applyBrushAtClientPoint(e.clientX, e.clientY, pointerMode);
    }
  };

  const handleCanvasPointerUp = () => {
    dragStateRef.current.dragging = false;
  };

  // Auto Studio Retouch 1-Click Canvas Preset
  const handleAutoRetouch = () => {
    setAdjustments({
      brightness: 7,
      contrast: 10,
      saturation: 8,
      warmth: 5,
      exposure: 6,
      smoothing: 42,
      sharpness: 38,
    });
  };

  // Webcam lifecycle
  const openWebcam = async () => {
    setWebcamError(null);
    setWebcamOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setWebcamError('Camera access denied or no webcam detected on this device.');
    }
  };

  const closeWebcam = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setWebcamOpen(false);
  };

  const captureWebcam = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext('2d')!;
    // Mirror capture like standard selfie studio camera
    ctx.translate(c.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(v, 0, 0);
    closeWebcam();
    loadPhotoFromSrc(c.toDataURL('image/png'));
  };

  // Downloads & Print
  const handleDownloadSinglePng = () => {
    if (!hasImage) return;
    const p = CROP_PRESETS[cropPreset];
    const tile = renderCroppedTile(p.width, p.height);
    const a = document.createElement('a');
    a.download = `abirstudio-${cropPreset}-${p.width}x${p.height}.png`;
    a.href = tile.toDataURL('image/png');
    a.click();
  };

  const handleDownloadSheetPng = () => {
    if (!hasImage) return;
    const sheet = buildPrintSheetCanvas();
    const a = document.createElement('a');
    a.download = `abirstudio-${paperType}-sheet-300dpi.png`;
    a.href = sheet.toDataURL('image/png');
    a.click();
  };

  const handleDownloadSheetPdf = () => {
    if (!hasImage) return;
    const sheet = buildPrintSheetCanvas();
    exportImageToPdf(
      sheet.toDataURL('image/png'),
      paperType,
      `abirstudio-${paperType}-sheet-300dpi.pdf`
    );
  };

  const handlePrintSheet = () => {
    if (!hasImage) return;
    const dataUrl = sheetPreviewUrl || buildPrintSheetCanvas().toDataURL('image/png');
    onTriggerPrint({
      type: 'sheet-image',
      title: `Passport Photo Sheet (${paperType})`,
      dataUrl,
      pageSize: paperType,
    });
  };

  const handleSendToCv = () => {
    if (!hasImage || !onUseInCv) return;
    const tile = renderCroppedTile(472, 590);
    onUseInCv(tile.toDataURL('image/jpeg', 0.92));
  };

  return (
    <div className="space-y-4">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            AI Passport & Stamp Photo Maker
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            BD Studio Standard · 40×50mm Passport & 20×25mm Stamp · 300 DPI Print Sheets
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFileChange(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Upload Photo
          </button>
          <button
            type="button"
            onClick={openWebcam}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="h-3.5 w-3.5" />
            Webcam
          </button>
          <button
            type="button"
            onClick={() => loadPhotoFromSrc(DEMO_PASSPORT_PORTRAIT_URL)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F4B400]/50 bg-[#F4B400]/15 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-[#F4B400]/25 dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Load Demo Sample
          </button>

          {hasImage && (
            <>
              <button
                type="button"
                onClick={handleAutoRetouch}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#F4B400] bg-[#F4B400] px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Auto Studio Retouch
              </button>
              <button
                type="button"
                onClick={handleDownloadSinglePng}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Single PNG
              </button>
            </>
          )}
          <button
            type="button"
            disabled={!hasImage}
            onClick={handlePrintSheet}
            title={hasImage ? `Direct Print ${paperType} Sheet` : 'Upload or load a photo first'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-[#F4B400]" />
            Direct Print ({paperType})
          </button>
        </div>
      </div>

      {/* Main Split Studio Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* Left: Interactive Canvas Viewport (7 cols) */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          {/* Canvas Toolbar */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setPointerMode('pan-subject')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  pointerMode === 'pan-subject'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <Move className="h-3.5 w-3.5" />
                Pan Subject
              </button>
              <button
                type="button"
                onClick={() => {
                  setPointerMode('move-suit');
                  setActiveTab('suit');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  pointerMode === 'move-suit'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                Move Suit
              </button>
              <button
                type="button"
                onClick={() => {
                  setPointerMode('brush-erase');
                  setActiveTab('bg');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  pointerMode === 'brush-erase'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <Eraser className="h-3.5 w-3.5" />
                Erase
              </button>
              <button
                type="button"
                onClick={() => {
                  setPointerMode('brush-restore');
                  setActiveTab('bg');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  pointerMode === 'brush-restore'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <Paintbrush className="h-3.5 w-3.5" />
                Restore
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>{CROP_PRESETS[cropPreset].width} × {CROP_PRESETS[cropPreset].height} px</span>
              <span>·</span>
              <span>300 DPI</span>
            </div>
          </div>

          {/* Canvas Dropzone or Live Preview */}
          {!hasImage ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileChange(e.dataTransfer.files);
              }}
              className="flex min-h-[460px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-8 text-center dark:border-slate-700 dark:bg-slate-800/40"
            >
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F4C81]/10 text-[#0F4C81] dark:bg-[#0F4C81]/30 dark:text-sky-300">
                <ImagePlus className="h-6 w-6" />
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Drop a portrait photo here
              </h3>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                Supports JPG, PNG, WebP. Capture from webcam or load our demo studio portrait to test background removal, suit overlay, and A4 sheet printing immediately.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer"
                >
                  Choose Image File
                </button>
                <button
                  type="button"
                  onClick={() => loadPhotoFromSrc(DEMO_PASSPORT_PORTRAIT_URL)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  Load Demo Sample
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 items-start">
              {/* Single Tile Editor Canvas */}
              <div className="flex flex-col items-center">
                <div className="mb-2 flex w-full items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Interactive Studio Canvas</span>
                  <span className="font-mono">{CROP_PRESETS[cropPreset].mmLabel}</span>
                </div>
                <div className="checkerboard-bg flex w-full items-center justify-center rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                  <canvas
                    ref={previewCanvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                    className={`max-h-[410px] w-auto max-w-full rounded shadow-sm touch-none ${
                      pointerMode.startsWith('brush') ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                    }`}
                  />
                </div>
                {onUseInCv && (
                  <button
                    type="button"
                    onClick={handleSendToCv}
                    className="mt-2.5 w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    Use This Photo in CV Builder
                  </button>
                )}
              </div>

              {/* Live Print Sheet Mini-Preview */}
              <div className="flex flex-col items-center">
                <div className="mb-2 flex w-full items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Live {paperType} Print Sheet</span>
                  <span className="font-mono tabular-nums">
                    {getPackageCounts().passport}P + {getPackageCounts().stamp}S
                  </span>
                </div>
                <div className="flex w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-100 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                  {sheetPreviewUrl ? (
                    <img
                      src={sheetPreviewUrl}
                      alt="Print Sheet Preview"
                      className="max-h-[410px] w-auto max-w-full rounded border border-slate-300 bg-white shadow-sm dark:border-slate-600"
                    />
                  ) : (
                    <div className="h-[340px] w-[240px] animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                  )}
                </div>
                <div className="mt-2.5 grid w-full grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSheetPng}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    300 DPI PNG
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSheetPdf}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    300 DPI PDF
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Studio Controls Panel (5 cols) */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {/* Control Tabs */}
          <div className="grid grid-cols-5 border-b border-slate-200 p-1.5 gap-1 dark:border-slate-800">
            {(
              [
                { id: 'crop', label: 'Crop', icon: Scissors },
                { id: 'bg', label: 'BG Cut', icon: Layers },
                { id: 'retouch', label: 'Retouch', icon: SlidersHorizontal },
                { id: 'suit', label: 'Suit', icon: UserCheck },
                { id: 'sheet', label: 'Sheet', icon: Printer },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-lg py-2 px-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0F4C81] text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4 space-y-4">
            {/* TAB 1: CROP & TRANSFORM */}
            {activeTab === 'crop' && (
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Bangladesh Standard Crop Size
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(Object.keys(CROP_PRESETS) as PassportCropPreset[]).map((key) => {
                      const p = CROP_PRESETS[key];
                      const selected = cropPreset === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setCropPreset(key)}
                          className={`rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                            selected
                              ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] dark:border-[#F4B400] dark:bg-[#F4B400]/10 dark:text-[#F4B400]'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <div className="text-xs font-semibold">{p.label}</div>
                          <div className="text-[11px] font-mono opacity-80">{p.mmLabel}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">Zoom</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white">{Math.round(zoom * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.6}
                      step={0.02}
                      value={zoom}
                      onChange={(e) => setZoom(parseFloat(e.target.value))}
                      className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">Rotate Angle</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white">{rotation}°</span>
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={0.5}
                      value={rotation}
                      onChange={(e) => setRotation(parseFloat(e.target.value))}
                      className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFlipH((f) => !f)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                      flipH
                        ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] dark:border-[#F4B400] dark:text-[#F4B400]'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    Flip Horizontal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPanX(0);
                      setPanY(0);
                      setRotation(0);
                      setFlipH(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                </div>

                <div className="border-t border-slate-100 pt-3 dark:border-slate-800 space-y-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Black Frame Border
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {([0, 1, 2] as const).map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setBorderPx(b)}
                          className={`rounded-lg border py-1.5 text-xs font-medium cursor-pointer ${
                            borderPx === b
                              ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                              : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {b === 0 ? 'None' : `${b}px Frame`}
                        </button>
                      ))}
                    </div>
                  </div>
                  {borderPx > 0 && (
                    <div>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="text-slate-600 dark:text-slate-300">White Inner Margin</span>
                        <span className="font-mono tabular-nums">{innerPaddingPx} px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={16}
                        step={1}
                        value={innerPaddingPx}
                        onChange={(e) => setInnerPaddingPx(parseInt(e.target.value, 10))}
                        className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: BACKGROUND REMOVAL & COLOR */}
            {activeTab === 'bg' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!hasImage || isRemovingBg}
                    onClick={handleInstantBgRemove}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Smart Edge Cutout
                  </button>
                  <button
                    type="button"
                    disabled={!hasImage || isRemovingBg}
                    onClick={handleNeuralBgRemove}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#0F4C81]/40 bg-[#0F4C81]/10 px-3 py-2.5 text-xs font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/20 disabled:opacity-50 dark:border-[#F4B400]/50 dark:bg-[#F4B400]/10 dark:text-[#F4B400] cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Local Neural Cut
                  </button>
                </div>

                {bgStatusText && (
                  <div className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {bgStatusText}
                  </div>
                )}

                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">Smart Cutout Tolerance</span>
                    <span className="font-mono tabular-nums">{bgTolerance}</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={80}
                    value={bgTolerance}
                    onChange={(e) => setBgTolerance(parseInt(e.target.value, 10))}
                    className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                  />
                </div>

                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      1-Click Studio Background Colors
                    </span>
                    <button
                      type="button"
                      onClick={handleResetMask}
                      disabled={!hasImage}
                      className="text-xs text-slate-500 underline hover:text-slate-800 dark:text-slate-400 cursor-pointer"
                    >
                      Restore Original BG
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {BG_PRESETS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => {
                          setBgColor(c.hex);
                          if (!bgRemoved && hasImage) handleInstantBgRemove();
                        }}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                          bgColor === c.hex && bgRemoved
                            ? 'border-[#0F4C81] ring-1 ring-[#0F4C81] dark:border-[#F4B400] dark:ring-[#F4B400]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span
                          className="h-4 w-4 shrink-0 rounded border border-slate-300"
                          style={{ backgroundColor: c.hex }}
                        />
                        <span className="truncate text-slate-700 dark:text-slate-200">{c.name}</span>
                      </button>
                    ))}
                    <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="color"
                        value={bgColor}
                        onChange={(e) => {
                          setBgColor(e.target.value);
                          if (!bgRemoved && hasImage) handleInstantBgRemove();
                        }}
                        className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span>Custom</span>
                    </label>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Manual Erase / Restore Brush
                    </span>
                    <span className="font-mono text-xs text-slate-500">{brushSize}px</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPointerMode('brush-erase')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs font-medium cursor-pointer ${
                        pointerMode === 'brush-erase'
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      Erase Brush
                    </button>
                    <button
                      type="button"
                      onClick={() => setPointerMode('brush-restore')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs font-medium cursor-pointer ${
                        pointerMode === 'brush-restore'
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Paintbrush className="h-3.5 w-3.5" />
                      Restore Brush
                    </button>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={70}
                    value={brushSize}
                    onChange={(e) => setBrushSize(parseInt(e.target.value, 10))}
                    className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                  />
                </div>
              </div>
            )}

            {/* TAB 3: FACE RETOUCH & ENHANCEMENT */}
            {activeTab === 'retouch' && (
              <div className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!hasImage}
                    onClick={handleAutoRetouch}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#F4B400]" />
                    1-Click Auto Studio Retouch
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustments(DEFAULT_ADJUSTMENTS)}
                    className="rounded-lg border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Reset
                  </button>
                </div>

                {(
                  [
                    { key: 'smoothing', label: 'Skin Smoothing / Blemish Soften', min: 0, max: 100 },
                    { key: 'sharpness', label: 'Unsharp Mask / Clarity', min: 0, max: 100 },
                    { key: 'exposure', label: 'Studio Exposure', min: -40, max: 40 },
                    { key: 'brightness', label: 'Brightness', min: -40, max: 40 },
                    { key: 'contrast', label: 'Contrast', min: -40, max: 40 },
                    { key: 'saturation', label: 'Saturation', min: -40, max: 40 },
                    { key: 'warmth', label: 'Warmth (Temperature)', min: -40, max: 40 },
                  ] as const
                ).map((item) => (
                  <div key={item.key}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">{item.label}</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {adjustments[item.key]}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={item.min}
                      max={item.max}
                      value={adjustments[item.key]}
                      onChange={(e) =>
                        setAdjustments((prev) => ({
                          ...prev,
                          [item.key]: parseInt(e.target.value, 10),
                        }))
                      }
                      className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* TAB 4: FORMAL DRESS / SUIT OVERLAY */}
            {activeTab === 'suit' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Studio Formal Dress & Suit Overlays (Draggable)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {SUIT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSuit((s) => ({ ...s, id: opt.id }));
                          if (opt.id !== 'none') setPointerMode('move-suit');
                        }}
                        className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                          suit.id === opt.id
                            ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] dark:border-[#F4B400] dark:bg-[#F4B400]/10 dark:text-[#F4B400]'
                            : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[11px] opacity-75">{opt.subtitle}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {suit.id !== 'none' && (
                  <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Drag directly on the canvas with Move Suit active, or fine-tune below:
                    </p>
                    <div>
                      <div className="mb-1 flex justify-between text-xs">
                        <span>Suit Scale</span>
                        <span className="font-mono tabular-nums">{Math.round(suit.scale * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.6}
                        max={1.7}
                        step={0.02}
                        value={suit.scale}
                        onChange={(e) => setSuit((s) => ({ ...s, scale: parseFloat(e.target.value) }))}
                        className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-xs">
                        <span>Vertical Position (Y)</span>
                        <span className="font-mono tabular-nums">{suit.y} px</span>
                      </div>
                      <input
                        type="range"
                        min={-20}
                        max={260}
                        step={2}
                        value={suit.y}
                        onChange={(e) => setSuit((s) => ({ ...s, y: parseInt(e.target.value, 10) }))}
                        className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-xs">
                        <span>Horizontal Position (X)</span>
                        <span className="font-mono tabular-nums">{suit.x} px</span>
                      </div>
                      <input
                        type="range"
                        min={-120}
                        max={120}
                        step={2}
                        value={suit.x}
                        onChange={(e) => setSuit((s) => ({ ...s, x: parseInt(e.target.value, 10) }))}
                        className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: MULTI-COPY PRINT SHEET */}
            {activeTab === 'sheet' && (
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Paper Size
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'A4', label: 'A4 Sheet', sub: '210 × 297 mm' },
                        { id: '4R', label: '4R Photo', sub: '4 × 6 inch' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPaperType(p.id)}
                        className={`rounded-lg border p-2.5 text-left cursor-pointer ${
                          paperType === p.id
                            ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] dark:border-[#F4B400] dark:bg-[#F4B400]/10 dark:text-[#F4B400]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-semibold">{p.label}</div>
                        <div className="text-[11px] font-mono opacity-80">{p.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    1-Click Studio Packages
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: '4p', label: '4 Passport Copies' },
                        { id: '6p4s', label: '6 Passport + 4 Stamp' },
                        { id: '8p8s', label: '8 Passport + 8 Stamp' },
                        { id: '12p', label: '12 Passport Copies' },
                        { id: 'custom', label: 'Custom Combo' },
                      ] as const
                    ).map((pkg) => (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setPackagePreset(pkg.id)}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium text-left cursor-pointer ${
                          packagePreset === pkg.id
                            ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                        } ${pkg.id === 'custom' ? 'col-span-2 text-center' : ''}`}
                      >
                        {pkg.label}
                      </button>
                    ))}
                  </div>
                </div>

                {packagePreset === 'custom' && (
                  <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                    <div>
                      <label className="mb-1 block text-xs text-slate-600 dark:text-slate-300">
                        Passport Copies
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={25}
                        value={customPassportCount}
                        onChange={(e) => setCustomPassportCount(Math.max(0, parseInt(e.target.value || '0', 10)))}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono dark:border-slate-600 dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-600 dark:text-slate-300">
                        Stamp Copies
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={40}
                        value={customStampCount}
                        onChange={(e) => setCustomStampCount(Math.max(0, parseInt(e.target.value || '0', 10)))}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono dark:border-slate-600 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">Gap Between Photos</span>
                    <span className="font-mono tabular-nums">{sheetGapMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={0.5}
                    value={sheetGapMm}
                    onChange={(e) => setSheetGapMm(parseFloat(e.target.value))}
                    className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                  />
                </div>

                <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200 cursor-pointer">
                  <span>Include Scissor Crop Marks</span>
                  <input
                    type="checkbox"
                    checked={showCropMarks}
                    onChange={(e) => setShowCropMarks(e.target.checked)}
                    className="h-4 w-4 accent-[#0F4C81]"
                  />
                </label>

                <button
                  type="button"
                  disabled={!hasImage}
                  onClick={handlePrintSheet}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F4C81] py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  Print {paperType} Sheet Now
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Webcam Modal */}
      {webcamOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Studio Webcam Capture
              </h3>
              <button
                type="button"
                onClick={closeWebcam}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {webcamError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300">
                {webcamError}
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg bg-black">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="aspect-[4/3] w-full -scale-x-100 object-cover"
                />
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeWebcam}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              {!webcamError && (
                <button
                  type="button"
                  onClick={captureWebcam}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Capture Photo
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
