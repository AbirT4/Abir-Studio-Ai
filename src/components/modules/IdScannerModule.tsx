import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crop,
  Download,
  Expand,
  FileDown,
  ImagePlus,
  Images,
  LayoutGrid,
  Printer,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  CornerPoint,
  IdSideState,
  NidOcrData,
  PrintJobPayload,
  ScannerFilterMode,
} from '../../types/studio';
import {
  applyScannerFilter,
  createCenteredCr80Box,
  detectIdCardCornersLocal,
  detectUprightCardRotation,
  exportImageToPdf,
  insetQuadCorners,
  loadImageElement,
  padQuadCornersOutward,
  refineAndInsetCardCorners,
  rotateCanvasDegrees,
  warpPerspective,
} from '../../utils/imageProcessing';
import { generateDemoNIDImages } from '../../utils/demoGenerators';

interface IdScannerModuleProps {
  onTriggerPrint: (payload: PrintJobPayload) => void;
  onNidExtractedToCv?: (ocr: NidOcrData) => void;
  onSaveCustomerProfile?: (ocr: NidOcrData) => void;
}

const DEFAULT_CORNERS: [CornerPoint, CornerPoint, CornerPoint, CornerPoint] = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

const INITIAL_SIDE = (): IdSideState => ({
  originalUrl: null,
  imageWidth: 0,
  imageHeight: 0,
  corners: DEFAULT_CORNERS.map((p) => ({ ...p })) as [
    CornerPoint,
    CornerPoint,
    CornerPoint,
    CornerPoint,
  ],
  rotation: 0,
  flattenedCanvas: null,
  filteredUrl: null,
  filterMode: 'magic_pro',
  brightness: 0,
  contrast: 6,
});

const CORNER_LABELS = ['TL', 'TR', 'BR', 'BL'];
const CORNER_FULL_NAMES = ['Top-Left', 'Top-Right', 'Bottom-Right', 'Bottom-Left'];

const FILTER_OPTIONS: Array<{
  id: ScannerFilterMode;
  label: string;
  sub: string;
}> = [
  { id: 'magic_pro', label: 'Magic Pro', sub: 'CamScanner shadow-free HD' },
  { id: 'magic', label: 'Magic Color', sub: 'Bright paper & vivid ink' },
  { id: 'bw', label: 'B&W Pro', sub: 'Laser photocopy crisp' },
  { id: 'grayscale', label: 'Grayscale', sub: 'Clean monochrome' },
  { id: 'original', label: 'Original', sub: 'Raw perspective crop' },
];

