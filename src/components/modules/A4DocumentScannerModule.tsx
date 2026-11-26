import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Crop,
  Download,
  FileDown,
  FileText,
  Layers,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  RotateCw,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  CornerPoint,
  PrintJobPayload,
  ScannerFilterMode,
} from '../../types/studio';
import {
  applyScannerFilter,
  createCenteredA4Box,
  detectA4DocumentCornersLocal,
  exportMultiPageA4Pdf,
  insetQuadCorners,
  loadImageElement,
  padQuadCornersOutward,
  rotateCanvasDegrees,
  warpPerspective,
} from '../../utils/imageProcessing';
import { generateDemoA4DocumentImage } from '../../utils/demoGenerators';

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

const downloadDataUrl = (dataUrl: string, filename: string): void => {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

interface A4DocumentScannerModuleProps {
  onTriggerPrint: (job: PrintJobPayload) => void;
}

type A4MarginMm = 0 | 5 | 10;
type A4Orientation = 'portrait' | 'landscape';

interface A4ScannedPage {
  id: string;
  name: string;
  originalUrl: string;
  imageWidth: number;
  imageHeight: number;
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  rotation: 0 | 90 | 180 | 270;
  orientation: A4Orientation;
  filterMode: ScannerFilterMode;
  cleanupStrength: number; // 0..100
  brightness: number; // -40..40
  contrast: number; // -40..40
  marginMm: A4MarginMm;
  flattenedCanvas: HTMLCanvasElement | null;
  filteredUrl: string | null;
  a4SheetUrl: string | null; // 2480 x 3508 px (300 DPI) ready for direct print & PDF
}

const A4_PRINT_W = 2480; // 210mm @ 300 DPI
const A4_PRINT_H = 3508; // 297mm @ 300 DPI
const WARP_SHORT_SIDE = 1320;
const WARP_LONG_SIDE = 1867; // Exact √2 A4 aspect ratio

const CORNER_LABELS = ['TL', 'TR', 'BR', 'BL'] as const;

const FILTER_OPTIONS: Array<{
  id: ScannerFilterMode;
  label: string;
  desc: string;
}> = [
  { id: 'magic_pro', label: 'Magic Pro', desc: 'Pure white paper, zero shadow & stain' },
  { id: 'magic', label: 'Magic Color', desc: 'Crisp vivid color & bright paper' },
  { id: 'bw', label: 'B&W Pro', desc: 'Laser photocopy high-contrast ink' },
  { id: 'grayscale', label: 'Grayscale', desc: 'Clean balanced monochrome' },
  { id: 'original', label: 'Original', desc: 'Raw perspective-cropped scan' },
];

export const A4DocumentScannerModule: React.FC<A4DocumentScannerModuleProps> = ({
  onTriggerPrint,
}) => {
  const [pages, setPages] = useState<A4ScannedPage[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [workspaceView, setWorkspaceView] = useState<'preview' | 'crop'>('preview');
  const [isProcessing, setIsProcessing] = useState(false);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Live Camera Modal State
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const draggingRef = useRef<number | null>(null);

  const activePage = pages.find((p) => p.id === activePageId) || pages[0] || null;

  // Compose a 300 DPI A4 printable sheet (2480 x 3508 px) from the filtered warped document
  const composeA4PrintSheet = useCallback(
    async (
      filteredDataUrl: string,
      marginMm: A4MarginMm,
      orientation: A4Orientation
    ): Promise<string> => {
      const img = await loadImageElement(filteredDataUrl);
      const sheet = document.createElement('canvas');
      sheet.width = A4_PRINT_W;
      sheet.height = A4_PRINT_H;
      const ctx = sheet.getContext('2d')!;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, A4_PRINT_W, A4_PRINT_H);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Convert mm margin to 300 DPI pixels (11.811 px/mm)
      const padPx = Math.round(marginMm * (300 / 25.4));
      const availW = A4_PRINT_W - padPx * 2;
      const availH = A4_PRINT_H - padPx * 2;

      if (orientation === 'landscape') {
        // Rotate 90° clockwise onto portrait A4 paper so standard A4 printers print full-page without clipping
        ctx.save();
        ctx.translate(A4_PRINT_W / 2, A4_PRINT_H / 2);
        ctx.rotate(Math.PI / 2);
        const scale = Math.min(availH / img.width, availW / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      } else {
        const scale = Math.min(availW / img.width, availH / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        const dx = (A4_PRINT_W - dw) / 2;
        const dy = (A4_PRINT_H - dh) / 2;
        ctx.drawImage(img, dx, dy, dw, dh);
      }

      return sheet.toDataURL('image/png');
    },
    []
  );

  // Full local pipeline: Perspective Warp -> Rotation -> CamScanner Filter -> 300 DPI A4 Print Sheet
  const processA4Page = useCallback(
    async (
      img: HTMLImageElement,
      corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
      rotation: 0 | 90 | 180 | 270,
      orientation: A4Orientation,
      filterMode: ScannerFilterMode,
      brightness: number,
      contrast: number,
      cleanupStrength: number,
      marginMm: A4MarginMm
    ): Promise<{
      flattenedCanvas: HTMLCanvasElement;
      filteredUrl: string;
      a4SheetUrl: string;
    }> => {
      // Determine warp target dimensions based on the quad's orientation BEFORE user rotation
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const topW = Math.hypot(
        (corners[1].x - corners[0].x) * natW,
        (corners[1].y - corners[0].y) * natH
      );
      const botW = Math.hypot(
        (corners[2].x - corners[3].x) * natW,
        (corners[2].y - corners[3].y) * natH
      );
      const leftH = Math.hypot(
        (corners[3].x - corners[0].x) * natW,
        (corners[3].y - corners[0].y) * natH
      );
      const rightH = Math.hypot(
        (corners[2].x - corners[1].x) * natW,
        (corners[2].y - corners[1].y) * natH
      );
      const quadIsLandscape = (topW + botW) / 2 > (leftH + rightH) / 2 * 1.1;

      const targetW = quadIsLandscape ? WARP_LONG_SIDE : WARP_SHORT_SIDE;
      const targetH = quadIsLandscape ? WARP_SHORT_SIDE : WARP_LONG_SIDE;

      let flat = warpPerspective(img, corners, targetW, targetH);
      if (rotation !== 0) {
        flat = rotateCanvasDegrees(flat, rotation);
      }

      const filteredUrl = applyScannerFilter(
        flat,
        filterMode,
        brightness,
        contrast,
        cleanupStrength
      );
      const a4SheetUrl = await composeA4PrintSheet(filteredUrl, marginMm, orientation);

      return { flattenedCanvas: flat, filteredUrl, a4SheetUrl };
    },
    [composeA4PrintSheet]
  );

  // Add one or more uploaded images to the A4 scan queue
  const handleAddImages = useCallback(
    async (items: Array<{ url: string; name: string; presetCorners?: [CornerPoint, CornerPoint, CornerPoint, CornerPoint] }>) => {
      if (items.length === 0) return;
      setIsProcessing(true);
      setStatusMessage(
        items.length > 1
          ? `Scanning ${items.length} A4 pages & removing shadows...`
          : 'Auto-detecting A4 page corners & applying Magic Pro...'
      );

      try {
        const createdPages: A4ScannedPage[] = [];

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const img = await loadImageElement(item.url);
          const id = `a4_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          loadedImagesRef.current.set(id, img);

          const detected = item.presetCorners
            ? {
                corners: item.presetCorners,
                orientation: (img.naturalWidth > img.naturalHeight * 1.12 ? 'landscape' : 'portrait') as A4Orientation,
              }
            : detectA4DocumentCornersLocal(img);

          const result = await processA4Page(
            img,
            detected.corners,
            0,
            detected.orientation,
            'magic_pro',
            0,
            0,
            65,
            5
          );

          createdPages.push({
            id,
            name: item.name,
            originalUrl: item.url,
            imageWidth: img.naturalWidth || img.width,
            imageHeight: img.naturalHeight || img.height,
            corners: detected.corners,
            rotation: 0,
            orientation: detected.orientation,
            filterMode: 'magic_pro',
            cleanupStrength: 65,
            brightness: 0,
            contrast: 0,
            marginMm: 5,
            flattenedCanvas: result.flattenedCanvas,
            filteredUrl: result.filteredUrl,
            a4SheetUrl: result.a4SheetUrl,
          });
        }

        setPages((prev) => [...prev, ...createdPages]);
        setActivePageId(createdPages[createdPages.length - 1].id);
        setWorkspaceView('preview');
        setStatusMessage(
          createdPages.length > 1
            ? `${createdPages.length} A4 pages scanned & enhanced with Magic Pro.`
            : 'A4 page auto-cropped & cleaned! Ready for Direct Print A4.'
        );
      } catch {
        setStatusMessage('Could not scan image. Please try another photo.');
      } finally {
        setIsProcessing(false);
      }
    },
    [processA4Page]
  );

  const handleFileSelect = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) return;

    const prepared: Array<{ url: string; name: string }> = [];
    for (const file of validFiles) {
      const url = await readFileAsDataUrl(file);
      prepared.push({
        url,
        name: file.name.replace(/\.[^.]+$/, '') || 'Scanned Page',
      });
    }
    await handleAddImages(prepared);
  };

  const handleLoadDemoA4 = async () => {
    const demo = generateDemoA4DocumentImage();
    await handleAddImages([
      {
        url: demo.url,
        name: 'Demo Official A4 Form',
        presetCorners: demo.corners,
      },
    ]);
  };

  // Re-filter active page when filter/brightness/contrast/cleanup/margin changes (fast path using cached flattenedCanvas)
  const updateActivePageSettings = useCallback(
    async (patch: Partial<Pick<A4ScannedPage, 'filterMode' | 'cleanupStrength' | 'brightness' | 'contrast' | 'marginMm' | 'orientation'>>) => {
      if (!activePage) return;
      const next: A4ScannedPage = { ...activePage, ...patch };

      // Optimistically update sliders/controls
      setPages((prev) => prev.map((p) => (p.id === next.id ? next : p)));

      if (!next.flattenedCanvas) return;
      const filteredUrl = applyScannerFilter(
        next.flattenedCanvas,
        next.filterMode,
        next.brightness,
        next.contrast,
        next.cleanupStrength
      );
      const a4SheetUrl = await composeA4PrintSheet(
        filteredUrl,
        next.marginMm,
        next.orientation
      );

      setPages((prev) =>
        prev.map((p) =>
          p.id === next.id ? { ...p, ...patch, filteredUrl, a4SheetUrl } : p
        )
      );
    },
    [activePage, composeA4PrintSheet]
  );

  // Re-warp active page when corners or rotation change
  const rewarpActivePage = useCallback(
    async (
      nextCorners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
      nextRotation: 0 | 90 | 180 | 270,
      nextOrientation?: A4Orientation
    ) => {
      if (!activePage) return;
      let img = loadedImagesRef.current.get(activePage.id);
      if (!img) {
        img = await loadImageElement(activePage.originalUrl);
        loadedImagesRef.current.set(activePage.id, img);
      }

      const targetOrientation = nextOrientation ?? activePage.orientation;
      const result = await processA4Page(
        img,
        nextCorners,
        nextRotation,
        targetOrientation,
        activePage.filterMode,
        activePage.brightness,
        activePage.contrast,
        activePage.cleanupStrength,
        activePage.marginMm
      );

      setPages((prev) =>
        prev.map((p) =>
          p.id === activePage.id
            ? {
                ...p,
                corners: nextCorners,
                rotation: nextRotation,
                orientation: targetOrientation,
                flattenedCanvas: result.flattenedCanvas,
                filteredUrl: result.filteredUrl,
                a4SheetUrl: result.a4SheetUrl,
              }
            : p
        )
      );
    },
    [activePage, processA4Page]
  );

  // Interactive 4-Corner Crop Canvas Drawing + 3.2x Zoomed Magnifier Loupe
  const drawCropOverlay = useCallback(() => {
    const canvas = cropCanvasRef.current;
    if (!canvas || !activePage) return;
    const img = loadedImagesRef.current.get(activePage.id);
    if (!img) return;

    const maxW = 720;
    const maxH = 620;
    const scale = Math.min(maxW / img.width, maxH / img.height, 1);
    const cw = Math.max(220, Math.round(img.width * scale));
    const ch = Math.max(220, Math.round(img.height * scale));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);

    const pts = activePage.corners.map((p) => ({ x: p.x * cw, y: p.y * ch }));

    // Dim outer cropped region
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();

    // 3x3 interior perspective alignment grid
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 180, 0, 0.38)';
    ctx.lineWidth = 1;
    for (const t of [1 / 3, 2 / 3]) {
      ctx.beginPath();
      ctx.moveTo(
        pts[0].x + (pts[1].x - pts[0].x) * t,
        pts[0].y + (pts[1].y - pts[0].y) * t
      );
      ctx.lineTo(
        pts[3].x + (pts[2].x - pts[3].x) * t,
        pts[3].y + (pts[2].y - pts[3].y) * t
      );
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(
        pts[0].x + (pts[3].x - pts[0].x) * t,
        pts[0].y + (pts[3].y - pts[0].y) * t
      );
      ctx.lineTo(
        pts[1].x + (pts[2].x - pts[1].x) * t,
        pts[1].y + (pts[2].y - pts[1].y) * t
      );
      ctx.stroke();
    }
    ctx.restore();

    // Crisp outer polygon border
    ctx.save();
    ctx.strokeStyle = '#F4B400';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Draggable handles
    pts.forEach((pt, idx) => {
      const isActive = draggingIdx === idx;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isActive ? 13 : 10, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#F4B400' : '#0F4C81';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.fillStyle = isActive ? '#0f172a' : '#ffffff';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(CORNER_LABELS[idx], pt.x, pt.y);
      ctx.restore();
    });

    // 3.2x Zoomed Magnifier Loupe while dragging any corner
    if (draggingIdx !== null && pts[draggingIdx]) {
      const activePt = pts[draggingIdx];
      const normPt = activePage.corners[draggingIdx];
      const loupeR = 54;
      const loupeX = activePt.x < cw / 2 ? cw - loupeR - 14 : loupeR + 14;
      const loupeY = activePt.y < ch / 2 ? ch - loupeR - 14 : loupeR + 14;

      ctx.save();
      ctx.beginPath();
      ctx.arc(loupeX, loupeY, loupeR, 0, Math.PI * 2);
      ctx.clip();

      const zoom = 3.2;
      const srcW = (loupeR * 2) / zoom / (cw / img.width);
      const srcH = (loupeR * 2) / zoom / (ch / img.height);
      const sx = normPt.x * img.width - srcW / 2;
      const sy = normPt.y * img.height - srcH / 2;

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(loupeX - loupeR, loupeY - loupeR, loupeR * 2, loupeR * 2);
      ctx.drawImage(
        img,
        sx,
        sy,
        srcW,
        srcH,
        loupeX - loupeR,
        loupeY - loupeR,
        loupeR * 2,
        loupeR * 2
      );

      // Precision crosshair
      ctx.strokeStyle = '#F4B400';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(loupeX - 18, loupeY);
      ctx.lineTo(loupeX + 18, loupeY);
      ctx.moveTo(loupeX, loupeY - 18);
      ctx.lineTo(loupeX, loupeY + 18);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(loupeX, loupeY, loupeR, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#F4B400';
      ctx.stroke();
      ctx.restore();
    }
  }, [activePage, draggingIdx]);

  useEffect(() => {
    if (workspaceView === 'crop' && activePage) {
      const existing = loadedImagesRef.current.get(activePage.id);
      if (existing) {
        drawCropOverlay();
      } else {
        loadImageElement(activePage.originalUrl)
          .then((img) => {
            loadedImagesRef.current.set(activePage.id, img);
            drawCropOverlay();
          })
          .catch(() => {});
      }
    }
  }, [workspaceView, activePage, drawCropOverlay]);

  const getCanvasNormPoint = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): CornerPoint | null => {
    const canvas = cropCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0.005, Math.min(0.995, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.005, Math.min(0.995, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePage) return;
    const pt = getCanvasNormPoint(e);
    if (!pt) return;

    let closest = -1;
    let minDist = 0.085;
    activePage.corners.forEach((c, idx) => {
      const dist = Math.hypot(c.x - pt.x, c.y - pt.y);
      if (dist < minDist) {
        minDist = dist;
        closest = idx;
      }
    });

    if (closest >= 0) {
      e.currentTarget.setPointerCapture(e.pointerId);
      draggingRef.current = closest;
      setDraggingIdx(closest);
    }
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current === null || !activePage) return;
    const pt = getCanvasNormPoint(e);
    if (!pt) return;

    const idx = draggingRef.current;
    const nextCorners = [...activePage.corners] as [
      CornerPoint,
      CornerPoint,
      CornerPoint,
      CornerPoint,
    ];
    nextCorners[idx] = pt;

    setPages((prev) =>
      prev.map((p) => (p.id === activePage.id ? { ...p, corners: nextCorners } : p))
    );
  };

  const handleCropPointerUp = async () => {
    if (draggingRef.current === null || !activePage) return;
    draggingRef.current = null;
    setDraggingIdx(null);
    await rewarpActivePage(activePage.corners, activePage.rotation);
  };

  // Crop Toolbar Helpers
  const handleAutoDetectAgain = async () => {
    if (!activePage) return;
    let img = loadedImagesRef.current.get(activePage.id);
    if (!img) {
      img = await loadImageElement(activePage.originalUrl);
      loadedImagesRef.current.set(activePage.id, img);
    }
    const detected = detectA4DocumentCornersLocal(img);
    await rewarpActivePage(detected.corners, 0, detected.orientation);
    setStatusMessage('Re-detected A4 document borders automatically.');
  };

  const handleRotate90 = async () => {
    if (!activePage) return;
    const nextRot = ((activePage.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    const nextOrientation: A4Orientation =
      activePage.orientation === 'portrait' ? 'landscape' : 'portrait';
    await rewarpActivePage(activePage.corners, nextRot, nextOrientation);
  };

  const handleTightTrim = async () => {
    if (!activePage) return;
    const tightened = insetQuadCorners(activePage.corners, 0.015);
    await rewarpActivePage(tightened, activePage.rotation);
  };

  const handleExpandMargin = async () => {
    if (!activePage) return;
    const expanded = padQuadCornersOutward(activePage.corners, 0.015);
    await rewarpActivePage(expanded, activePage.rotation);
  };

  const handleResetBox = async () => {
    if (!activePage) return;
    const box = createCenteredA4Box(activePage.imageWidth, activePage.imageHeight);
    await rewarpActivePage(box.corners, 0, box.orientation);
  };

  const handleDeletePage = (pageId: string) => {
    loadedImagesRef.current.delete(pageId);
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== pageId);
      if (activePageId === pageId) {
        setActivePageId(next[0]?.id || null);
      }
      return next;
    });
  };

  // Live Camera Capture Controls
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
    setCameraError(null);
  }, []);

  const openCamera = async () => {
    setCameraError(null);
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setCameraError(
        'Camera access was blocked or unavailable. Please allow camera permission or upload a photo.'
      );
    }
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleCaptureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(video, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.94);
    stopCamera();
    await handleAddImages([
      {
        url: dataUrl,
        name: `Camera A4 Page ${pages.length + 1}`,
      },
    ]);
  };

  // Direct Print Current A4 Page (Synchronous call preserving browser user gesture!)
  const handleDirectPrintA4 = () => {
    if (!activePage?.a4SheetUrl) return;
    onTriggerPrint({
      type: 'sheet-image',
      title: `${activePage.name} - A4 Scan`,
      dataUrl: activePage.a4SheetUrl,
      pageSize: 'A4',
    });
  };

  // Download Single or Multi-Page A4 PDF
  const handleDownloadPdf = (allPages: boolean) => {
    const urls = allPages
      ? pages.map((p) => p.a4SheetUrl).filter((u): u is string => Boolean(u))
      : activePage?.a4SheetUrl
        ? [activePage.a4SheetUrl]
        : [];
    if (urls.length === 0) return;

    const filename =
      allPages && urls.length > 1
        ? `A4_Scanned_Document_${urls.length}_Pages.pdf`
        : `${(activePage?.name || 'A4_Scan').replace(/\s+/g, '_')}_A4.pdf`;
    exportMultiPageA4Pdf(urls, filename);
  };

  const handleDownloadPng = () => {
    if (!activePage?.a4SheetUrl) return;
    downloadDataUrl(
      activePage.a4SheetUrl,
      `${activePage.name.replace(/\s+/g, '_')}_A4_300DPI.png`
    );
  };

  return (
    <div className="space-y-4">
      {/* Hidden Multi-File Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFileSelect(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F4C81] text-[#F4B400]">
            <ScanLine className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
              A4 Page Scanner, Crop &amp; Direct Print
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Auto 4-corner crop · Magic Pro shadow &amp; stain removal · 300 DPI A4 Print &amp; Multi-Page PDF
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 text-[#0F4C81] dark:text-[#F4B400]" />
            {pages.length > 0 ? 'Add A4 Page' : 'Upload A4 Photo'}
          </button>

          <button
            type="button"
            onClick={openCamera}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
          >
            <Camera className="h-3.5 w-3.5 text-[#0F4C81] dark:text-[#F4B400]" />
            Camera Scan
          </button>

          <button
            type="button"
            onClick={handleLoadDemoA4}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Demo A4 Page
          </button>

          <button
            type="button"
            disabled={!activePage?.a4SheetUrl}
            onClick={() => handleDownloadPdf(pages.length > 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
          >
            <FileDown className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            {pages.length > 1 ? `A4 PDF (${pages.length} Pages)` : 'Download A4 PDF'}
          </button>

          <button
            type="button"
            disabled={!activePage?.a4SheetUrl}
            onClick={handleDirectPrintA4}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3e6a] disabled:opacity-45 shadow-xs cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-[#F4B400]" />
            Direct Print A4
          </button>
        </div>
      </div>

      {/* Multi-Page Queue Strip */}
      {pages.length > 0 && (
        <div className="flex items-center gap-2.5 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1.5 px-2 text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
            <Layers className="h-3.5 w-3.5" />
            <span>Pages ({pages.length})</span>
          </div>

          {pages.map((page, index) => {
            const isSelected = activePage?.id === page.id;
            return (
              <div
                key={page.id}
                onClick={() => setActivePageId(page.id)}
                className={`group relative flex items-center gap-2 rounded-lg border p-1.5 pr-2.5 transition-all cursor-pointer shrink-0 ${
                  isSelected
                    ? 'border-[#0F4C81] bg-blue-50/60 dark:border-[#F4B400] dark:bg-slate-800'
                    : 'border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/50'
                }`}
              >
                <div className="h-11 w-8 overflow-hidden rounded border border-slate-200 bg-white dark:border-slate-700 shrink-0">
                  {page.a4SheetUrl ? (
                    <img
                      src={page.a4SheetUrl}
                      alt={page.name}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-400">
                      A4
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Page {index + 1}
                  </div>
                  <div className="max-w-[95px] truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {page.name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeletePage(page.id);
                  }}
                  title="Remove page"
                  className="ml-1 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-14 items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 text-xs font-medium text-slate-600 hover:border-[#0F4C81] hover:text-[#0F4C81] dark:border-slate-700 dark:text-slate-300 shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Page
          </button>
        </div>
      )}

      {/* Status Notice */}
      {statusMessage && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            {isProcessing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-emerald-600 hover:text-emerald-800 dark:text-emerald-400 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Workspace: Empty Dropzone OR Active Scanner Studio */}
      {!activePage ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            void handleFileSelect(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
            isDraggingFile
              ? 'border-[#0F4C81] bg-blue-50/70 dark:border-[#F4B400] dark:bg-slate-800/80'
              : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
          }`}
        >
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0F4C81]/10 text-[#0F4C81] dark:bg-[#F4B400]/15 dark:text-[#F4B400]">
            <FileText className="h-8 w-8" />
          </div>
          <h3 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
            Scan, Crop &amp; Direct Print Any A4 Document
          </h3>
          <p className="mt-1.5 max-w-md text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Upload photos of applications, certificates, land deeds, bills, or forms. Corners are
            auto-detected, flattened to exact A4 size, and cleaned with Magic Pro for instant
            photocopy-grade printing.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3e6a] shadow-sm cursor-pointer"
            >
              <Upload className="h-4 w-4 text-[#F4B400]" />
              Upload A4 Document Photo
            </button>
            <button
              type="button"
              onClick={openCamera}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <Camera className="h-4 w-4 text-[#0F4C81] dark:text-[#F4B400]" />
              Scan with Camera
            </button>
            <button
              type="button"
              onClick={handleLoadDemoA4}
              className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              Try Demo A4 Form
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* LEFT COLUMN (7 cols): Live A4 Print Sheet OR Interactive 4-Corner Crop */}
          <div className="lg:col-span-7 flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
            {/* View Mode Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setWorkspaceView('preview')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    workspaceView === 'preview'
                      ? 'bg-[#0F4C81] text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Live A4 Sheet Preview
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceView('crop')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    workspaceView === 'crop'
                      ? 'bg-[#0F4C81] text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Crop className="h-3.5 w-3.5" />
                  4-Corner Crop &amp; Adjust
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRotate90}
                  title="Rotate 90 degrees"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Rotate 90°
                </button>
                {workspaceView === 'preview' && (
                  <button
                    type="button"
                    onClick={() => setWorkspaceView('crop')}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
                  >
                    <Crop className="h-3.5 w-3.5" />
                    Adjust Corners
                  </button>
                )}
              </div>
            </div>

            {/* Canvas / Preview Stage */}
            {workspaceView === 'preview' ? (
              <div className="flex flex-1 flex-col items-center justify-center bg-slate-100/90 p-5 dark:bg-slate-950/70">
                <div className="relative w-full max-w-[460px] aspect-[210/297] rounded-md bg-white shadow-xl ring-1 ring-slate-300/80 overflow-hidden">
                  {activePage.a4SheetUrl ? (
                    <img
                      src={activePage.a4SheetUrl}
                      alt={activePage.name}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                      Rendering 300 DPI A4 Sheet...
                    </div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>A4 Physical Size: 210 × 297 mm (300 DPI)</span>
                  <span>·</span>
                  <span>Margin: {activePage.marginMm} mm</span>
                  <span>·</span>
                  <span className="capitalize">{activePage.orientation} Fit</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col bg-slate-900 p-4">
                {/* Crop Fine-Tune Toolbar */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleAutoDetectAgain}
                      className="inline-flex items-center gap-1 rounded-md bg-[#F4B400] px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Auto Detect Borders
                    </button>
                    <button
                      type="button"
                      onClick={handleTightTrim}
                      className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      Tight Trim
                    </button>
                    <button
                      type="button"
                      onClick={handleExpandMargin}
                      className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      + Expand
                    </button>
                    <button
                      type="button"
                      onClick={handleResetBox}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Reset A4 Box
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setWorkspaceView('preview')}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Done → A4 Preview
                  </button>
                </div>

                {/* Interactive Draggable 4-Corner Canvas */}
                <div className="flex flex-1 items-center justify-center overflow-hidden rounded-lg bg-slate-950/70 p-2">
                  <canvas
                    ref={cropCanvasRef}
                    onPointerDown={handleCropPointerDown}
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={handleCropPointerUp}
                    onPointerCancel={handleCropPointerUp}
                    className="max-h-[560px] max-w-full touch-none cursor-crosshair rounded"
                  />
                </div>
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  Drag any corner handle (TL, TR, BR, BL) — a 3.2× magnifier loupe appears for exact border alignment.
                </p>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN (5 cols): CamScanner Filters + A4 Print & Export Controls */}
          <div className="lg:col-span-5 space-y-4">
            {/* CamScanner Filter & Shadow Cleanup Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  CamScanner Enhancement
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    void updateActivePageSettings({
                      filterMode: 'magic_pro',
                      cleanupStrength: 85,
                      brightness: 0,
                      contrast: 6,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[#0F4C81]/10 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/20 dark:bg-[#F4B400]/15 dark:text-[#F4B400] cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  Deep Shadow &amp; Stain Clean
                </button>
              </div>

              {/* Filter Mode Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {FILTER_OPTIONS.map((opt) => {
                  const selected = activePage.filterMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        void updateActivePageSettings({ filterMode: opt.id })
                      }
                      className={`rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white dark:border-[#F4B400]'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div
                        className={`mt-0.5 text-[10px] leading-tight ${
                          selected
                            ? 'text-blue-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Sliders */}
              <div className="space-y-3 pt-1">
                {activePage.filterMode === 'magic_pro' && (
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Shadow &amp; Stain Removal
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#0F4C81] dark:text-[#F4B400]">
                        {activePage.cleanupStrength}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={activePage.cleanupStrength}
                      onChange={(e) =>
                        void updateActivePageSettings({
                          cleanupStrength: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full accent-[#0F4C81]"
                    />
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Brightness
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {activePage.brightness > 0
                        ? `+${activePage.brightness}`
                        : activePage.brightness}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    value={activePage.brightness}
                    onChange={(e) =>
                      void updateActivePageSettings({
                        brightness: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full accent-[#0F4C81]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Contrast &amp; Ink Clarity
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {activePage.contrast > 0
                        ? `+${activePage.contrast}`
                        : activePage.contrast}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    value={activePage.contrast}
                    onChange={(e) =>
                      void updateActivePageSettings({
                        contrast: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full accent-[#0F4C81]"
                  />
                </div>
              </div>
            </div>

            {/* A4 Page Setup, Direct Print & PDF Export Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                A4 Page Layout &amp; Direct Print
              </h3>

              {/* Margin Picker */}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  A4 Print Margin
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { mm: 0 as A4MarginMm, label: 'Full Bleed (0mm)' },
                    { mm: 5 as A4MarginMm, label: 'Standard (5mm)' },
                    { mm: 10 as A4MarginMm, label: 'Office (10mm)' },
                  ]).map((item) => (
                    <button
                      key={item.mm}
                      type="button"
                      onClick={() =>
                        void updateActivePageSettings({ marginMm: item.mm })
                      }
                      className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        activePage.marginMm === item.mm
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Orientation Picker */}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  A4 Orientation
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: 'portrait' as A4Orientation, label: 'Portrait A4 (Vertical)' },
                    { id: 'landscape' as A4Orientation, label: 'Landscape Auto-Fit' },
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        void updateActivePageSettings({ orientation: opt.id })
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        activePage.orientation === opt.id
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Primary Direct Print & Export Actions */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={!activePage.a4SheetUrl}
                  onClick={handleDirectPrintA4}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-3 text-sm font-bold text-white hover:bg-[#0c3e6a] disabled:opacity-45 shadow-sm cursor-pointer"
                >
                  <Printer className="h-4 w-4 text-[#F4B400]" />
                  Direct Print A4 Now
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!activePage.a4SheetUrl}
                    onClick={() => handleDownloadPdf(false)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Current Page PDF
                  </button>

                  <button
                    type="button"
                    disabled={!activePage.a4SheetUrl}
                    onClick={handleDownloadPng}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#0F4C81] dark:text-[#F4B400]" />
                    Save 300 DPI PNG
                  </button>
                </div>

                {pages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    Download All {pages.length} Pages as Single A4 PDF
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Camera className="h-4 w-4 text-[#F4B400]" />
                Camera A4 Document Capture
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative aspect-[4/3] bg-black flex items-center justify-center">
              {cameraError ? (
                <div className="p-6 text-center text-xs text-rose-300">{cameraError}</div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="h-full w-full object-contain"
                  />
                  {/* A4 framing guide */}
                  <div className="pointer-events-none absolute inset-6 border-2 border-dashed border-[#F4B400]/70 rounded-lg" />
                </>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3">
              <span className="text-[11px] text-slate-400">
                Place the full A4 paper inside the frame on a contrasting surface.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={Boolean(cameraError)}
                  onClick={handleCaptureCameraFrame}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4B400] px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-45 cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Capture &amp; Auto-Crop
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