export const IdScannerModule: React.FC<IdScannerModuleProps> = ({
  onTriggerPrint,
  onNidExtractedToCv,
  onSaveCustomerProfile,
}) => {
  const [activeSide, setActiveSide] = useState<'front' | 'back'>('front');
  const [viewMode, setViewMode] = useState<'a4' | 'crop'>('a4');
  const [filterTarget, setFilterTarget] = useState<'both' | 'front' | 'back'>('both');

  const [front, setFront] = useState<IdSideState>(INITIAL_SIDE);
  const [back, setBack] = useState<IdSideState>(INITIAL_SIDE);

  // A4 Layout Settings (Defaults: both cards centered in the middle of A4)
  const [a4Layout, setA4Layout] = useState<'vertical' | 'horizontal'>('vertical');
  const [a4VerticalAlign, setA4VerticalAlign] = useState<'center' | 'top'>('center');
  const [nidScalePct, setNidScalePct] = useState(100); // 95% to 115%
  const [copiesCount, setCopiesCount] = useState<1 | 2 | 4>(1);
  const [addCutBorder, setAddCutBorder] = useState(true);
  const [cleanupStrength, setCleanupStrength] = useState(65); // Magic Pro balanced shadow & stain removal with crisp text (0..100)
  const [a4PreviewUrl, setA4PreviewUrl] = useState<string | null>(null);
  const [a4PrintUrl, setA4PrintUrl] = useState<string | null>(null);

  // Auto-scan feedback
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<'front' | 'back' | null>(null);

  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeImageObjRef = useRef<HTMLImageElement | null>(null);
  const activeImageSrcRef = useRef<string | null>(null);
  const dragCornerIdxRef = useRef<number | null>(null);
  const liveWarpTimerRef = useRef<number | null>(null);
  const [hoverCornerIdx, setHoverCornerIdx] = useState<number | null>(null);
  const [isDraggingCorner, setIsDraggingCorner] = useState(false);

  const frontInputRef = useRef<HTMLInputElement | null>(null);
  const backInputRef = useRef<HTMLInputElement | null>(null);
  const bothInputRef = useRef<HTMLInputElement | null>(null);

  const currentSide = activeSide === 'front' ? front : back;
  const setCurrentSide = activeSide === 'front' ? setFront : setBack;

  // Helper: True 4-point homography perspective warp + upright rotation + Magic Pro filter.
  // Never squishes: vertical cards (rotation 90/270) warp into vertical CR80 (638x1011) first,
  // then rotate to exact upright horizontal landscape CR80 (1011x638 px at 300 DPI).
  const processCardCanvas = useCallback(
    (
      img: HTMLImageElement,
      corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
      rotation: 0 | 90 | 180 | 270,
      filterMode: ScannerFilterMode,
      brightness: number,
      contrast: number,
      cleanLevel = cleanupStrength
    ) => {
      const isQuarterTurn = rotation === 90 || rotation === 270;
      const warpW = isQuarterTurn ? 638 : 1011;
      const warpH = isQuarterTurn ? 1011 : 638;
      const warped = warpPerspective(img, corners, warpW, warpH);
      const finalCanvas = rotation !== 0 ? rotateCanvasDegrees(warped, rotation) : warped;
      const filteredUrl = applyScannerFilter(
        finalCanvas,
        filterMode,
        brightness,
        contrast,
        cleanLevel
      );
      return { flattenedCanvas: finalCanvas, filteredUrl };
    },
    [cleanupStrength]
  );

  // Automatic CamScanner ID Scanner ingest (100% Free Local Engine):
  // Immediately detects the 4 corners of the inner physical ID card tightly at the border,
  // auto-rotates vertical/upside-down scans (0/90/180/270), applies 4-point homography + Magic Pro v3,
  // and places both cards centered in the middle of the A4 sheet.
  const autoScanSideImage = useCallback(
    async (
      sideKey: 'front' | 'back',
      src: string,
      presetCorners?: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
      presetRotation?: 0 | 90 | 180 | 270
    ): Promise<boolean> => {
      const img = await loadImageElement(src);
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const setter = sideKey === 'front' ? setFront : setBack;
      const sideLabel = sideKey === 'front' ? 'Front' : 'Back';

      // Precision local CamScanner border detection & auto-orientation
      const localDetected = presetCorners
        ? {
            corners: refineAndInsetCardCorners(img, presetCorners, 0.011),
            rotationNeeded:
              presetRotation ?? detectUprightCardRotation(img, presetCorners, 0),
          }
        : detectIdCardCornersLocal(img);

      const corners = localDetected.corners;
      const rotationNeeded: 0 | 90 | 180 | 270 = localDetected.rotationNeeded;

      // Render auto-cropped & Magic Pro enhanced card onto Live A4 Sheet immediately
      setter((prev) => {
        const mode = prev.filterMode || 'magic_pro';
        const { flattenedCanvas, filteredUrl } = processCardCanvas(
          img,
          corners,
          rotationNeeded,
          mode,
          prev.brightness,
          prev.contrast
        );
        return {
          ...prev,
          originalUrl: src,
          imageWidth: natW,
          imageHeight: natH,
          corners,
          rotation: rotationNeeded,
          flattenedCanvas,
          filteredUrl,
        };
      });
      setViewMode('a4');
      setScanStatus(
        `${sideLabel} card auto-cropped tightly from border${
          rotationNeeded ? ` & auto-rotated ${rotationNeeded}°` : ''
        } with Magic Pro and centered on A4.`
      );
      return true;
    },
    [processCardCanvas]
  );

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleUploadFile = async (sideKey: 'front' | 'back', files: FileList | null) => {
    if (!files || !files[0]) return;
    // If user selected 2 files on a single slot, automatically assign Front + Back!
    if (files.length >= 2) {
      const [firstUrl, secondUrl] = await Promise.all([
        readFileAsDataUrl(files[0]),
        readFileAsDataUrl(files[1]),
      ]);
      const okFront = await autoScanSideImage('front', firstUrl);
      const okBack = await autoScanSideImage('back', secondUrl);
      if (okFront && okBack) {
        setScanStatus(
          'Both Front & Back auto-cropped tightly from border, Magic Pro enhanced & centered on A4.'
        );
        setViewMode('a4');
      }
      return;
    }

    const url = await readFileAsDataUrl(files[0]);
    setActiveSide(sideKey);
    await autoScanSideImage(sideKey, url);
  };

  const handleUploadBothFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (files.length === 1) {
      const targetSide = !front.originalUrl ? 'front' : 'back';
      const url = await readFileAsDataUrl(files[0]);
      setActiveSide(targetSide);
      await autoScanSideImage(targetSide, url);
      return;
    }
    const [firstUrl, secondUrl] = await Promise.all([
      readFileAsDataUrl(files[0]),
      readFileAsDataUrl(files[1]),
    ]);
    const okFront = await autoScanSideImage('front', firstUrl);
    const okBack = await autoScanSideImage('back', secondUrl);
    if (okFront && okBack) {
      setScanStatus(
        'Both Front & Back auto-cropped tightly from border, Magic Pro enhanced & centered on A4.'
      );
      setViewMode('a4');
    }
  };

  const handleLoadDemo = async () => {
    const demo = generateDemoNIDImages();
    const okFront = await autoScanSideImage('front', demo.frontUrl, demo.frontCorners, 0);
    const okBack = await autoScanSideImage('back', demo.backUrl, demo.backCorners, 0);
    if (okFront && okBack) {
      setScanStatus(
        'Demo Smart NID Front & Back auto-cropped from border, Magic Pro enhanced & centered in the middle of A4.'
      );
      setViewMode('a4');
    }
  };

  // Rotate card 90° clockwise cleanly while keeping the 4 visual handles anchored on the original image
  const handleRotateSide = async (sideKey: 'front' | 'back') => {
    const side = sideKey === 'front' ? front : back;
    if (!side.originalUrl) return;
    const img = await loadImageElement(side.originalUrl);
    const setter = sideKey === 'front' ? setFront : setBack;
    setter((prev) => {
      const nextRot = (((prev.rotation || 0) + 90) % 360) as 0 | 90 | 180 | 270;
      const { flattenedCanvas, filteredUrl } = processCardCanvas(
        img,
        prev.corners,
        nextRot,
        prev.filterMode,
        prev.brightness,
        prev.contrast
      );
      return {
        ...prev,
        rotation: nextRot,
        flattenedCanvas,
        filteredUrl,
      };
    });
  };

  const handleClearSide = (sideKey: 'front' | 'back') => {
    const setter = sideKey === 'front' ? setFront : setBack;
    setter(INITIAL_SIDE());
  };

  // Clean up any pending throttled warp timer on unmount
  useEffect(() => {
    return () => {
      if (liveWarpTimerRef.current !== null) {
        window.clearTimeout(liveWarpTimerRef.current);
      }
    };
  }, []);

  // Load HTMLImageElement whenever active side's originalUrl changes (for manual corner adjustment view)
  useEffect(() => {
    let alive = true;
    if (!currentSide.originalUrl) {
      activeImageObjRef.current = null;
      activeImageSrcRef.current = null;
      return;
    }
    if (activeImageSrcRef.current === currentSide.originalUrl && activeImageObjRef.current) {
      drawCropCanvas();
      return;
    }
    activeImageObjRef.current = null;
    activeImageSrcRef.current = null;
    loadImageElement(currentSide.originalUrl).then((img) => {
      if (alive) {
        activeImageObjRef.current = img;
        activeImageSrcRef.current = currentSide.originalUrl;
        drawCropCanvas();
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSide.originalUrl, activeSide]);

  // Draw Interactive 4-Corner Draggable Polygon Mesh + 3.2x Zoomed Magnifier Loupe
  const drawCropCanvas = useCallback(() => {
    const canvas = cropCanvasRef.current;
    const img = activeImageObjRef.current;
    if (!canvas || !img) return;

    const maxW = 760;
    const ratio = (img.naturalHeight || img.height) / Math.max(1, img.naturalWidth || img.width);
    const cw = maxW;
    const ch = Math.round(maxW * ratio);
    canvas.width = cw;
    canvas.height = ch;

    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, cw, ch);

    const pts = currentSide.corners.map((c) => ({ x: c.x * cw, y: c.y * ch }));

    // Darken exterior outside the selected 4-corner polygon
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();

    // Subtle internal 3x3 perspective alignment mesh inside polygon
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const t of [0.333, 0.667]) {
      const topX = pts[0].x + (pts[1].x - pts[0].x) * t;
      const topY = pts[0].y + (pts[1].y - pts[0].y) * t;
      const botX = pts[3].x + (pts[2].x - pts[3].x) * t;
      const botY = pts[3].y + (pts[2].y - pts[3].y) * t;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(botX, botY);
      ctx.stroke();

      const leftX = pts[0].x + (pts[3].x - pts[0].x) * t;
      const leftY = pts[0].y + (pts[3].y - pts[0].y) * t;
      const rightX = pts[1].x + (pts[2].x - pts[1].x) * t;
      const rightY = pts[1].y + (pts[2].y - pts[1].y) * t;
      ctx.beginPath();
      ctx.moveTo(leftX, leftY);
      ctx.lineTo(rightX, rightY);
      ctx.stroke();
    }
    ctx.restore();

    // Glowing 4-edge polygon perimeter
    ctx.save();
    ctx.strokeStyle = '#F4B400';
    ctx.lineWidth = 2.75;
    ctx.shadowColor = 'rgba(244, 180, 0, 0.65)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Highlight the two adjacent edges connected to an actively hovered/dragged corner
    const focusIdx = dragCornerIdxRef.current ?? hoverCornerIdx;
    if (focusIdx !== null) {
      const prevPt = pts[(focusIdx + 3) % 4];
      const currPt = pts[focusIdx];
      const nextPt = pts[(focusIdx + 1) % 4];
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(prevPt.x, prevPt.y);
      ctx.lineTo(currPt.x, currPt.y);
      ctx.lineTo(nextPt.x, nextPt.y);
      ctx.stroke();
      ctx.restore();
    }

    // Draw 4 tactile draggable corner handles (TL, TR, BR, BL)
    pts.forEach((pt, idx) => {
      const active = dragCornerIdxRef.current === idx || hoverCornerIdx === idx;
      ctx.save();
      // Outer halo ring for easy targeting even over bright white card corners
      ctx.strokeStyle = active ? 'rgba(244, 180, 0, 0.5)' : 'rgba(15, 76, 129, 0.35)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, active ? 16.5 : 13, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = active ? '#F4B400' : '#0F4C81';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, active ? 13 : 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? '#0f172a' : '#ffffff';
      ctx.font = 'bold 9.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(CORNER_LABELS[idx], pt.x, pt.y + 0.5);
      ctx.restore();
    });

    // Precision 3.2x Zoomed Magnifier Loupe with live corner-edge alignment lines when dragging
    if (isDraggingCorner && dragCornerIdxRef.current !== null) {
      const cIdx = dragCornerIdxRef.current;
      const corner = currentSide.corners[cIdx];
      const loupeSize = 132;
      const lx = corner.x < 0.5 ? cw - loupeSize - 16 : 16;
      const ly = corner.y < 0.42 ? Math.max(16, ch - loupeSize - 38) : 16;
      const lcx = lx + loupeSize / 2;
      const lcy = ly + loupeSize / 2;

      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const zoom = 3.2;
      const srcSpan = loupeSize / zoom;
      const cornerNatX = corner.x * natW;
      const cornerNatY = corner.y * natH;

      ctx.save();
      ctx.beginPath();
      ctx.arc(lcx, lcy, loupeSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(lx, ly, loupeSize, loupeSize);

      ctx.drawImage(
        img,
        cornerNatX - srcSpan / 2,
        cornerNatY - srcSpan / 2,
        srcSpan,
        srcSpan,
        lx,
        ly,
        loupeSize,
        loupeSize
      );

      // Draw zoomed adjacent polygon edge vectors right inside the magnifier for pixel-exact alignment
      const prevC = currentSide.corners[(cIdx + 3) % 4];
      const nextC = currentSide.corners[(cIdx + 1) % 4];
      ctx.strokeStyle = 'rgba(244, 180, 0, 0.92)';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(lcx + (prevC.x * natW - cornerNatX) * zoom, lcy + (prevC.y * natH - cornerNatY) * zoom);
      ctx.lineTo(lcx, lcy);
      ctx.lineTo(lcx + (nextC.x * natW - cornerNatX) * zoom, lcy + (nextC.y * natH - cornerNatY) * zoom);
      ctx.stroke();

      // Precision center crosshair
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(lcx - 16, lcy);
      ctx.lineTo(lcx - 4, lcy);
      ctx.moveTo(lcx + 4, lcy);
      ctx.lineTo(lcx + 16, lcy);
      ctx.moveTo(lcx, lcy - 16);
      ctx.lineTo(lcx, lcy - 4);
      ctx.moveTo(lcx, lcy + 4);
      ctx.lineTo(lcx, lcy + 16);
      ctx.stroke();

      ctx.fillStyle = '#F4B400';
      ctx.beginPath();
      ctx.arc(lcx, lcy, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Loupe border ring + label readout
      ctx.save();
      ctx.strokeStyle = '#F4B400';
      ctx.lineWidth = 3;
      ctx.shadowColor = 'rgba(15, 23, 42, 0.55)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(lcx, lcy, loupeSize / 2, 0, Math.PI * 2);
      ctx.stroke();

      const badgeW = 128;
      const badgeH = 20;
      const bx = lcx - badgeW / 2;
      const by = ly + loupeSize + 6;
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath();
      ctx.roundRect(bx, by, badgeW, badgeH, 6);
      ctx.fill();
      ctx.fillStyle = '#F4B400';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `${CORNER_FULL_NAMES[cIdx]} (${Math.round(corner.x * 100)}%, ${Math.round(corner.y * 100)}%)`,
        lcx,
        by + badgeH / 2
      );
      ctx.restore();
    }
  }, [currentSide.corners, hoverCornerIdx, isDraggingCorner]);

  useEffect(() => {
    if (viewMode === 'crop') {
      drawCropCanvas();
    }
  }, [drawCropCanvas, viewMode]);

  // Pointer events on 4-corner perspective canvas (updates cropped preview & Live A4 Sheet in real time!)
  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>): CornerPoint => {
    const canvas = cropCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0.001, Math.min(0.999, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0.001, Math.min(0.999, (e.clientY - rect.top) / rect.height)),
    };
  };

  const findNearestCorner = (pt: CornerPoint): number | null => {
    let bestIdx: number | null = null;
    let bestDist = 0.088;
    currentSide.corners.forEach((c, idx) => {
      const d = Math.hypot(c.x - pt.x, c.y - pt.y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    return bestIdx;
  };

  const scheduleLiveWarp = () => {
    if (liveWarpTimerRef.current !== null) return;
    liveWarpTimerRef.current = window.setTimeout(() => {
      liveWarpTimerRef.current = null;
      const img = activeImageObjRef.current;
      if (!img) return;
      setCurrentSide((prev) => {
        const { flattenedCanvas, filteredUrl } = processCardCanvas(
          img,
          prev.corners,
          prev.rotation || 0,
          prev.filterMode,
          prev.brightness,
          prev.contrast
        );
        return { ...prev, flattenedCanvas, filteredUrl };
      });
    }, 95);
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!cropCanvasRef.current) return;
    const pt = getNormalizedCoords(e);
    const idx = findNearestCorner(pt);
    if (idx !== null) {
      (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
      dragCornerIdxRef.current = idx;
      setIsDraggingCorner(true);
    }
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!cropCanvasRef.current) return;
    const pt = getNormalizedCoords(e);
    if (dragCornerIdxRef.current !== null) {
      const idx = dragCornerIdxRef.current;
      setCurrentSide((prev) => {
        const nextCorners = prev.corners.map((c, i) =>
          i === idx ? pt : c
        ) as [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
        return { ...prev, corners: nextCorners };
      });
      scheduleLiveWarp();
    } else {
      setHoverCornerIdx(findNearestCorner(pt));
    }
  };

  // Immediate final perspective warp & Live A4 Sheet sync on pointer release
  const handleCropPointerUp = () => {
    const wasDragging = dragCornerIdxRef.current !== null;
    dragCornerIdxRef.current = null;
    setIsDraggingCorner(false);
    if (liveWarpTimerRef.current !== null) {
      window.clearTimeout(liveWarpTimerRef.current);
      liveWarpTimerRef.current = null;
    }
    if (wasDragging && activeImageObjRef.current) {
      const img = activeImageObjRef.current;
      setCurrentSide((prev) => {
        const { flattenedCanvas, filteredUrl } = processCardCanvas(
          img,
          prev.corners,
          prev.rotation || 0,
          prev.filterMode,
          prev.brightness,
          prev.contrast
        );
        return { ...prev, flattenedCanvas, filteredUrl };
      });
    }
  };

  // Pull all 4 corners inward (1.6%) for a tighter border trim on current or specified side
  const handleTightenSideBorder = async (sideKey: 'front' | 'back') => {
    const side = sideKey === 'front' ? front : back;
    if (!side.originalUrl) return;
    const img =
      activeSide === sideKey && activeImageObjRef.current
        ? activeImageObjRef.current
        : await loadImageElement(side.originalUrl);
    const setter = sideKey === 'front' ? setFront : setBack;
    setter((prev) => {
      const tighter = insetQuadCorners(prev.corners, 0.016);
      const { flattenedCanvas, filteredUrl } = processCardCanvas(
        img,
        tighter,
        prev.rotation || 0,
        prev.filterMode,
        prev.brightness,
        prev.contrast
      );
      return { ...prev, corners: tighter, flattenedCanvas, filteredUrl };
    });
    setScanStatus(
      `Trimmed ${sideKey === 'front' ? 'Front' : 'Back'} card border tighter — Live A4 Sheet updated.`
    );
  };

  const handleTightenBorder = () => {
    handleTightenSideBorder(activeSide);
  };

  // Expand all 4 corners outward slightly (1.5%) so rounded corners & bottom borders never clip
  const handlePadMargin = () => {
    const img = activeImageObjRef.current;
    if (!img) return;
    setCurrentSide((prev) => {
      const padded = padQuadCornersOutward(prev.corners, 0.015);
      const { flattenedCanvas, filteredUrl } = processCardCanvas(
        img,
        padded,
        prev.rotation || 0,
        prev.filterMode,
        prev.brightness,
        prev.contrast
      );
      return { ...prev, corners: padded, flattenedCanvas, filteredUrl };
    });
  };

  // Apply filter patch to Both Sides (default smooth mode) or Single Side
  const updateFilters = (
    patch: Partial<Pick<IdSideState, 'filterMode' | 'brightness' | 'contrast'>>,
    target: 'both' | 'front' | 'back' = filterTarget,
    overrideClean?: number
  ) => {
    const cleanVal = overrideClean ?? cleanupStrength;
    const applyToSetter = (
      setter: React.Dispatch<React.SetStateAction<IdSideState>>
    ) => {
      setter((prev) => {
        const next = { ...prev, ...patch };
        if (next.flattenedCanvas) {
          next.filteredUrl = applyScannerFilter(
            next.flattenedCanvas,
            next.filterMode,
            next.brightness,
            next.contrast,
            cleanVal
          );
        }
        return next;
      });
    };

    if (target === 'both' || target === 'front') applyToSetter(setFront);
    if (target === 'both' || target === 'back') applyToSetter(setBack);
  };

  const handleCleanupChange = (val: number) => {
    setCleanupStrength(val);
    updateFilters({}, filterTarget, val);
  };

  // Instant Local Auto-Corner Detection & Auto-Orientation + Tight Border Snap
  const handleAutoDetectEdges = async () => {
    if (!currentSide.originalUrl) return;
    const img =
      activeImageObjRef.current || (await loadImageElement(currentSide.originalUrl));
    activeImageObjRef.current = img;
    activeImageSrcRef.current = currentSide.originalUrl;

    const localDetected = detectIdCardCornersLocal(img);
    const finalCorners = localDetected.corners;
    const finalRotation = localDetected.rotationNeeded;

    setCurrentSide((prev) => {
      const { flattenedCanvas, filteredUrl } = processCardCanvas(
        img,
        finalCorners,
        finalRotation,
        prev.filterMode,
        prev.brightness,
        prev.contrast
      );
      return {
        ...prev,
        corners: finalCorners,
        rotation: finalRotation,
        flattenedCanvas,
        filteredUrl,
      };
    });

    setScanStatus(
      `Locked ${activeSide} card corners tightly at border${
        finalRotation ? ` & auto-rotated ${finalRotation}°` : ''
      } — Live A4 Sheet updated.`
    );
  };

  // 1-Click Local Deep Shadow, Darkness & Stain Clean (Balanced Magic Pro)
  const handleDeepCleanMagicPro = () => {
    setCleanupStrength(85);
    updateFilters(
      { filterMode: 'magic_pro', brightness: 0, contrast: 6 },
      filterTarget,
      85
    );
    setScanStatus(
      `Applied Deep Shadow & Stain Removal (Magic Pro 85%) to ${
        filterTarget === 'both' ? 'Both Sides' : filterTarget === 'front' ? 'Front Side' : 'Back Side'
      }.`
    );
  };

  // Build 300 DPI A4 Sheet (2480 x 3508 px) with exact physical CR80 scale (85.6mm x 54mm = 1011 x 638 px)
  // Default: Both auto-cropped & Magic Pro enhanced ID images sit centered right in the middle of the A4 page!
  const buildIdA4SheetCanvas = useCallback(
    async (hidePlaceholders = false): Promise<HTMLCanvasElement> => {
      const A4_W = 2480;
      const A4_H = 3508;
      const sheet = document.createElement('canvas');
      sheet.width = A4_W;
      sheet.height = A4_H;
      const ctx = sheet.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, A4_W, A4_H);

      const scale = nidScalePct / 100;
      const cardW = Math.round(1011 * scale);
      const cardH = Math.round(638 * scale);
      const gap = 90; // clean ~7.5mm gap between Front and Back
      const setGap = 120;

      const frontImg = front.filteredUrl ? await loadImageElement(front.filteredUrl) : null;
      const backImg = back.filteredUrl ? await loadImageElement(back.filteredUrl) : null;

      const drawCardSlot = (
        img: HTMLImageElement | null,
        x: number,
        y: number,
        label: string
      ) => {
        if (img) {
          ctx.drawImage(img, x, y, cardW, cardH);
          if (addCutBorder) {
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 2;
            ctx.strokeRect(x, y, cardW, cardH);
          }
        } else if (!hidePlaceholders) {
          ctx.save();
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(x, y, cardW, cardH);
          ctx.setLineDash([12, 10]);
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 3;
          ctx.strokeRect(x, y, cardW, cardH);
          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 28px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, x + cardW / 2, y + cardH / 2);
          ctx.restore();
        }
      };

      if (a4Layout === 'vertical') {
        const useTwoCols = copiesCount >= 2;
        const totalRows = useTwoCols ? Math.ceil(copiesCount / 2) : copiesCount;
        const blockH =
          totalRows * (cardH * 2 + gap) + Math.max(0, totalRows - 1) * setGap;
        const startY =
          a4VerticalAlign === 'center'
            ? Math.max(120, Math.round((A4_H - blockH) / 2))
            : 180;

        for (let s = 0; s < copiesCount; s++) {
          const col = useTwoCols ? s % 2 : 0;
          const row = useTwoCols ? Math.floor(s / 2) : s;
          const totalColsW = useTwoCols ? cardW * 2 + gap : cardW;
          const baseX = Math.round((A4_W - totalColsW) / 2) + col * (cardW + gap);
          const baseY = startY + row * (cardH * 2 + gap + setGap);

          if (baseY + cardH * 2 + gap <= A4_H - 80) {
            drawCardSlot(frontImg, baseX, baseY, 'Upload Front Side');
            drawCardSlot(backImg, baseX, baseY + cardH + gap, 'Upload Back Side');
          }
        }
      } else {
        // Side-by-Side (Front Left, Back Right) centered on A4
        const pairW = cardW * 2 + gap;
        const startX = Math.round((A4_W - pairW) / 2);
        const blockH = copiesCount * cardH + Math.max(0, copiesCount - 1) * setGap;
        const startY =
          a4VerticalAlign === 'center'
            ? Math.max(120, Math.round((A4_H - blockH) / 2))
            : 180;

        for (let s = 0; s < copiesCount; s++) {
          const y = startY + s * (cardH + setGap);
          if (y + cardH <= A4_H - 80) {
            drawCardSlot(frontImg, startX, y, 'Upload Front Side');
            drawCardSlot(backImg, startX + cardW + gap, y, 'Upload Back Side');
          }
        }
      }

      return sheet;
    },
    [
      front.filteredUrl,
      back.filteredUrl,
      nidScalePct,
      a4Layout,
      a4VerticalAlign,
      copiesCount,
      addCutBorder,
    ]
  );

  useEffect(() => {
    let active = true;
    if (!front.filteredUrl && !back.filteredUrl) {
      setA4PreviewUrl(null);
      setA4PrintUrl(null);
      return;
    }
    Promise.all([buildIdA4SheetCanvas(false), buildIdA4SheetCanvas(true)]).then(
      ([previewCanvas, printCanvas]) => {
        if (!active) return;
        setA4PreviewUrl(previewCanvas.toDataURL('image/png'));
        setA4PrintUrl(printCanvas.toDataURL('image/png'));
      }
    );
    return () => {
      active = false;
    };
  }, [front.filteredUrl, back.filteredUrl, buildIdA4SheetCanvas]);

  const handlePrintA4 = () => {
    if (a4PrintUrl) {
      onTriggerPrint({
        type: 'sheet-image',
        title: 'ID Card A4 Sheet (Magic Pro)',
        dataUrl: a4PrintUrl,
        pageSize: 'A4',
      });
      return;
    }
    buildIdA4SheetCanvas(true).then((sheet) => {
      const url = sheet.toDataURL('image/png');
      setA4PrintUrl(url);
      onTriggerPrint({
        type: 'sheet-image',
        title: 'ID Card A4 Sheet (Magic Pro)',
        dataUrl: url,
        pageSize: 'A4',
      });
    });
  };

  const handleDownloadA4Pdf = async () => {
    const sheet = await buildIdA4SheetCanvas(true);
    exportImageToPdf(
      sheet.toDataURL('image/png'),
      'A4',
      'abirstudio-id-card-a4-magic-pro.pdf'
    );
  };

  const handleDownloadA4Png = async () => {
    const sheet = await buildIdA4SheetCanvas(true);
    const a = document.createElement('a');
    a.download = 'abirstudio-id-card-a4-300dpi.png';
    a.href = sheet.toDataURL('image/png');
    a.click();
  };

  const activeFilterRef =
    filterTarget === 'back' ? back : filterTarget === 'front' ? front : front.originalUrl ? front : back;

  const hasAnyCard = Boolean(front.filteredUrl || back.filteredUrl);

  return (
    <div className="space-y-4">
      {/* Hidden File Inputs */}
      <input
        ref={frontInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleUploadFile('front', e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={backInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleUploadFile('back', e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={bothInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleUploadBothFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Action Header Bar with Prominent Direct Print A4 & Download A4 PDF */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Smart ID Card Scanner Pro
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            CamScanner Auto-Crop &amp; Magic Pro Enhance · Dual-Side Centered A4 Copier (85.6 × 54 mm)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => bothInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Images className="h-3.5 w-3.5 text-[#0F4C81] dark:text-[#F4B400]" />
            Upload Front &amp; Back
          </button>

          <button
            type="button"
            onClick={handleLoadDemo}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F4B400]/50 bg-[#F4B400]/15 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-[#F4B400]/25 dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Demo NID Pair
          </button>

          {hasAnyCard && (
            <button
              type="button"
              onClick={handleDownloadA4Pdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81] bg-[#0F4C81]/10 px-3.5 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/20 dark:border-[#F4B400] dark:bg-[#F4B400]/15 dark:text-[#F4B400] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" />
              Download A4 PDF
            </button>
          )}

          <button
            type="button"
            disabled={!hasAnyCard}
            onClick={handlePrintA4}
            title={hasAnyCard ? 'Direct Print A4 Sheet' : 'Upload Front or Back ID Card first'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-[#F4B400]" />
            Direct Print A4
          </button>
        </div>
      </div>

      {/* Quick 2-Side CamScanner Drop & Auto-Crop Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(['front', 'back'] as const).map((sideKey) => {
          const sideState = sideKey === 'front' ? front : back;
          const isDragTarget = dragOverSlot === sideKey;
          const label = sideKey === 'front' ? 'Front Side (NID / Card)' : 'Back Side (Address / Barcode)';

          return (
            <div
              key={sideKey}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverSlot(sideKey);
              }}
              onDragLeave={() => setDragOverSlot(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverSlot(null);
                handleUploadFile(sideKey, e.dataTransfer.files);
              }}
              className={`rounded-xl border p-3 transition-colors ${
                isDragTarget
                  ? 'border-[#0F4C81] bg-[#0F4C81]/5 dark:border-[#F4B400] dark:bg-[#F4B400]/10'
                  : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-3">
                {/* Auto-cropped Thumbnail / Drop Trigger */}
                <button
                  type="button"
                  onClick={() =>
                    sideKey === 'front'
                      ? frontInputRef.current?.click()
                      : backInputRef.current?.click()
                  }
                  className="relative flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:border-[#0F4C81] dark:border-slate-700 dark:bg-slate-800/70 cursor-pointer"
                >
                  {sideState.filteredUrl ? (
                    <img
                      src={sideState.filteredUrl}
                      alt={label}
                      className="h-full w-full object-contain bg-white"
                    />
                  ) : (
                    <div className="flex flex-col items-center text-slate-400">
                      <ImagePlus className="h-5 w-5 text-[#0F4C81] dark:text-[#F4B400]" />
                      <span className="mt-1 text-[10px] font-medium">Drop or Upload</span>
                    </div>
                  )}
                </button>

                {/* Info & Smooth Quick Actions */}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {label}
                      </span>
                      {sideState.filteredUrl && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      )}
                    </div>
                    {sideState.originalUrl && (
                      <button
                        type="button"
                        onClick={() => handleClearSide(sideKey)}
                        title="Remove image"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {sideState.filteredUrl
                      ? `Auto-cropped · ${
                          FILTER_OPTIONS.find((f) => f.id === sideState.filterMode)?.label || 'Magic Pro'
                        }`
                      : 'Auto-detects edges, straightens & applies Magic Pro instantly'}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        sideKey === 'front'
                          ? frontInputRef.current?.click()
                          : backInputRef.current?.click()
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                    >
                      <ImagePlus className="h-3 w-3" />
                      {sideState.originalUrl ? 'Replace' : 'Upload'}
                    </button>

                    {sideState.originalUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleTightenSideBorder(sideKey)}
                          title="Trim border 1.6% tighter inward to remove any outer edge line"
                          className="inline-flex items-center gap-1 rounded-md border border-[#0F4C81]/30 bg-[#0F4C81]/5 px-2 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/15 dark:border-[#F4B400]/40 dark:bg-[#F4B400]/10 dark:text-[#F4B400] cursor-pointer whitespace-nowrap"
                        >
                          <Crop className="h-3 w-3" />
                          Tight Border
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSide(sideKey);
                            setViewMode('crop');
                          }}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                            viewMode === 'crop' && activeSide === sideKey
                              ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <Crop className="h-3 w-3" />
                          Adjust Corners
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRotateSide(sideKey)}
                          title="Rotate 90° clockwise"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCw className="h-3 w-3" />
                          Rotate
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Non-intrusive Status Bar */}
      {scanStatus && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{scanStatus}</span>
          </div>
          <button
            type="button"
            onClick={() => setScanStatus(null)}
            className="cursor-pointer opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Workspace: Live A4 Centered Preview / Crop Canvas (7 cols) + Controls (5 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* Left: Live A4 Sheet Preview (Default) or Smooth 4-Corner Adjuster (7 cols) */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('a4')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  viewMode === 'a4'
                    ? 'bg-[#0F4C81] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Live A4 Sheet
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveSide('front');
                  setViewMode('crop');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  viewMode === 'crop' && activeSide === 'front'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Crop className="h-3.5 w-3.5" />
                Front Crop
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveSide('back');
                  setViewMode('crop');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  viewMode === 'crop' && activeSide === 'back'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Crop className="h-3.5 w-3.5" />
                Back Crop
              </button>
            </div>

            {viewMode === 'crop' && currentSide.originalUrl ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAutoDetectEdges}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#0F4C81]/30 bg-[#0F4C81]/10 px-2.5 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/20 dark:border-[#F4B400]/40 dark:bg-[#F4B400]/10 dark:text-[#F4B400] cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Auto Detect Corners
                </button>
                <button
                  type="button"
                  onClick={() => handleRotateSide(activeSide)}
                  title="Rotate cropped card 90° clockwise"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Rotate 90°
                </button>
                <button
                  type="button"
                  onClick={handlePadMargin}
                  title="Expand all 4 corners outward 1.5% so rounded corners and bottom borders never clip"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Expand className="h-3.5 w-3.5" />
                  + Margin
                </button>
                <button
                  type="button"
                  onClick={handleTightenBorder}
                  title="Pull all 4 corners inward 1.2% for a tighter border crop"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Crop className="h-3.5 w-3.5" />
                  Tight Trim
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('a4')}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
                >
                  Done → A4 Sheet
                </button>
              </div>
            ) : (
              hasAnyCard && (
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  A4 300 DPI · {a4VerticalAlign === 'center' ? 'Centered' : 'Top'} · {nidScalePct}%
                </span>
              )
            )}
          </div>

          {viewMode === 'a4' ? (
            !hasAnyCard ? (
              <div className="flex min-h-[460px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-8 text-center dark:border-slate-700 dark:bg-slate-800/40">
                <Images className="mb-3 h-11 w-11 text-[#0F4C81] dark:text-[#F4B400]" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Upload Front &amp; Back ID Card Photos
                </h3>
                <p className="mt-1.5 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Both photos are automatically edge-detected, straightened, enhanced with CamScanner Magic Pro, and centered in the middle of an A4 print sheet for instant Print or PDF download.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => bothInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer"
                  >
                    <Images className="h-4 w-4" />
                    Select Both Front &amp; Back Photos
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadDemo}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4 text-[#F4B400]" />
                    Try Demo Smart NID
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex min-h-[470px] items-center justify-center rounded-xl border border-slate-200 bg-slate-100 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                  {a4PreviewUrl && (
                    <img
                      src={a4PreviewUrl}
                      alt="A4 Centered ID Card Print Sheet"
                      className="max-h-[530px] w-auto rounded border border-slate-300 bg-white shadow-md dark:border-slate-600"
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Both cropped cards auto-placed in the {a4VerticalAlign === 'center' ? 'middle' : 'top'} of A4 at true CR80 physical size (300 DPI)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadA4Pdf}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81] bg-[#0F4C81]/10 px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/20 dark:border-[#F4B400] dark:bg-[#F4B400]/15 dark:text-[#F4B400] cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      Download A4 PDF
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintA4}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Direct Print A4
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : !currentSide.originalUrl ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-8 text-center dark:border-slate-700 dark:bg-slate-800/40">
              <Crop className="mb-3 h-10 w-10 text-[#0F4C81] dark:text-[#F4B400]" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Upload {activeSide === 'front' ? 'Front' : 'Back'} Side Photo
              </h3>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                Edges are detected automatically on upload. You can fine-tune any corner here anytime.
              </p>
              <button
                type="button"
                onClick={() =>
                  activeSide === 'front'
                    ? frontInputRef.current?.click()
                    : backInputRef.current?.click()
                }
                className="mt-4 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] cursor-pointer"
              >
                Upload {activeSide === 'front' ? 'Front' : 'Back'} Photo
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Drag any handle (TL, TR, BR, BL) with 3.2× zoom loupe — Live A4 Sheet updates automatically</span>
                <button
                  type="button"
                  onClick={() => {
                    const img = activeImageObjRef.current;
                    if (!img) return;
                    const resetBox = createCenteredCr80Box(
                      img.naturalWidth || img.width,
                      img.naturalHeight || img.height
                    );
                    setCurrentSide((prev) => {
                      const { flattenedCanvas, filteredUrl } = processCardCanvas(
                        img,
                        resetBox.corners,
                        resetBox.rotation,
                        prev.filterMode,
                        prev.brightness,
                        prev.contrast
                      );
                      return {
                        ...prev,
                        corners: resetBox.corners,
                        rotation: resetBox.rotation,
                        flattenedCanvas,
                        filteredUrl,
                      };
                    });
                  }}
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 dark:text-slate-300 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Box
                </button>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950 flex justify-center dark:border-slate-700">
                <canvas
                  ref={cropCanvasRef}
                  onPointerDown={handleCropPointerDown}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerUp}
                  onPointerCancel={handleCropPointerUp}
                  className="max-h-[410px] w-auto max-w-full cursor-crosshair touch-none"
                />
              </div>

              {(currentSide.filteredUrl || a4PreviewUrl) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {currentSide.filteredUrl && (
                    <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          Live Magic Pro Crop ({activeSide === 'front' ? 'Front' : 'Back'})
                        </span>
                        <span className="font-mono text-slate-500">CR80 · 1011 × 638</span>
                      </div>
                      <img
                        src={currentSide.filteredUrl}
                        alt="Flattened ID Card"
                        className="mx-auto max-h-40 rounded border border-slate-300 bg-white shadow-xs dark:border-slate-600"
                      />
                    </div>
                  )}

                  {a4PreviewUrl && (
                    <button
                      type="button"
                      onClick={() => setViewMode('a4')}
                      title="Open full Live A4 Sheet preview"
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left transition-colors hover:border-[#0F4C81] dark:border-slate-700 dark:bg-slate-800/50 dark:hover:border-[#F4B400] cursor-pointer"
                    >
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#0F4C81] dark:text-[#F4B400]">
                          Live A4 Sheet
                        </span>
                        <LayoutGrid className="h-3.5 w-3.5 text-slate-400" />
                      </div>
                      <img
                        src={a4PreviewUrl}
                        alt="Live A4 Mini Preview"
                        className="mx-auto max-h-40 rounded border border-slate-300 bg-white shadow-xs dark:border-slate-600"
                      />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Magic Pro Filter Controls & A4 Direct Print / PDF Export (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Magic Pro Enhancement Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                CamScanner Enhancement
              </h3>
              <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800">
                {(
                  [
                    { id: 'both', label: 'Both' },
                    { id: 'front', label: 'Front' },
                    { id: 'back', label: 'Back' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilterTarget(t.id)}
                    className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                      filterTarget === t.id
                        ? 'bg-white text-[#0F4C81] shadow-2xs dark:bg-slate-700 dark:text-[#F4B400]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {FILTER_OPTIONS.map((preset) => {
                const selected = activeFilterRef.filterMode === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateFilters({ filterMode: preset.id })}
                    className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                      preset.id === 'magic_pro' ? 'col-span-2' : ''
                    } ${
                      selected
                        ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] dark:border-[#F4B400] dark:bg-[#F4B400]/10 dark:text-[#F4B400]'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">{preset.label}</span>
                      {preset.id === 'magic_pro' && (
                        <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">
                          Auto Default
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] opacity-75">{preset.sub}</div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3 pt-1">
              {activeFilterRef.filterMode === 'magic_pro' && (
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Shadow &amp; Stain Removal (Magic Pro)
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#0F4C81] dark:text-[#F4B400]">
                      {cleanupStrength}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={cleanupStrength}
                    onChange={(e) => handleCleanupChange(parseInt(e.target.value, 10))}
                    className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                  />
                </div>
              )}

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">Brightness</span>
                  <span className="font-mono tabular-nums">{activeFilterRef.brightness}</span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={40}
                  value={activeFilterRef.brightness}
                  onChange={(e) =>
                    updateFilters({ brightness: parseInt(e.target.value, 10) })
                  }
                  className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">Contrast / Ink Crispness</span>
                  <span className="font-mono tabular-nums">{activeFilterRef.contrast}</span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={40}
                  value={activeFilterRef.contrast}
                  onChange={(e) =>
                    updateFilters({ contrast: parseInt(e.target.value, 10) })
                  }
                  className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!hasAnyCard}
              onClick={handleDeepCleanMagicPro}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-[#0F4C81]/5 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/10 disabled:opacity-50 dark:border-[#F4B400]/40 dark:bg-[#F4B400]/10 dark:text-[#F4B400] cursor-pointer"
            >
              <Wand2 className="h-3.5 w-3.5" />
              1-Click Deep Shadow &amp; Stain Clean (
              {filterTarget === 'both'
                ? 'Both Sides'
                : filterTarget === 'front'
                ? 'Front'
                : 'Back'}
              )
            </button>
          </div>

          {/* A4 Placement, Direct Print & PDF Download Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3.5">
            <h3 className="border-b border-slate-100 pb-2.5 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
              A4 Print Sheet &amp; PDF Export
            </h3>

            {/* Vertical Placement on A4 (Centered Middle Default) */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Position on A4 Page
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setA4VerticalAlign('center');
                    setViewMode('a4');
                  }}
                  className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
                    a4VerticalAlign === 'center'
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                      : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  Middle of A4 (Centered)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setA4VerticalAlign('top');
                    setViewMode('a4');
                  }}
                  className={`rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                    a4VerticalAlign === 'top'
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                      : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  Top Margin
                </button>
              </div>
            </div>

            {/* Front & Back Arrangement */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Front &amp; Back Alignment
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setA4Layout('vertical');
                    setViewMode('a4');
                  }}
                  className={`rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                    a4Layout === 'vertical'
                      ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] font-semibold dark:border-[#F4B400] dark:bg-[#F4B400]/10 dark:text-[#F4B400]'
                      : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  Top-to-Bottom
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setA4Layout('horizontal');
                    setViewMode('a4');
                  }}
                  className={`rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                    a4Layout === 'horizontal'
                      ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] font-semibold dark:border-[#F4B400] dark:bg-[#F4B400]/10 dark:text-[#F4B400]'
                      : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  Side-by-Side
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">Physical NID Scale (95%–115%)</span>
                <span className="font-mono tabular-nums font-semibold text-[#0F4C81] dark:text-[#F4B400]">
                  {nidScalePct}%
                </span>
              </div>
              <input
                type="range"
                min={95}
                max={115}
                step={1}
                value={nidScalePct}
                onChange={(e) => setNidScalePct(parseInt(e.target.value, 10))}
                className="studio-slider w-full bg-slate-200 dark:bg-slate-700"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {([1, 2, 4] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setCopiesCount(cnt);
                    setViewMode('a4');
                  }}
                  className={`rounded-lg border py-1.5 text-xs font-medium cursor-pointer ${
                    copiesCount === cnt
                      ? 'border-[#0F4C81] bg-[#0F4C81]/10 text-[#0F4C81] font-semibold dark:border-[#F4B400] dark:bg-[#F4B400]/10 dark:text-[#F4B400]'
                      : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {cnt} {cnt === 1 ? 'Set' : 'Sets'}
                </button>
              ))}
            </div>

            <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200 cursor-pointer">
              <span>Show Thin Card Cut Border</span>
              <input
                type="checkbox"
                checked={addCutBorder}
                onChange={(e) => setAddCutBorder(e.target.checked)}
                className="h-4 w-4 accent-[#0F4C81]"
              />
            </label>

            {/* Primary Direct Print A4 & Download A4 PDF Action Buttons */}
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!a4PreviewUrl}
                  onClick={handlePrintA4}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="h-4 w-4" />
                  Direct Print A4
                </button>
                <button
                  type="button"
                  disabled={!a4PreviewUrl}
                  onClick={handleDownloadA4Pdf}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#0F4C81] bg-[#0F4C81]/10 py-2.5 text-xs font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/20 disabled:opacity-50 dark:border-[#F4B400] dark:bg-[#F4B400]/15 dark:text-[#F4B400] cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="h-4 w-4" />
                  Download A4 PDF
                </button>
              </div>
              <button
                type="button"
                disabled={!a4PreviewUrl}
                onClick={handleDownloadA4Png}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download High-Res A4 PNG (300 DPI)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
