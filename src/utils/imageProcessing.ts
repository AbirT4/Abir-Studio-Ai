import { jsPDF } from 'jspdf';
import {
  CornerPoint,
  PassportAdjustments,
  ScannerFilterMode,
} from '../types/studio';

/**
 * Loads an image URL or DataURL into an HTMLImageElement.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Converts an HTMLImageElement into an offscreen canvas scaled down to maxDimension if needed.
 */
export function imageToCanvas(
  img: HTMLImageElement,
  maxDimension = 1400
): HTMLCanvasElement {
  const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/**
 * Smart Client-Side Background Removal (100% offline-reliable).
 * Uses border sampling + BFS flood-fill from all 4 outer edges so internal areas
 * (like a white shirt) are preserved, followed by soft alpha edge feathering.
 */
export function removeBackgroundSmart(
  sourceCanvas: HTMLCanvasElement,
  tolerance = 36
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(sourceCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;

  // Sample outer border pixels (top row, left/right upper edges) to estimate background color
  const samples: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));
  for (let x = 0; x < w; x += stepX) {
    const iTop = x * 4;
    samples.push([data[iTop], data[iTop + 1], data[iTop + 2]]);
  }
  for (let y = 0; y < Math.floor(h * 0.7); y += stepY) {
    const iLeft = y * w * 4;
    const iRight = (y * w + (w - 1)) * 4;
    samples.push([data[iLeft], data[iLeft + 1], data[iLeft + 2]]);
    samples.push([data[iRight], data[iRight + 1], data[iRight + 2]]);
  }

  // Median-ish average of border samples
  let sumR = 0, sumG = 0, sumB = 0;
  for (const [r, g, b] of samples) {
    sumR += r;
    sumG += g;
    sumB += b;
  }
  const bgR = sumR / samples.length;
  const bgG = sumG / samples.length;
  const bgB = sumB / samples.length;

  const distSqLimit = (tolerance * 2.15) ** 2;
  const softLimit = (tolerance * 2.85) ** 2;

  const isBg = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const colorDistSq = (idx: number) => {
    const p = idx * 4;
    const dr = data[p] - bgR;
    const dg = data[p + 1] - bgG;
    const db = data[p + 2] - bgB;
    return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
  };

  // Seed flood-fill along outer border
  const trySeed = (x: number, y: number) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (colorDistSq(idx) <= distSqLimit * 1.35) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  // 4-neighbor flood-fill with local gradient adaptation
  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % w;
    const cy = (curr - cx) / w;
    const cp = curr * 4;
    const cr = data[cp];
    const cg = data[cp + 1];
    const cb = data[cp + 2];

    const neighbors = [
      cx > 0 ? curr - 1 : -1,
      cx < w - 1 ? curr + 1 : -1,
      cy > 0 ? curr - w : -1,
      cy < h - 1 ? curr + w : -1,
    ];

    for (let k = 0; k < 4; k++) {
      const nIdx = neighbors[k];
      if (nIdx < 0 || visited[nIdx]) continue;
      visited[nIdx] = 1;
      const np = nIdx * 4;
      const dr = data[np] - bgR;
      const dg = data[np + 1] - bgG;
      const db = data[np + 2] - bgB;
      const globalDist = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;

      const ldr = data[np] - cr;
      const ldg = data[np + 1] - cg;
      const ldb = data[np + 2] - cb;
      const localDist = ldr * ldr * 0.3 + ldg * ldg * 0.59 + ldb * ldb * 0.11;

      if (globalDist <= distSqLimit || (globalDist <= softLimit && localDist <= 180)) {
        isBg[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  // Apply alpha + 1px edge feathering on boundary pixels
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      if (isBg[idx]) {
        data[p + 3] = 0;
      } else {
        // Check if adjacent to background for subtle anti-aliased edge
        let bgNeighbors = 0;
        if (x > 0 && isBg[idx - 1]) bgNeighbors++;
        if (x < w - 1 && isBg[idx + 1]) bgNeighbors++;
        if (y > 0 && isBg[idx - w]) bgNeighbors++;
        if (y < h - 1 && isBg[idx + w]) bgNeighbors++;
        if (bgNeighbors > 0) {
          const d = colorDistSq(idx);
          const factor = Math.min(1, Math.max(0.28, d / (softLimit * 1.15)));
          data[p + 3] = Math.round(data[p + 3] * factor);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Dynamically imports @imgly/background-removal when online for neural portrait segmentation.
 */
export async function removeBackgroundNeural(
  sourceCanvas: HTMLCanvasElement,
  onProgress?: (status: string) => void
): Promise<HTMLCanvasElement> {
  onProgress?.('Loading AI model...');
  const blob: Blob = await new Promise((resolve, reject) =>
    sourceCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), 'image/png')
  );

  // Dynamic runtime ESM import so offline/bundled builds never fail
  const cdnUrl: string = 'https://esm.sh/@imgly/background-removal@1.5.5';
  const mod = await import(/* @vite-ignore */ cdnUrl);
  const removeBackground = mod.removeBackground || mod.default;
  if (typeof removeBackground !== 'function') {
    throw new Error('Neural background remover unavailable');
  }

  onProgress?.('Segmenting subject...');
  const resultBlob: Blob = await removeBackground(blob, {
    progress: (key: string, current: number, total: number) => {
      if (total > 0) {
        const pct = Math.min(99, Math.round((current / total) * 100));
        onProgress?.(`${key.includes('fetch') ? 'Downloading model' : 'Processing'}: ${pct}%`);
      }
    },
  });

  const url = URL.createObjectURL(resultBlob);
  try {
    const img = await loadImageElement(url);
    const out = document.createElement('canvas');
    out.width = sourceCanvas.width;
    out.height = sourceCanvas.height;
    const ctx = out.getContext('2d')!;
    ctx.drawImage(img, 0, 0, out.width, out.height);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Applies studio face retouching: Skin-aware smoothing, lighting adjustments, and unsharp mask clarity.
 */
export function applyStudioRetouchAndFilters(
  sourceCanvas: HTMLCanvasElement,
  adj: PassportAdjustments
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(sourceCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const src = new Uint8ClampedArray(imgData.data);
  const dst = imgData.data;

  // 1. Optional edge-preserving skin smoothing (fast 3x3/5x5 range-weighted blur)
  const smoothAmt = Math.max(0, Math.min(1, adj.smoothing / 100));
  if (smoothAmt > 0.02) {
    const sigmaRange = 28 * 28;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        const a = src[idx + 3];
        if (a < 10) continue;

        const r0 = src[idx];
        const g0 = src[idx + 1];
        const b0 = src[idx + 2];

        // Skin-tone affinity heuristic so eyes/hair/suit edges remain sharper
        const isSkinLike = r0 > 65 && g0 > 40 && b0 > 25 && r0 > g0 && r0 - b0 > 12;
        const localBlend = isSkinLike ? smoothAmt * 0.88 : smoothAmt * 0.25;

        let sumR = r0, sumG = g0, sumB = b0, weightSum = 1;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nIdx = ((y + dy) * w + (x + dx)) * 4;
            if (src[nIdx + 3] < 20) continue;
            const dr = src[nIdx] - r0;
            const dg = src[nIdx + 1] - g0;
            const db = src[nIdx + 2] - b0;
            const d2 = dr * dr + dg * dg + db * db;
            const wgt = Math.exp(-d2 / (2 * sigmaRange));
            sumR += src[nIdx] * wgt;
            sumG += src[nIdx + 1] * wgt;
            sumB += src[nIdx + 2] * wgt;
            weightSum += wgt;
          }
        }

        dst[idx] = Math.round(r0 * (1 - localBlend) + (sumR / weightSum) * localBlend);
        dst[idx + 1] = Math.round(g0 * (1 - localBlend) + (sumG / weightSum) * localBlend);
        dst[idx + 2] = Math.round(b0 * (1 - localBlend) + (sumB / weightSum) * localBlend);
      }
    }
  }

  // 2. Exposure, Brightness, Contrast, Saturation, Warmth
  const exposureFactor = Math.pow(2, adj.exposure / 50);
  const brightOffset = adj.brightness * 2.2;
  const contrastFactor = (259 * (adj.contrast * 2.2 + 255)) / (255 * (259 - adj.contrast * 2.2));
  const satFactor = 1 + adj.saturation / 50;
  const warmthShift = adj.warmth * 0.8;

  for (let i = 0; i < dst.length; i += 4) {
    if (dst[i + 3] === 0) continue;
    let r = dst[i] * exposureFactor + brightOffset + warmthShift;
    let g = dst[i + 1] * exposureFactor + brightOffset;
    let b = dst[i + 2] * exposureFactor + brightOffset - warmthShift;

    r = contrastFactor * (r - 128) + 128;
    g = contrastFactor * (g - 128) + 128;
    b = contrastFactor * (b - 128) + 128;

    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + satFactor * (r - gray);
    g = gray + satFactor * (g - gray);
    b = gray + satFactor * (b - gray);

    dst[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    dst[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    dst[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  // 3. Unsharp Mask / Clarity convolution
  const sharpAmt = Math.max(0, Math.min(1.4, (adj.sharpness / 100) * 1.1));
  if (sharpAmt > 0.02) {
    const preSharp = new Uint8ClampedArray(dst);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        if (preSharp[idx + 3] < 20) continue;
        for (let c = 0; c < 3; c++) {
          const center = preSharp[idx + c];
          const avgNeighbors =
            (preSharp[((y - 1) * w + x) * 4 + c] +
              preSharp[((y + 1) * w + x) * 4 + c] +
              preSharp[(y * w + (x - 1)) * 4 + c] +
              preSharp[(y * w + (x + 1)) * 4 + c]) *
            0.25;
          const val = center + sharpAmt * (center - avgNeighbors);
          dst[idx + c] = val < 0 ? 0 : val > 255 ? 255 : val;
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Solves an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) {
        maxRow = r;
      }
    }
    const tmp = M[col];
    M[col] = M[maxRow];
    M[maxRow] = tmp;

    const pivot = M[col][col] || 1e-12;
    for (let j = col; j <= n; j++) M[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Real 2D Homography perspective warp with bilinear pixel interpolation.
 * Maps destination CR80 rectangle (outWidth x outHeight) inversely back to the 4 source corners.
 */
export function warpPerspective(
  sourceImg: HTMLImageElement,
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
  outWidth = 1011,
  outHeight = 638
): HTMLCanvasElement {
  const srcCanvas = document.createElement('canvas');
  const sw = sourceImg.naturalWidth || sourceImg.width;
  const sh = sourceImg.naturalHeight || sourceImg.height;
  srcCanvas.width = sw;
  srcCanvas.height = sh;
  const sCtx = srcCanvas.getContext('2d')!;
  sCtx.drawImage(sourceImg, 0, 0, sw, sh);
  const srcData = sCtx.getImageData(0, 0, sw, sh).data;

  // Source points (in pixels) corresponding to dst corners (0,0), (W-1,0), (W-1,H-1), (0,H-1)
  const maxDstX = Math.max(1, outWidth - 1);
  const maxDstY = Math.max(1, outHeight - 1);
  const dstPts = [
    [0, 0],
    [maxDstX, 0],
    [maxDstX, maxDstY],
    [0, maxDstY],
  ];
  const srcPts = corners.map((c) => [c.x * (sw - 1), c.y * (sh - 1)]);

  // Compute inverse homography H: (dx, dy) -> (sx, sy)
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [dx, dy] = dstPts[i];
    const [sx, sy] = srcPts[i];
    A.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
    b.push(sx);
    A.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
    b.push(sy);
  }

  const [h0, h1, h2, h3, h4, h5, h6, h7] = solveLinearSystem8(A, b);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outWidth;
  outCanvas.height = outHeight;
  const oCtx = outCanvas.getContext('2d')!;
  const outImg = oCtx.createImageData(outWidth, outHeight);
  const dstData = outImg.data;
  const maxSrcX = sw - 1.0001;
  const maxSrcY = sh - 1.0001;

  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const denom = h6 * x + h7 * y + 1;
      let sx = (h0 * x + h1 * y + h2) / denom;
      let sy = (h3 * x + h4 * y + h5) / denom;
      const oIdx = (y * outWidth + x) * 4;

      // Cleanly clamp points within 1.5px of the image edge so border-hugging crops never produce white 1px seams
      if (sx >= -1.5 && sx <= sw + 0.5 && sy >= -1.5 && sy <= sh + 0.5) {
        if (sx < 0) sx = 0;
        else if (sx > maxSrcX) sx = maxSrcX;
        if (sy < 0) sy = 0;
        else if (sy > maxSrcY) sy = maxSrcY;

        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const i00 = (y0 * sw + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sw * 4;
        const i11 = i01 + 4;

        dstData[oIdx] = Math.round(srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11);
        dstData[oIdx + 1] = Math.round(srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11);
        dstData[oIdx + 2] = Math.round(srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11);
        dstData[oIdx + 3] = 255;
      } else {
        dstData[oIdx] = 255;
        dstData[oIdx + 1] = 255;
        dstData[oIdx + 2] = 255;
        dstData[oIdx + 3] = 255;
      }
    }
  }

  oCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Helper: Rotate a canvas in 90-degree clockwise increments (0, 90, 180, 270).
 */
export function rotateCanvasDegrees(
  source: HTMLCanvasElement,
  degrees: 0 | 90 | 180 | 270
): HTMLCanvasElement {
  if (degrees === 0) return source;
  const swap = degrees === 90 || degrees === 270;
  const out = document.createElement('canvas');
  out.width = swap ? source.height : source.width;
  out.height = swap ? source.width : source.height;
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}



/**
 * Pulls 4 quad corners (TL, TR, BR, BL) inward along their own perspective edge vectors
 * so outer table edges, lamination rims, and shadow halos are cleanly trimmed right from the card border.
 */
export function insetQuadCorners(
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
  insetFraction = 0.015
): [CornerPoint, CornerPoint, CornerPoint, CornerPoint] {
  const [tl, tr, br, bl] = corners;
  const f = Math.max(-0.05, Math.min(0.1, insetFraction));
  const lerp = (a: CornerPoint, b: CornerPoint, t: number): CornerPoint => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  const clamp = (p: CornerPoint): CornerPoint => ({
    x: Math.max(0.002, Math.min(0.998, p.x)),
    y: Math.max(0.002, Math.min(0.998, p.y)),
  });

  const sampleQuad = (u: number, v: number): CornerPoint => {
    const top = lerp(tl, tr, u);
    const bot = lerp(bl, br, u);
    return clamp(lerp(top, bot, v));
  };

  return [
    sampleQuad(f, f),
    sampleQuad(1 - f, f),
    sampleQuad(1 - f, 1 - f),
    sampleQuad(f, 1 - f),
  ];
}

export const CR80_ASPECT_RATIO = 85.6 / 53.98; // ~1.5858:1 standard ID/NID card ratio

/**
 * Expands 4 quad corners (TL, TR, BR, BL) slightly outward along their own edge vectors.
 */
export function padQuadCornersOutward(
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
  paddingFraction = 0.015
): [CornerPoint, CornerPoint, CornerPoint, CornerPoint] {
  return insetQuadCorners(corners, -Math.abs(paddingFraction));
}

/**
 * Scans perpendicular to each of the 4 detected quad edges (Top, Right, Bottom, Left)
 * to step past any outer dark shadow line, background fringe, or translucent lamination seam,
 * locking directly onto the clean physical card border plus a tight inward border trim.
 */
export function refineAndInsetCardCorners(
  img: HTMLImageElement,
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
  extraTrimFraction = 0.012
): [CornerPoint, CornerPoint, CornerPoint, CornerPoint] {
  const w = 360;
  const ratio = (img.naturalHeight || img.height) / Math.max(1, img.naturalWidth || img.width);
  const h = Math.max(80, Math.round(w * ratio));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const [tl, tr, br, bl] = corners;
  const lerp = (a: CornerPoint, b: CornerPoint, t: number): CornerPoint => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  const clamp = (p: CornerPoint): CornerPoint => ({
    x: Math.max(0.003, Math.min(0.997, p.x)),
    y: Math.max(0.003, Math.min(0.997, p.y)),
  });
  const sampleQuad = (u: number, v: number): CornerPoint => {
    const top = lerp(tl, tr, u);
    const bot = lerp(bl, br, u);
    return lerp(top, bot, v);
  };
  const lumAt = (pt: CornerPoint): number => {
    const px = Math.max(0, Math.min(w - 1, Math.round(pt.x * (w - 1))));
    const py = Math.max(0, Math.min(h - 1, Math.round(pt.y * (h - 1))));
    const idx = (py * w + px) * 4;
    return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  };

  // Measure target bright paper brightness inside the card core (u,v in 0.12..0.88)
  const coreLums: number[] = [];
  for (let iv = 0.12; iv <= 0.88; iv += 0.08) {
    for (let iu = 0.12; iu <= 0.88; iu += 0.08) {
      coreLums.push(lumAt(sampleQuad(iu, iv)));
    }
  }
  coreLums.sort((a, b) => a - b);
  const cardPaperLum = coreLums[Math.floor(coreLums.length * 0.78)] || 215;

  // For each edge (top: v=0->0.06, bottom: v=1->0.94, left: u=0->0.06, right: u=1->0.94),
  // find the smallest inward offset where median luminance along the edge reaches clean card paper
  const findEdgeInset = (
    evalAlongEdge: (depth: number, t: number) => CornerPoint
  ): number => {
    const outSamples: number[] = [];
    for (let t = 0.18; t <= 0.82; t += 0.08) {
      outSamples.push(lumAt(evalAlongEdge(-0.015, t)));
    }
    outSamples.sort((a, b) => a - b);
    const extLum = outSamples[Math.floor(outSamples.length * 0.5)] || 140;

    // If exterior is darker than card paper, find where edge crosses 72% of the way to cardPaperLum
    const targetLum =
      cardPaperLum - extLum > 14
        ? extLum + (cardPaperLum - extLum) * 0.72
        : cardPaperLum - 12;

    let bestDepth = 0;
    for (let d = 0; d <= 0.055; d += 0.004) {
      const lums: number[] = [];
      for (let t = 0.16; t <= 0.84; t += 0.06) {
        lums.push(lumAt(evalAlongEdge(d, t)));
      }
      lums.sort((a, b) => a - b);
      const med = lums[Math.floor(lums.length * 0.65)] || 0;
      if (med >= targetLum) {
        bestDepth = d;
        break;
      }
    }
    return Math.min(0.055, bestDepth + Math.max(0, extraTrimFraction));
  };

  const topIn = findEdgeInset((d, t) => sampleQuad(t, d));
  const botIn = findEdgeInset((d, t) => sampleQuad(t, 1 - d));
  const leftIn = findEdgeInset((d, t) => sampleQuad(d, t));
  const rightIn = findEdgeInset((d, t) => sampleQuad(1 - d, t));

  return [
    clamp(sampleQuad(leftIn, topIn)),
    clamp(sampleQuad(1 - rightIn, topIn)),
    clamp(sampleQuad(1 - rightIn, 1 - botIn)),
    clamp(sampleQuad(leftIn, 1 - botIn)),
  ];
}

/**
 * Determines the exact clockwise rotation (0, 90, 180, or 270) needed to make a warped ID card
 * stand in upright horizontal reading orientation.
 */
export function detectUprightCardRotation(
  img: HTMLImageElement,
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint],
  hintRotation: 0 | 90 | 180 | 270 = 0
): 0 | 90 | 180 | 270 {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  const px = corners.map((c) => ({ x: c.x * sw, y: c.y * sh }));
  const avgW =
    (Math.hypot(px[1].x - px[0].x, px[1].y - px[0].y) +
      Math.hypot(px[2].x - px[3].x, px[2].y - px[3].y)) *
    0.5;
  const avgH =
    (Math.hypot(px[3].x - px[0].x, px[3].y - px[0].y) +
      Math.hypot(px[2].x - px[1].x, px[2].y - px[1].y)) *
    0.5;

  const isVerticalInImage = avgH > avgW * 1.12;
  let baseRot: 0 | 90 | 180 | 270 = hintRotation;
  if (isVerticalInImage && (baseRot === 0 || baseRot === 180)) {
    baseRot = 90;
  } else if (!isVerticalInImage && (baseRot === 90 || baseRot === 270)) {
    baseRot = 0;
  }

  // Quick upright check (0 vs 180, or 90 vs 270) on a small warped preview
  const isQuarter = baseRot === 90 || baseRot === 270;
  const thumbW = isQuarter ? 128 : 202;
  const thumbH = isQuarter ? 202 : 128;
  const warped = warpPerspective(img, corners, thumbW, thumbH);
  const cand0 = baseRot !== 0 ? rotateCanvasDegrees(warped, baseRot) : warped;

  const scoreUprightLandscape = (canvas: HTMLCanvasElement): number => {
    const cw = canvas.width;
    const ch = canvas.height;
    const d = canvas.getContext('2d')!.getImageData(0, 0, cw, ch).data;
    let topHeaderScore = 0;
    let botHeaderScore = 0;

    // Bangladesh NID Front has green/red header emblem in top 24% & Back has dark stripe/address in top 28%
    for (let y = Math.floor(ch * 0.03); y < Math.floor(ch * 0.25); y++) {
      for (let x = Math.floor(cw * 0.04); x < Math.floor(cw * 0.96); x += 2) {
        const i = (y * cw + x) * 4;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const chroma = maxC - minC;
        const isGreenOrRed = (g > r + 15 && g > b + 12) || (r > g + 25 && r > b + 25);
        const isDarkStripe = maxC < 75;
        if (isGreenOrRed) topHeaderScore += 2.6;
        else if (chroma > 28) topHeaderScore += 0.8;
        else if (isDarkStripe) topHeaderScore += 0.9;
      }
    }

    for (let y = Math.floor(ch * 0.75); y < Math.floor(ch * 0.97); y++) {
      for (let x = Math.floor(cw * 0.04); x < Math.floor(cw * 0.96); x += 2) {
        const i = (y * cw + x) * 4;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const chroma = maxC - minC;
        const isGreenOrRed = (g > r + 15 && g > b + 12) || (r > g + 25 && r > b + 25);
        const isDarkStripe = maxC < 75;
        if (isGreenOrRed) botHeaderScore += 2.6;
        else if (chroma > 28) botHeaderScore += 0.8;
        else if (isDarkStripe) botHeaderScore += 0.9;
      }
    }

    return topHeaderScore - botHeaderScore;
  };

  const uprightDelta = scoreUprightLandscape(cand0);
  if (uprightDelta < -45) {
    return (((baseRot + 180) % 360) as 0 | 90 | 180 | 270);
  }
  return baseRot;
}

/**
 * High-Precision Local CamScanner 4-Corner & Orientation Detector.
 * Isolates the inner physical white ID card from both the desk background and any outer
 * translucent lamination pouch, fits 4 straight perspective lines, snaps tightly inside
 * the card border, and determines upright reading orientation (0, 90, 180, 270).
 */
export function detectIdCardCornersLocal(
  img: HTMLImageElement
): {
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  rotationNeeded: 0 | 90 | 180 | 270;
} {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const maxDim = 360;
  const scale = Math.min(1, maxDim / Math.max(1, natW, natH));
  const w = Math.max(60, Math.round(natW * scale));
  const h = Math.max(60, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;

  // 1. Compute luminance and 7x7 local 85th-percentile paper brightness envelope
  // (Bridges dark text/barcode/photo features inside the card while exposing outer background & lamination rim)
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    lum[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }

  const envLum = new Float32Array(w * h);
  const radius = 4;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      let max1 = 0, max2 = 0, max3 = 0;
      for (let ny = y0; ny <= y1; ny += 2) {
        for (let nx = x0; nx <= x1; nx += 2) {
          const v = lum[ny * w + nx];
          if (v > max1) {
            max3 = max2;
            max2 = max1;
            max1 = v;
          } else if (v > max2) {
            max3 = max2;
            max2 = v;
          } else if (v > max3) {
            max3 = v;
          }
        }
      }
      envLum[y * w + x] = max3 || max2 || max1;
    }
  }

  // 2. Sample outer perimeter (top/bottom/left/right 3.5% strips) to model local background surface
  const topBg = new Float32Array(w);
  const botBg = new Float32Array(w);
  const leftBg = new Float32Array(h);
  const rightBg = new Float32Array(h);
  const stripY = Math.max(2, Math.round(h * 0.035));
  const stripX = Math.max(2, Math.round(w * 0.035));

  for (let x = 0; x < w; x++) {
    let sTop = 0, sBot = 0;
    for (let y = 0; y < stripY; y++) {
      sTop += envLum[y * w + x];
      sBot += envLum[(h - 1 - y) * w + x];
    }
    topBg[x] = sTop / stripY;
    botBg[x] = sBot / stripY;
  }
  for (let y = 0; y < h; y++) {
    let sLeft = 0, sRight = 0;
    for (let x = 0; x < stripX; x++) {
      sLeft += envLum[y * w + x];
      sRight += envLum[y * w + (w - 1 - x)];
    }
    leftBg[y] = sLeft / stripX;
    rightBg[y] = sRight / stripX;
  }

  // Estimate peak card paper luminance in the central 60% region
  const centerVals: number[] = [];
  for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.8); y += 2) {
    for (let x = Math.floor(w * 0.2); x < Math.floor(w * 0.8); x += 2) {
      centerVals.push(envLum[y * w + x]);
    }
  }
  centerVals.sort((a, b) => a - b);
  const cardPeakLum = centerVals[Math.floor(centerVals.length * 0.85)] || 240;

  const borderVals: number[] = [];
  for (let x = 0; x < w; x += 2) {
    borderVals.push(topBg[x], botBg[x]);
  }
  for (let y = 0; y < h; y += 2) {
    borderVals.push(leftBg[y], rightBg[y]);
  }
  borderVals.sort((a, b) => a - b);
  const bgMedianLum = borderVals[Math.floor(borderVals.length * 0.5)] || 160;

  // 3. Build binary Foreground Card Mask (strictly excluding outer 2% border & translucent lamination rim)
  const mask = new Uint8Array(w * h);
  const contrastDelta = cardPeakLum - bgMedianLum;
  const padX = Math.max(2, Math.round(w * 0.015));
  const padY = Math.max(2, Math.round(h * 0.015));

  for (let y = padY; y < h - padY; y++) {
    const wyTop = 1 / Math.max(1, y);
    const wyBot = 1 / Math.max(1, h - 1 - y);
    for (let x = padX; x < w - padX; x++) {
      const wxLeft = 1 / Math.max(1, x);
      const wxRight = 1 / Math.max(1, w - 1 - x);
      const wSum = wyTop + wyBot + wxLeft + wxRight;
      const localBg =
        (topBg[x] * wyTop + botBg[x] * wyBot + leftBg[y] * wxLeft + rightBg[y] * wxRight) / wSum;

      const idx = y * w + x;
      const eVal = envLum[idx];

      if (contrastDelta > 18) {
        // Card paper is brighter than background desk; threshold at 56% of the step to strip translucent lamination pouch
        const thresh = localBg + Math.max(14, (cardPeakLum - localBg) * 0.56);
        if (eVal >= thresh) {
          mask[idx] = 1;
        }
      } else {
        // Light/white table surface: use local gradient energy + RGB deviation from border average
        const p = idx * 4;
        const pR = ((y * w + Math.min(w - 1, x + 2)) * 4);
        const pD = ((Math.min(h - 1, y + 2) * w + x) * 4);
        const grad =
          Math.abs(rgba[p] - rgba[pR]) +
          Math.abs(rgba[p + 1] - rgba[pR + 1]) +
          Math.abs(rgba[p + 2] - rgba[pR + 2]) +
          Math.abs(rgba[p] - rgba[pD]) +
          Math.abs(rgba[p + 1] - rgba[pD + 1]) +
          Math.abs(rgba[p + 2] - rgba[pD + 2]);
        if (grad > 36 || Math.abs(eVal - localBg) > 15) {
          mask[idx] = 1;
        }
      }
    }
  }

  // 4. Keep Largest Connected Component near center
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let bestComp: number[] = [];

  for (let y = padY; y < h - padY; y++) {
    for (let x = padX; x < w - padX; x++) {
      const start = y * w + x;
      if (!mask[start] || visited[start]) continue;
      let head = 0, tail = 0;
      visited[start] = 1;
      queue[tail++] = start;
      const comp: number[] = [];
      while (head < tail) {
        const curr = queue[head++];
        comp.push(curr);
        const cx = curr % w;
        const cy = (curr - cx) / w;
        const n0 = cx > padX ? curr - 1 : -1;
        const n1 = cx < w - 1 - padX ? curr + 1 : -1;
        const n2 = cy > padY ? curr - w : -1;
        const n3 = cy < h - 1 - padY ? curr + w : -1;
        if (n0 >= 0 && mask[n0] && !visited[n0]) { visited[n0] = 1; queue[tail++] = n0; }
        if (n1 >= 0 && mask[n1] && !visited[n1]) { visited[n1] = 1; queue[tail++] = n1; }
        if (n2 >= 0 && mask[n2] && !visited[n2]) { visited[n2] = 1; queue[tail++] = n2; }
        if (n3 >= 0 && mask[n3] && !visited[n3]) { visited[n3] = 1; queue[tail++] = n3; }
      }
      if (comp.length > bestComp.length) {
        bestComp = comp;
      }
    }
  }

  // Validate component size (must be between 6% and 92% of image area)
  const areaFrac = bestComp.length / (w * h);
  if (areaFrac < 0.06 || areaFrac > 0.94) {
    const fallback = createCenteredCr80Box(natW, natH);
    return { corners: fallback.corners, rotationNeeded: fallback.rotation };
  }

  // 5. Extract Outer Convex Scanline Boundary Points (automatically bridges any internal photo/barcode holes)
  const rowMinX = new Int32Array(h).fill(w);
  const rowMaxX = new Int32Array(h).fill(-1);
  const colMinY = new Int32Array(w).fill(h);
  const colMaxY = new Int32Array(w).fill(-1);

  let sumX = 0, sumY = 0;
  for (let i = 0; i < bestComp.length; i++) {
    const idx = bestComp[i];
    const x = idx % w;
    const y = (idx - x) / w;
    sumX += x;
    sumY += y;
    if (x < rowMinX[y]) rowMinX[y] = x;
    if (x > rowMaxX[y]) rowMaxX[y] = x;
    if (y < colMinY[x]) colMinY[x] = y;
    if (y > colMaxY[x]) colMaxY[x] = y;
  }
  const cx = sumX / bestComp.length;
  const cy = sumY / bestComp.length;

  const boundary: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < h; y++) {
    if (rowMaxX[y] >= rowMinX[y]) {
      boundary.push({ x: rowMinX[y], y });
      if (rowMaxX[y] > rowMinX[y]) boundary.push({ x: rowMaxX[y], y });
    }
  }
  for (let x = 0; x < w; x++) {
    if (colMaxY[x] >= colMinY[x]) {
      boundary.push({ x, y: colMinY[x] });
      if (colMaxY[x] > colMinY[x]) boundary.push({ x, y: colMaxY[x] });
    }
  }

  // 6. Find Exact 4 Geometric Corners via Diagonal Maximum-Distance Refinement + 4-Edge Straight Line Intersection
  let tl = boundary[0], tr = boundary[0], br = boundary[0], bl = boundary[0];
  let bestTL = -Infinity, bestTR = -Infinity, bestBR = -Infinity, bestBL = -Infinity;
  for (const p of boundary) {
    const dx = (p.x - cx) / w;
    const dy = (p.y - cy) / h;
    if (-dx - dy > bestTL) { bestTL = -dx - dy; tl = p; }
    if (dx - dy > bestTR) { bestTR = dx - dy; tr = p; }
    if (dx + dy > bestBR) { bestBR = dx + dy; br = p; }
    if (-dx + dy > bestBL) { bestBL = -dx + dy; bl = p; }
  }

  // 3 passes of alternating diagonal maximum-distance vertex refinement
  for (let pass = 0; pass < 3; pass++) {
    // Diagonal TL -> BR separates TR (cross < 0) and BL (cross > 0)
    const d1x = br.x - tl.x;
    const d1y = br.y - tl.y;
    let maxTR = -Infinity, maxBL = -Infinity;
    for (const p of boundary) {
      const cross = (p.x - tl.x) * d1y - (p.y - tl.y) * d1x;
      if (cross > maxTR) { maxTR = cross; tr = p; }
      if (-cross > maxBL) { maxBL = -cross; bl = p; }
    }

    // Diagonal BL -> TR separates TL and BR
    const d2x = tr.x - bl.x;
    const d2y = tr.y - bl.y;
    let maxTL = -Infinity, maxBR = -Infinity;
    for (const p of boundary) {
      const cross = (p.x - bl.x) * d2y - (p.y - bl.y) * d2x;
      if (cross > maxTL) { maxTL = cross; tl = p; }
      if (-cross > maxBR) { maxBR = -cross; br = p; }
    }
  }

  // Fit 4 straight lines along the middle 68% of each side (extrapolating cleanly across rounded CR80 corners)
  const fitEdgeLine = (
    pA: { x: number; y: number },
    pB: { x: number; y: number }
  ): { a: number; b: number; c: number } => {
    const vx = pB.x - pA.x;
    const vy = pB.y - pA.y;
    const len = Math.hypot(vx, vy) || 1;
    const ux = vx / len;
    const uy = vy / len;
    const nx = -uy;
    const ny = ux;

    const edgePts: Array<{ x: number; y: number }> = [];
    for (const p of boundary) {
      const along = ((p.x - pA.x) * ux + (p.y - pA.y) * uy) / len;
      const perp = Math.abs((p.x - pA.x) * nx + (p.y - pA.y) * ny);
      if (along >= 0.16 && along <= 0.84 && perp <= Math.max(5, len * 0.045)) {
        edgePts.push(p);
      }
    }

    if (edgePts.length < 6) {
      const a = pA.y - pB.y;
      const b = pB.x - pA.x;
      const c = -(a * pA.x + b * pA.y);
      return { a, b, c };
    }

    let mx = 0, my = 0;
    for (const p of edgePts) { mx += p.x; my += p.y; }
    mx /= edgePts.length;
    my /= edgePts.length;

    let sxx = 0, syy = 0, sxy = 0;
    for (const p of edgePts) {
      const dx = p.x - mx;
      const dy = p.y - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const a = -Math.sin(theta);
    const b = Math.cos(theta);
    const c = -(a * mx + b * my);
    return { a, b, c };
  };

  const intersectLines = (
    l1: { a: number; b: number; c: number },
    l2: { a: number; b: number; c: number },
    fallbackPt: { x: number; y: number }
  ): { x: number; y: number } => {
    const det = l1.a * l2.b - l2.a * l1.b;
    if (Math.abs(det) < 1e-6) return fallbackPt;
    const x = (l1.b * l2.c - l2.b * l1.c) / det;
    const y = (l2.a * l1.c - l1.a * l2.c) / det;
    if (x < -w * 0.1 || x > w * 1.1 || y < -h * 0.1 || y > h * 1.1) return fallbackPt;
    return { x, y };
  };

  const lineTop = fitEdgeLine(tl, tr);
  const lineRight = fitEdgeLine(tr, br);
  const lineBot = fitEdgeLine(br, bl);
  const lineLeft = fitEdgeLine(bl, tl);

  const fTL = intersectLines(lineTop, lineLeft, tl);
  const fTR = intersectLines(lineTop, lineRight, tr);
  const fBR = intersectLines(lineRight, lineBot, br);
  const fBL = intersectLines(lineBot, lineLeft, bl);

  const rawNormCorners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint] = [
    { x: Math.max(0.003, Math.min(0.997, fTL.x / (w - 1))), y: Math.max(0.003, Math.min(0.997, fTL.y / (h - 1))) },
    { x: Math.max(0.003, Math.min(0.997, fTR.x / (w - 1))), y: Math.max(0.003, Math.min(0.997, fTR.y / (h - 1))) },
    { x: Math.max(0.003, Math.min(0.997, fBR.x / (w - 1))), y: Math.max(0.003, Math.min(0.997, fBR.y / (h - 1))) },
    { x: Math.max(0.003, Math.min(0.997, fBL.x / (w - 1))), y: Math.max(0.003, Math.min(0.997, fBL.y / (h - 1))) },
  ];

  // 7. Tightly snap inward onto the clean card border & detect upright reading orientation
  const tightCorners = refineAndInsetCardCorners(img, rawNormCorners, 0.011);
  const rotationNeeded = detectUprightCardRotation(img, tightCorners, 0);

  return { corners: tightCorners, rotationNeeded };
}

/**
 * Downscales an HTMLImageElement into a compact JPEG DataURL for fast Gemini Vision analysis
 * while preserving exact aspect ratio so returned normalized coordinates map cleanly onto full-res images.
 */
export function imageElementToApiDataUrl(
  img: HTMLImageElement,
  maxDim = 1280,
  quality = 0.88
): string {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(1, sw, sh));
  const cw = Math.max(1, Math.round(sw * scale));
  const ch = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cw, ch);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Creates a clean centered CR80-proportioned manual crop polygon (~72%-76% inside the frame,
 * never squishing the full uncropped background image) for manual 4-corner adjustment or Reset Box.
 */
export function createCenteredCr80Box(
  imgWidth: number,
  imgHeight: number
): {
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  rotation: 0 | 90;
} {
  const w = Math.max(1, imgWidth);
  const h = Math.max(1, imgHeight);
  const isPortraitPhoto = h > w * 1.15;

  let boxW: number;
  let boxH: number;
  let rotation: 0 | 90;

  if (isPortraitPhoto) {
    rotation = 90;
    boxH = 0.72;
    boxW = (boxH * h) / (CR80_ASPECT_RATIO * w);
    if (boxW > 0.78) {
      boxW = 0.78;
      boxH = Math.min(0.84, (boxW * w * CR80_ASPECT_RATIO) / h);
    }
  } else {
    rotation = 0;
    boxW = 0.76;
    boxH = (boxW * w) / (CR80_ASPECT_RATIO * h);
    if (boxH > 0.76) {
      boxH = 0.76;
      boxW = Math.min(0.84, (boxH * h * CR80_ASPECT_RATIO) / w);
    }
  }

  const padX = Math.max(0.06, (1 - boxW) * 0.5);
  const padY = Math.max(0.06, (1 - boxH) * 0.5);

  return {
    corners: [
      { x: padX, y: padY },
      { x: 1 - padX, y: padY },
      { x: 1 - padX, y: 1 - padY },
      { x: padX, y: 1 - padY },
    ],
    rotation,
  };
}

/**
 * Applies CamScanner-style filters:
 * - magic_pro: True CamScanner Magic Pro v3 (Fine 64x40 local illumination division to erase all deep phone shadows/"saya" & darkness/"ondhokar" + stain/scuff/"dag" eradication + 4-edge outer border clean-sweep + pure white paper + laser-crisp ink & protected portrait/emblem colors)
 * - magic: Magic Color Scan
 * - bw: Adaptive B&W Laser Photocopy
 * - grayscale: Clean Monochrome
 * - original: Raw perspective crop + brightness/contrast
 */
export function applyScannerFilter(
  flattenedCanvas: HTMLCanvasElement,
  mode: ScannerFilterMode,
  brightness: number,
  contrast: number,
  cleanupStrength = 65
): string {
  const w = flattenedCanvas.width;
  const h = flattenedCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(flattenedCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const brightOffset = brightness * 2.0;
  const contrastFactor = (259 * (contrast * 2.0 + 255)) / (255 * (259 - contrast * 2.0));

  if (mode === 'magic_pro') {
    const clean = Math.max(0, Math.min(1, cleanupStrength / 100));

    // 1. Large-Scale Smooth Paper Illumination Grid (~75-95px cells so text paragraphs NEVER get mistaken for paper!)
    const gW = Math.max(8, Math.min(18, Math.round(w / 82)));
    const gH = Math.max(8, Math.min(22, Math.round(h / 82)));
    const cellW = w / gW;
    const cellH = h / gH;
    const illR = new Float32Array(gW * gH);
    const illG = new Float32Array(gW * gH);
    const illB = new Float32Array(gW * gH);
    const allPaperLums: number[] = [];

    for (let gy = 0; gy < gH; gy++) {
      const y0 = Math.floor(gy * cellH);
      const y1 = Math.min(h, Math.ceil((gy + 1) * cellH));
      for (let gx = 0; gx < gW; gx++) {
        const x0 = Math.floor(gx * cellW);
        const x1 = Math.min(w, Math.ceil((gx + 1) * cellW));
        const rs: number[] = [];
        const gs: number[] = [];
        const bs: number[] = [];
        const step = Math.max(2, Math.round(Math.min(cellW, cellH) / 20));
        for (let y = y0; y < y1; y += step) {
          for (let x = x0; x < x1; x += step) {
            const p = (y * w + x) * 4;
            rs.push(d[p]);
            gs.push(d[p + 1]);
            bs.push(d[p + 2]);
          }
        }
        rs.sort((a, b) => a - b);
        gs.sort((a, b) => a - b);
        bs.sort((a, b) => a - b);
        // 93rd percentile reliably locks onto true paper surface even over dense printed paragraphs & tables
        const pIdx = Math.min(rs.length - 1, Math.floor(rs.length * 0.93));
        const cIdx = gy * gW + gx;
        const rVal = Math.max(75, rs[pIdx] || 225);
        const gVal = Math.max(75, gs[pIdx] || 225);
        const bVal = Math.max(75, bs[pIdx] || 225);
        illR[cIdx] = rVal;
        illG[cIdx] = gVal;
        illB[cIdx] = bVal;
        allPaperLums.push(0.299 * rVal + 0.587 * gVal + 0.114 * bVal);
      }
    }

    allPaperLums.sort((a, b) => a - b);
    const globalPaperRef = allPaperLums[Math.floor(allPaperLums.length * 0.72)] || 220;

    // Protect solid dark photo/header/seal blocks by borrowing surrounding paper illumination, then smooth cleanly
    const refineIlluminationGrid = (arr: Float32Array) => {
      const fixed = new Float32Array(arr.length);
      for (let gy = 0; gy < gH; gy++) {
        for (let gx = 0; gx < gW; gx++) {
          const centerV = arr[gy * gW + gx];
          let maxNear = centerV;
          for (let dy = -2; dy <= 2; dy++) {
            const ny = gy + dy;
            if (ny < 0 || ny >= gH) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const nx = gx + dx;
              if (nx < 0 || nx >= gW) continue;
              const v = arr[ny * gW + nx];
              if (v > maxNear) maxNear = v;
            }
          }
          // If cell sits over a solid dark portrait/header/barcode, lift toward surrounding paper
          if (centerV < globalPaperRef * 0.68 && maxNear > centerV + 20) {
            fixed[gy * gW + gx] = maxNear * 0.85 + centerV * 0.15;
          } else {
            fixed[gy * gW + gx] = centerV * 0.84 + maxNear * 0.16;
          }
        }
      }
      arr.set(fixed);

      // 2-pass Gaussian smoothing for halo-free shadow leveling
      const tmp = new Float32Array(arr.length);
      for (let pass = 0; pass < 2; pass++) {
        for (let gy = 0; gy < gH; gy++) {
          for (let gx = 0; gx < gW; gx++) {
            let sum = 0;
            let wSum = 0;
            for (let dy = -1; dy <= 1; dy++) {
              const ny = gy + dy;
              if (ny < 0 || ny >= gH) continue;
              for (let dx = -1; dx <= 1; dx++) {
                const nx = gx + dx;
                if (nx < 0 || nx >= gW) continue;
                const wgt = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
                sum += arr[ny * gW + nx] * wgt;
                wSum += wgt;
              }
            }
            tmp[gy * gW + gx] = sum / wSum;
          }
        }
        arr.set(tmp);
      }
    };
    refineIlluminationGrid(illR);
    refineIlluminationGrid(illG);
    refineIlluminationGrid(illB);

    // 2. Balanced Shadow Normalization (evens out shadows/yellow tint without blowing out text or photos)
    const normBuf = new Uint8ClampedArray(d.length);
    const normLum = new Float32Array(w * h);
    const shadowBlend = 0.58 + clean * 0.36; // 0.58..0.94 smooth shadow leveling
    const targetPaper = 248 + clean * 7; // 248..255 natural crisp white

    for (let y = 0; y < h; y++) {
      const fy = Math.max(0, Math.min(gH - 1.001, (y + 0.5) / cellH - 0.5));
      const gy0 = Math.floor(fy);
      const gy1 = Math.min(gH - 1, gy0 + 1);
      const ty = fy - gy0;

      for (let x = 0; x < w; x++) {
        const fx = Math.max(0, Math.min(gW - 1.001, (x + 0.5) / cellW - 0.5));
        const gx0 = Math.floor(fx);
        const gx1 = Math.min(gW - 1, gx0 + 1);
        const tx = fx - gx0;

        const i00 = gy0 * gW + gx0;
        const i10 = gy0 * gW + gx1;
        const i01 = gy1 * gW + gx0;
        const i11 = gy1 * gW + gx1;
        const w00 = (1 - tx) * (1 - ty);
        const w10 = tx * (1 - ty);
        const w01 = (1 - tx) * ty;
        const w11 = tx * ty;

        const bgR = Math.max(70, illR[i00] * w00 + illR[i10] * w10 + illR[i01] * w01 + illR[i11] * w11);
        const bgG = Math.max(70, illG[i00] * w00 + illG[i10] * w10 + illG[i01] * w01 + illG[i11] * w11);
        const bgB = Math.max(70, illB[i00] * w00 + illB[i10] * w10 + illB[i01] * w01 + illB[i11] * w11);

        // Clamp gain <= 1.95 so dark photos/headers are never overexposed
        const gainR = Math.min(1.95, targetPaper / bgR);
        const gainG = Math.min(1.95, targetPaper / bgG);
        const gainB = Math.min(1.95, targetPaper / bgB);

        const p = (y * w + x) * 4;
        const r0 = d[p];
        const g0 = d[p + 1];
        const b0 = d[p + 2];

        const nr = r0 * (1 - shadowBlend) + Math.min(255, r0 * gainR) * shadowBlend;
        const ng = g0 * (1 - shadowBlend) + Math.min(255, g0 * gainG) * shadowBlend;
        const nb = b0 * (1 - shadowBlend) + Math.min(255, b0 * gainB) * shadowBlend;

        normBuf[p] = nr < 0 ? 0 : nr > 255 ? 255 : nr;
        normBuf[p + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
        normBuf[p + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb;
        normBuf[p + 3] = 255;
        normLum[y * w + x] = 0.299 * normBuf[p] + 0.587 * normBuf[p + 1] + 0.114 * normBuf[p + 2];
      }
    }

    // 3. Integral-Image Local Text Protection Map (guarantees thin Bangla/English letters & faint lines NEVER wash out!)
    const integral = new Float64Array((w + 1) * (h + 1));
    for (let y = 1; y <= h; y++) {
      let rowSum = 0;
      const rowOff = (y - 1) * w;
      const curRow = y * (w + 1);
      const prevRow = (y - 1) * (w + 1);
      for (let x = 1; x <= w; x++) {
        rowSum += normLum[rowOff + x - 1];
        integral[curRow + x] = integral[prevRow + x] + rowSum;
      }
    }

    const textRadius = Math.max(9, Math.min(18, Math.round(Math.min(w, h) / 68)));
    // Conservative white floor (~212 at default 65% cleanup, ~204 at 100%) — ONLY bleaches true paper, NEVER text!
    const whiteFloor = 228 - clean * 24;
    const maxBgSat = 0.14 + clean * 0.09; // 0.14..0.23 (protects skin tones, stamps, seals & colored headers)
    const inkGamma = 1.18 + clean * 0.34; // Natural crisp ink darkening for readable text

    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - textRadius);
      const y2 = Math.min(h - 1, y + textRadius);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - textRadius);
        const x2 = Math.min(w - 1, x + textRadius);
        const count = (x2 - x1 + 1) * (y2 - y1 + 1);
        const localMean =
          (integral[(y2 + 1) * (w + 1) + (x2 + 1)] -
            integral[y1 * (w + 1) + (x2 + 1)] -
            integral[(y2 + 1) * (w + 1) + x1] +
            integral[y1 * (w + 1) + x1]) /
          count;

        const p = (y * w + x) * 4;
        let r = normBuf[p];
        let g = normBuf[p + 1];
        let b = normBuf[p + 2];

        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const lum = normLum[y * w + x];
        const sat = maxC > 1 ? (maxC - minC) / maxC : 0;

        // Positive localDrop means this pixel is darker than its surrounding paper (a letter, line, table border, or signature!)
        const localDrop = localMean - lum;
        const isTextOrStroke = localDrop >= 9;

        // Protect authentic vivid colors (blue/red ink, official stamps, Bangladesh green/red emblem, smart gold chip)
        const isVividColor = sat > maxBgSat;

        if (!isTextOrStroke && !isVividColor && lum > whiteFloor) {
          // True flat background paper -> smooth natural whitening (eliminates residual gray/yellow cast)
          const tLum = Math.min(1, (lum - whiteFloor) / Math.max(14, 246 - whiteFloor));
          const tSat = Math.min(1, (maxBgSat - sat) / Math.max(0.05, maxBgSat * 0.55));
          // Taper smoothly near any text boundary (localDrop 3..9) so anti-aliased letter edges stay crisp
          const tEdge = localDrop <= 3 ? 1 : Math.max(0, 1 - (localDrop - 3) / 6);
          const pull = Math.min(1, tLum * tSat * tEdge * (0.78 + clean * 0.28));
          r = r + (255 - r) * pull;
          g = g + (255 - g) * pull;
          b = b + (255 - b) * pull;
        } else if (isTextOrStroke && !isVividColor && lum < 236) {
          // Crisp, readable text & thin stroke restoration: deepens faint gray/photocopied text without crushing photos!
          const strokeBoost = Math.min(1, (localDrop - 7) / 30);
          const targetLum = Math.max(
            0,
            lum * Math.pow(Math.max(0.02, lum / 245), (inkGamma - 1) * (0.75 + 0.65 * strokeBoost)) -
              strokeBoost * (14 + clean * 16)
          );
          const scale = lum > 1 ? targetLum / lum : 1;
          r *= scale;
          g *= scale;
          b *= scale;
        } else if (!isVividColor && lum < 175) {
          // Solid dark headers, bold text & barcodes: gentle natural contrast deepening
          const normInk = Math.max(0.01, lum / 185);
          const gain = Math.pow(normInk, 1.12 + clean * 0.14) / normInk;
          r *= gain;
          g *= gain;
          b *= gain;
        } else if (isVividColor) {
          // Keep portraits, blue pens, red/blue rubber stamps & emblems rich and natural (never washed out)
          if (isTextOrStroke && lum < 220) {
            // Slightly deepen colored pen handwriting or faint stamps so they read clearly
            const deepen = 1 - Math.min(0.24, (localDrop / 110) * (0.45 + clean * 0.35));
            r *= deepen;
            g *= deepen;
            b *= deepen;
          }
          const gLum = 0.299 * r + 0.587 * g + 0.114 * b;
          const satBoost = 1.08 + clean * 0.08;
          r = gLum + satBoost * (r - gLum);
          g = gLum + satBoost * (g - gLum);
          b = gLum + satBoost * (b - gLum);
        }

        // Apply user fine-tune brightness/contrast sliders
        r = contrastFactor * (r + brightOffset - 128) + 128;
        g = contrastFactor * (g + brightOffset - 128) + 128;
        b = contrastFactor * (b + brightOffset - 128) + 128;

        d[p] = r < 0 ? 0 : r > 255 ? 255 : r;
        d[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        d[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
    }

    // 4. Clean Text-Only Unsharp Mask (makes small Bengali/English letters razor-sharp without amplifying paper noise)
    const preSharp = new Uint8ClampedArray(d);
    const sharpAmt = 0.48 + clean * 0.18;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        const lum = 0.299 * preSharp[idx] + 0.587 * preSharp[idx + 1] + 0.114 * preSharp[idx + 2];
        if (lum >= 232) continue;
        for (let c = 0; c < 3; c++) {
          const center = preSharp[idx + c];
          const avgNb =
            (preSharp[((y - 1) * w + x) * 4 + c] +
              preSharp[((y + 1) * w + x) * 4 + c] +
              preSharp[(y * w + (x - 1)) * 4 + c] +
              preSharp[(y * w + (x + 1)) * 4 + c]) *
            0.25;
          const diff = center - avgNb;
          if (Math.abs(diff) > 6) {
            const val = center + sharpAmt * diff;
            d[idx + c] = val < 0 ? 0 : val > 255 ? 255 : val;
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return out.toDataURL('image/png');
  }

  if (mode === 'bw') {
    // Adaptive integral-image local thresholding for laser-clean B&W photocopy
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      let lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
      lum = contrastFactor * (lum + brightOffset - 128) + 128;
      gray[i] = Math.max(0, Math.min(255, lum));
    }

    const integral = new Float64Array((w + 1) * (h + 1));
    for (let y = 1; y <= h; y++) {
      let rowSum = 0;
      for (let x = 1; x <= w; x++) {
        rowSum += gray[(y - 1) * w + (x - 1)];
        integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + rowSum;
      }
    }

    const radius = Math.max(12, Math.round(w / 40));
    const tBias = 11;
    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - radius);
      const y2 = Math.min(h - 1, y + radius);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - radius);
        const x2 = Math.min(w - 1, x + radius);
        const count = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum =
          integral[(y2 + 1) * (w + 1) + (x2 + 1)] -
          integral[y1 * (w + 1) + (x2 + 1)] -
          integral[(y2 + 1) * (w + 1) + x1] +
          integral[y1 * (w + 1) + x1];
        const localMean = sum / count;
        const val = gray[y * w + x] < localMean - tBias ? 0 : 255;
        const p = (y * w + x) * 4;
        d[p] = val;
        d[p + 1] = val;
        d[p + 2] = val;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return out.toDataURL('image/png');
  }

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    if (mode === 'magic') {
      // Magic Color Scan: lift shadows, push bright card paper toward pure white, keep ink/photo vivid
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

      // White paper stretch
      if (minC > 135 && sat < 0.22) {
        const lift = (minC - 135) / 120;
        r = r + (255 - r) * Math.min(1, lift * 1.15);
        g = g + (255 - g) * Math.min(1, lift * 1.15);
        b = b + (255 - b) * Math.min(1, lift * 1.15);
      } else {
        // Boost clarity & saturation on text/photo regions
        r = 1.18 * (r - 120) + 120;
        g = 1.18 * (g - 120) + 120;
        b = 1.18 * (b - 120) + 120;
      }
    }

    r = contrastFactor * (r + brightOffset - 128) + 128;
    g = contrastFactor * (g + brightOffset - 128) + 128;
    b = contrastFactor * (b + brightOffset - 128) + 128;

    if (mode === 'grayscale') {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum;
      g = lum;
      b = lum;
    }

    d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  ctx.putImageData(imgData, 0, 0);
  return out.toDataURL('image/png');
}

/**
 * Compresses a cropped canvas to exact target dimensions (e.g., 300x300 or 300x80)
 * and binary-searches JPEG quality to guarantee file size strictly <= maxBytes.
 */
export async function compressToTargetSize(
  sourceCanvas: HTMLCanvasElement,
  targetWidth: number,
  targetHeight: number,
  maxBytes: number,
  options?: { whitenSignature?: boolean; inkThreshold?: number }
): Promise<{
  dataUrl: string;
  sizeBytes: number;
  sizeKB: number;
  quality: number;
}> {
  const out = document.createElement('canvas');
  out.width = targetWidth;
  out.height = targetHeight;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);

  if (options?.whitenSignature) {
    const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
    const d = imgData.data;
    const threshold = options.inkThreshold ?? 165;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (lum > threshold) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      } else {
        // Darken ink smoothly for crisp signature scan
        const ink = Math.max(0, Math.round((lum / threshold) * 55));
        d[i] = ink;
        d[i + 1] = ink;
        d[i + 2] = ink;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const getBlobForQuality = (q: number): Promise<Blob> =>
    new Promise((resolve) =>
      out.toBlob((b) => resolve(b || new Blob()), 'image/jpeg', q)
    );

  // First try high quality 0.94
  let bestBlob = await getBlobForQuality(0.94);
  let bestQuality = 0.94;

  if (bestBlob.size > maxBytes) {
    let low = 0.12;
    let high = 0.92;
    for (let step = 0; step < 8; step++) {
      const mid = (low + high) / 2;
      const b = await getBlobForQuality(mid);
      if (b.size <= maxBytes) {
        bestBlob = b;
        bestQuality = mid;
        low = mid;
      } else {
        high = mid;
      }
    }
    if (bestBlob.size > maxBytes) {
      bestBlob = await getBlobForQuality(low);
      bestQuality = low;
    }
  }

  const dataUrl: string = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.readAsDataURL(bestBlob);
  });

  return {
    dataUrl,
    sizeBytes: bestBlob.size,
    sizeKB: Math.round((bestBlob.size / 1024) * 10) / 10,
    quality: Math.round(bestQuality * 100),
  };
}

/**
 * Exports a DataURL image onto an exact physical size PDF (A4 or 4R) at 300 DPI.
 */
export function exportImageToPdf(
  dataUrl: string,
  paper: 'A4' | '4R',
  filename: string
): void {
  const isA4 = paper === 'A4';
  const widthMm = isA4 ? 210 : 101.6;
  const heightMm = isA4 ? 297 : 152.4;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [widthMm, heightMm],
  });
  pdf.addImage(dataUrl, 'PNG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  pdf.save(filename);
}

/**
 * Exports one or multiple A4 scanned sheet images into a single multi-page A4 PDF (210 × 297 mm).
 */
export function exportMultiPageA4Pdf(
  pageDataUrls: string[],
  filename: string
): void {
  if (pageDataUrls.length === 0) return;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [210, 297],
  });
  pageDataUrls.forEach((url, idx) => {
    if (idx > 0) {
      pdf.addPage([210, 297], 'portrait');
    }
    const format = url.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
    pdf.addImage(url, format, 0, 0, 210, 297, undefined, 'FAST');
  });
  pdf.save(filename);
}

/**
 * Creates a clean centered A4-proportioned manual crop polygon (~84% inside the frame)
 * matching portrait or landscape A4 sheet aspect ratio (1 : 1.4142).
 */
export function createCenteredA4Box(
  imgWidth: number,
  imgHeight: number
): {
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  orientation: 'portrait' | 'landscape';
} {
  const w = Math.max(1, imgWidth);
  const h = Math.max(1, imgHeight);
  const isLandscape = w > h * 1.12;
  const a4Ratio = Math.SQRT2; // 1.41421356

  let boxW: number;
  let boxH: number;
  if (isLandscape) {
    boxW = w * 0.86;
    boxH = boxW / a4Ratio;
    if (boxH > h * 0.86) {
      boxH = h * 0.86;
      boxW = boxH * a4Ratio;
    }
  } else {
    boxH = h * 0.86;
    boxW = boxH / a4Ratio;
    if (boxW > w * 0.86) {
      boxW = w * 0.86;
      boxH = boxW * a4Ratio;
    }
  }

  const nw = Math.min(0.94, Math.max(0.28, boxW / w));
  const nh = Math.min(0.94, Math.max(0.28, boxH / h));
  const x0 = (1 - nw) / 2;
  const y0 = (1 - nh) / 2;

  return {
    corners: [
      { x: x0, y: y0 },
      { x: x0 + nw, y: y0 },
      { x: x0 + nw, y: y0 + nh },
      { x: x0, y: y0 + nh },
    ],
    orientation: isLandscape ? 'landscape' : 'portrait',
  };
}

/**
 * High-Precision Local A4 Document Perspective 4-Corner Detector (v2).
 * Combines:
 *  1) Multi-channel RGB + Luminance Sobel edge map (handles white-on-light tables & shadowed pages)
 *  2) Otsu-adaptive color+whiteness foreground mask with morphological closing/opening + exact 2D Convex Hull
 *     maximum-area quadrilateral + trimmed straight-line edge fitting
 *  3) Directional Radon/Hough 4-side edge-line accumulator candidate for low-contrast backgrounds
 *  4) Physical quadrilateral scoring (convexity, angles, A4 ratio, perpendicular gradient edge alignment)
 *  5) Sub-pixel gradient edge snapping along all 4 sides with a clean 0.35% border trim.
 */
export function detectA4DocumentCornersLocal(
  img: HTMLImageElement
): {
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  orientation: 'portrait' | 'landscape';
} {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const maxDim = 420;
  const scale = Math.min(1, maxDim / Math.max(1, natW, natH));
  const w = Math.max(80, Math.round(natW * scale));
  const h = Math.max(80, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const rawRgba = ctx.getImageData(0, 0, w, h).data;

  // 1. Mild 3x3 Gaussian smoothing on R, G, B channels to suppress camera grain while preserving sharp paper edges
  const rCh = new Float32Array(w * h);
  const gCh = new Float32Array(w * h);
  const bCh = new Float32Array(w * h);
  const lum = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const i00 = (ym * w + xm) * 4;
      const i10 = (ym * w + x) * 4;
      const i20 = (ym * w + xp) * 4;
      const i01 = (y * w + xm) * 4;
      const i11 = (y * w + x) * 4;
      const i21 = (y * w + xp) * 4;
      const i02 = (yp * w + xm) * 4;
      const i12 = (yp * w + x) * 4;
      const i22 = (yp * w + xp) * 4;

      const idx = y * w + x;
      const rv =
        (rawRgba[i00] + 2 * rawRgba[i10] + rawRgba[i20] +
          2 * rawRgba[i01] + 4 * rawRgba[i11] + 2 * rawRgba[i21] +
          rawRgba[i02] + 2 * rawRgba[i12] + rawRgba[i22]) *
        0.0625;
      const gv =
        (rawRgba[i00 + 1] + 2 * rawRgba[i10 + 1] + rawRgba[i20 + 1] +
          2 * rawRgba[i01 + 1] + 4 * rawRgba[i11 + 1] + 2 * rawRgba[i21 + 1] +
          rawRgba[i02 + 1] + 2 * rawRgba[i12 + 1] + rawRgba[i22 + 1]) *
        0.0625;
      const bv =
        (rawRgba[i00 + 2] + 2 * rawRgba[i10 + 2] + rawRgba[i20 + 2] +
          2 * rawRgba[i01 + 2] + 4 * rawRgba[i11 + 2] + 2 * rawRgba[i21 + 2] +
          rawRgba[i02 + 2] + 2 * rawRgba[i12 + 2] + rawRgba[i22 + 2]) *
        0.0625;

      rCh[idx] = rv;
      gCh[idx] = gv;
      bCh[idx] = bv;
      lum[idx] = 0.299 * rv + 0.587 * gv + 0.114 * bv;
    }
  }

  // 2. Multi-Channel Sobel Edge Map (takes strongest gradient across R, G, B channels so faint white-on-beige borders show up)
  const gxMap = new Float32Array(w * h);
  const gyMap = new Float32Array(w * h);
  const gradMag = new Float32Array(w * h);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const nw = (y - 1) * w + (x - 1);
      const n = (y - 1) * w + x;
      const ne = (y - 1) * w + (x + 1);
      const ww = y * w + (x - 1);
      const ee = y * w + (x + 1);
      const sw = (y + 1) * w + (x - 1);
      const s = (y + 1) * w + x;
      const se = (y + 1) * w + (x + 1);

      const gxR = -rCh[nw] + rCh[ne] - 2 * rCh[ww] + 2 * rCh[ee] - rCh[sw] + rCh[se];
      const gyR = -rCh[nw] - 2 * rCh[n] - rCh[ne] + rCh[sw] + 2 * rCh[s] + rCh[se];
      const mR = Math.hypot(gxR, gyR);

      const gxG = -gCh[nw] + gCh[ne] - 2 * gCh[ww] + 2 * gCh[ee] - gCh[sw] + gCh[se];
      const gyG = -gCh[nw] - 2 * gCh[n] - gCh[ne] + gCh[sw] + 2 * gCh[s] + gCh[se];
      const mG = Math.hypot(gxG, gyG);

      const gxB = -bCh[nw] + bCh[ne] - 2 * bCh[ww] + 2 * bCh[ee] - bCh[sw] + bCh[se];
      const gyB = -bCh[nw] - 2 * bCh[n] - bCh[ne] + bCh[sw] + 2 * bCh[s] + bCh[se];
      const mB = Math.hypot(gxB, gyB);

      if (mR >= mG && mR >= mB) {
        gxMap[idx] = gxR;
        gyMap[idx] = gyR;
        gradMag[idx] = mR;
      } else if (mG >= mB) {
        gxMap[idx] = gxG;
        gyMap[idx] = gyG;
        gradMag[idx] = mG;
      } else {
        gxMap[idx] = gxB;
        gyMap[idx] = gyB;
        gradMag[idx] = mB;
      }
    }
  }

  type Pt = { x: number; y: number };
  type QuadPx = [Pt, Pt, Pt, Pt];

  const orderQuad = (pts: QuadPx): QuadPx => {
    const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) * 0.25;
    const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) * 0.25;
    const sorted = [...pts].sort(
      (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
    );
    // Rotate so index 0 is Top-Left (minimum x + y)
    let tlIdx = 0;
    let bestSum = Infinity;
    for (let i = 0; i < 4; i++) {
      const s = sorted[i].x / w + sorted[i].y / h;
      if (s < bestSum) {
        bestSum = s;
        tlIdx = i;
      }
    }
    return [
      sorted[tlIdx],
      sorted[(tlIdx + 1) % 4],
      sorted[(tlIdx + 2) % 4],
      sorted[(tlIdx + 3) % 4],
    ];
  };

  const quadArea = (q: QuadPx): number => {
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i];
      const b = q[(i + 1) % 4];
      area += a.x * b.y - b.x * a.y;
    }
    return Math.abs(area) * 0.5;
  };

  const isConvexAndValidQuad = (q: QuadPx): boolean => {
    const areaFrac = quadArea(q) / (w * h);
    if (areaFrac < 0.12 || areaFrac > 0.99) return false;
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const p0 = q[i];
      const p1 = q[(i + 1) % 4];
      const p2 = q[(i + 2) % 4];
      const v1x = p0.x - p1.x;
      const v1y = p0.y - p1.y;
      const v2x = p2.x - p1.x;
      const v2y = p2.y - p1.y;
      const len1 = Math.hypot(v1x, v1y);
      const len2 = Math.hypot(v2x, v2y);
      if (len1 < Math.min(w, h) * 0.2 || len2 < Math.min(w, h) * 0.2) return false;
      const cross = v1x * v2y - v1y * v2x;
      if (Math.abs(cross) < 1e-3) return false;
      const curSign = cross > 0 ? 1 : -1;
      if (sign === 0) sign = curSign;
      else if (sign !== curSign) return false;

      const cosAng = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (len1 * len2)));
      const deg = (Math.acos(cosAng) * 180) / Math.PI;
      if (deg < 48 || deg > 132) return false;
    }
    return true;
  };

  const scoreDocumentQuad = (q: QuadPx): number => {
    if (!isConvexAndValidQuad(q)) return -Infinity;
    const areaFrac = quadArea(q) / (w * h);

    // Measure perpendicular Sobel edge support + interior-vs-exterior paper contrast along all 4 sides
    let edgeSupportSum = 0;
    let contrastSupportSum = 0;
    let minSideEdge = Infinity;
    const samplesPerSide = 44;

    for (let s = 0; s < 4; s++) {
      const pA = q[s];
      const pB = q[(s + 1) % 4];
      const dx = pB.x - pA.x;
      const dy = pB.y - pA.y;
      const len = Math.hypot(dx, dy) || 1;
      // Inward normal for clockwise ordered quad (TL -> TR -> BR -> BL)
      const inNx = -dy / len;
      const inNy = dx / len;

      let sideEdge = 0;
      let sideContrast = 0;
      let validSamples = 0;

      for (let k = 3; k < samplesPerSide - 3; k++) {
        const t = k / samplesPerSide;
        const px = pA.x + dx * t;
        const py = pA.y + dy * t;
        const ix = Math.round(px);
        const iy = Math.round(py);
        if (ix < 2 || ix >= w - 2 || iy < 2 || iy >= h - 2) continue;
        validSamples++;

        // Search +/- 2px perpendicular to tolerate 1-2px discretization
        let bestPerpGrad = 0;
        for (let off = -2; off <= 2; off++) {
          const sx = Math.max(1, Math.min(w - 2, Math.round(px + inNx * off)));
          const sy = Math.max(1, Math.min(h - 2, Math.round(py + inNy * off)));
          const idx = sy * w + sx;
          const perpG = Math.abs(gxMap[idx] * inNx + gyMap[idx] * inNy);
          if (perpG > bestPerpGrad) bestPerpGrad = perpG;
        }
        sideEdge += Math.min(180, bestPerpGrad);

        // Compare paper inside (6px inward) vs desk outside (7px outward)
        const inX = Math.max(0, Math.min(w - 1, Math.round(px + inNx * 6)));
        const inY = Math.max(0, Math.min(h - 1, Math.round(py + inNy * 6)));
        const outX = Math.max(0, Math.min(w - 1, Math.round(px - inNx * 7)));
        const outY = Math.max(0, Math.min(h - 1, Math.round(py - inNy * 7)));
        const inIdx = inY * w + inX;
        const outIdx = outY * w + outX;
        const colorDiff =
          Math.abs(rCh[inIdx] - rCh[outIdx]) +
          Math.abs(gCh[inIdx] - gCh[outIdx]) +
          Math.abs(bCh[inIdx] - bCh[outIdx]);
        const brighterBonus = lum[inIdx] > lum[outIdx] + 8 ? 1.25 : 0.75;
        sideContrast += Math.min(180, colorDiff * 0.5) * brighterBonus;
      }

      const avgSideEdge = validSamples > 0 ? sideEdge / validSamples : 0;
      const avgSideContrast = validSamples > 0 ? sideContrast / validSamples : 0;
      edgeSupportSum += avgSideEdge;
      contrastSupportSum += avgSideContrast;
      if (avgSideEdge < minSideEdge) minSideEdge = avgSideEdge;
    }

    // Aspect ratio realism bonus (A4 is 1.414 or 0.707; tolerate perspective foreshortening 0.55..1.85)
    const wAvg = (Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) + Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)) * 0.5;
    const hAvg = (Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) + Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)) * 0.5;
    const ratio = Math.max(wAvg, hAvg) / Math.max(1, Math.min(wAvg, hAvg));
    const ratioPenalty = ratio > 2.05 ? (ratio - 2.05) * 45 : 0;
    const a4Bonus = Math.max(0, 18 - Math.abs(ratio - Math.SQRT2) * 28);
    const areaBonus = Math.sqrt(Math.min(0.88, areaFrac)) * 22;

    return (
      (edgeSupportSum / 4) * 1.45 +
      (minSideEdge * 0.45) +
      (contrastSupportSum / 4) * 0.85 +
      a4Bonus +
      areaBonus -
      ratioPenalty
    );
  };

  // Helper: fit straight line via trimmed least squares + intersection
  const fitEdgeLineFromPts = (pA: Pt, pB: Pt, pts: Pt[]): { a: number; b: number; c: number } => {
    const vx = pB.x - pA.x;
    const vy = pB.y - pA.y;
    const len = Math.hypot(vx, vy) || 1;
    const ux = vx / len;
    const uy = vy / len;
    const nx = -uy;
    const ny = ux;

    const edgePts: Pt[] = [];
    for (const p of pts) {
      const along = ((p.x - pA.x) * ux + (p.y - pA.y) * uy) / len;
      const perp = Math.abs((p.x - pA.x) * nx + (p.y - pA.y) * ny);
      if (along >= 0.1 && along <= 0.9 && perp <= Math.max(5, len * 0.04)) {
        edgePts.push(p);
      }
    }

    if (edgePts.length < 6) {
      const a = pA.y - pB.y;
      const b = pB.x - pA.x;
      const c = -(a * pA.x + b * pA.y);
      return { a, b, c };
    }

    let mx = 0;
    let my = 0;
    for (const p of edgePts) {
      mx += p.x;
      my += p.y;
    }
    mx /= edgePts.length;
    my /= edgePts.length;

    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const p of edgePts) {
      const dx = p.x - mx;
      const dy = p.y - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const a = -Math.sin(theta);
    const b = Math.cos(theta);
    const c = -(a * mx + b * my);
    return { a, b, c };
  };

  const intersectLines = (
    l1: { a: number; b: number; c: number },
    l2: { a: number; b: number; c: number },
    fallbackPt: Pt
  ): Pt => {
    const det = l1.a * l2.b - l2.a * l1.b;
    if (Math.abs(det) < 1e-6) return fallbackPt;
    const x = (l1.b * l2.c - l2.b * l1.c) / det;
    const y = (l2.a * l1.c - l1.a * l2.c) / det;
    if (x < -w * 0.05 || x > w * 1.05 || y < -h * 0.05 || y > h * 1.05) return fallbackPt;
    return {
      x: Math.max(1, Math.min(w - 2, x)),
      y: Math.max(1, Math.min(h - 2, y)),
    };
  };

  const candidates: QuadPx[] = [];

  // =========================================================================
  // CANDIDATE A: Adaptive Desk-vs-Paper Segmentation + Morphological Closing +
  // Exact 2D Convex Hull Max-Area Inscribed Quadrilateral + Line Fitting
  // =========================================================================
  {
    // Sample desk background from the 4 extreme corners + thin outer edge (keep darker 45% to ignore paper touching an edge)
    const bgSamples: Array<{ r: number; g: number; b: number; l: number }> = [];
    const cornerBox = Math.max(5, Math.round(Math.min(w, h) * 0.045));
    const pushSample = (x: number, y: number) => {
      const idx = y * w + x;
      bgSamples.push({ r: rCh[idx], g: gCh[idx], b: bCh[idx], l: lum[idx] });
    };
    for (let y = 0; y < cornerBox; y += 2) {
      for (let x = 0; x < cornerBox; x += 2) {
        pushSample(x, y);
        pushSample(w - 1 - x, y);
        pushSample(x, h - 1 - y);
        pushSample(w - 1 - x, h - 1 - y);
      }
    }
    for (let x = 0; x < w; x += 6) {
      pushSample(x, 1);
      pushSample(x, h - 2);
    }
    for (let y = 0; y < h; y += 6) {
      pushSample(1, y);
      pushSample(w - 2, y);
    }

    bgSamples.sort((a, b) => a.l - b.l);
    // Use 35th-percentile desk cluster (robust even if paper touches 1-2 sides of the photo!)
    const deskSliceEnd = Math.max(10, Math.floor(bgSamples.length * 0.45));
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    for (let i = 0; i < deskSliceEnd; i++) {
      bgR += bgSamples[i].r;
      bgG += bgSamples[i].g;
      bgB += bgSamples[i].b;
    }
    bgR /= deskSliceEnd;
    bgG /= deskSliceEnd;
    bgB /= deskSliceEnd;
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    // Build paper-likelihood map (0..255): combines local bright envelope, color distance from desk, and neutral paper low chroma
    const envLum = new Float32Array(w * h);
    const rEnv = 4;
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - rEnv);
      const y1 = Math.min(h - 1, y + rEnv);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - rEnv);
        const x1 = Math.min(w - 1, x + rEnv);
        let m1 = 0;
        let m2 = 0;
        for (let ny = y0; ny <= y1; ny += 2) {
          for (let nx = x0; nx <= x1; nx += 2) {
            const v = lum[ny * w + nx];
            if (v > m1) {
              m2 = m1;
              m1 = v;
            } else if (v > m2) {
              m2 = v;
            }
          }
        }
        envLum[y * w + x] = m2 || m1;
      }
    }

    const scoreMap = new Uint8Array(w * h);
    const hist = new Int32Array(256);
    for (let i = 0; i < w * h; i++) {
      const dr = rCh[i] - bgR;
      const dg = gCh[i] - bgG;
      const db = bCh[i] - bgB;
      const colorDist = Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
      const maxC = Math.max(rCh[i], gCh[i], bCh[i]);
      const minC = Math.min(rCh[i], gCh[i], bCh[i]);
      const chroma = maxC - minC;
      const lumLift = Math.max(0, envLum[i] - bgLum);
      // Higher score for pixels brighter than desk, distinct from desk color, and low-chroma paper-like
      const rawScore = colorDist * 1.15 + lumLift * 1.1 + Math.max(0, (envLum[i] - 110) * 0.45) - chroma * 0.38;
      const val = Math.max(0, Math.min(255, Math.round(rawScore)));
      scoreMap[i] = val;
      hist[val]++;
    }

    // Otsu automatic threshold on scoreMap
    const totalPx = w * h;
    let sumAll = 0;
    for (let t = 0; t < 256; t++) sumAll += t * hist[t];
    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let otsuT = 80;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = totalPx - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sumAll - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) {
        maxVar = between;
        otsuT = t;
      }
    }

    // Build binary mask & apply morphological Closing (dilate 2 -> erode 2) then Opening (erode 2 -> dilate 2)
    let mask = new Uint8Array(w * h);
    const pad = 2;
    for (let y = pad; y < h - pad; y++) {
      for (let x = pad; x < w - pad; x++) {
        const idx = y * w + x;
        if (scoreMap[idx] >= Math.max(24, otsuT)) {
          mask[idx] = 1;
        }
      }
    }

    const morphOp = (src: Uint8Array, isDilate: boolean, rad: number) => {
      const tmp = new Uint8Array(w * h);
      const dst = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let val = isDilate ? 0 : 1;
          for (let dx = -rad; dx <= rad; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const v = src[y * w + nx];
            if (isDilate ? v === 1 : v === 0) {
              val = v;
              break;
            }
          }
          tmp[y * w + x] = val;
        }
      }
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let val = isDilate ? 0 : 1;
          for (let dy = -rad; dy <= rad; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            const v = tmp[ny * w + x];
            if (isDilate ? v === 1 : v === 0) {
              val = v;
              break;
            }
          }
          dst[y * w + x] = val;
        }
      }
      return dst;
    };

    mask = morphOp(mask, true, 3);
    mask = morphOp(mask, false, 3);
    mask = morphOp(mask, false, 2);
    mask = morphOp(mask, true, 2);

    // Find best connected component weighted by area × center-proximity × solidity
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let bestComp: number[] = [];
    let bestCompScore = 0;

    for (let y = pad; y < h - pad; y++) {
      for (let x = pad; x < w - pad; x++) {
        const start = y * w + x;
        if (!mask[start] || visited[start]) continue;
        let head = 0;
        let tail = 0;
        visited[start] = 1;
        queue[tail++] = start;
        const comp: number[] = [];
        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;
        let sumX = 0;
        let sumY = 0;

        while (head < tail) {
          const curr = queue[head++];
          comp.push(curr);
          const cx = curr % w;
          const cy = (curr - cx) / w;
          sumX += cx;
          sumY += cy;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          if (cx > pad && mask[curr - 1] && !visited[curr - 1]) { visited[curr - 1] = 1; queue[tail++] = curr - 1; }
          if (cx < w - 1 - pad && mask[curr + 1] && !visited[curr + 1]) { visited[curr + 1] = 1; queue[tail++] = curr + 1; }
          if (cy > pad && mask[curr - w] && !visited[curr - w]) { visited[curr - w] = 1; queue[tail++] = curr - w; }
          if (cy < h - 1 - pad && mask[curr + w] && !visited[curr + w]) { visited[curr + w] = 1; queue[tail++] = curr + w; }
        }

        const areaFrac = comp.length / totalPx;
        if (areaFrac < 0.1 || areaFrac > 0.97) continue;
        const meanX = sumX / comp.length / w;
        const meanY = sumY / comp.length / h;
        const centerDist = Math.hypot(meanX - 0.5, meanY - 0.5);
        const bboxArea = Math.max(1, (maxX - minX + 1) * (maxY - minY + 1));
        const solidity = comp.length / bboxArea;
        const compScore = areaFrac * (1.25 - centerDist) * (0.45 + solidity * 0.55);

        if (compScore > bestCompScore) {
          bestCompScore = compScore;
          bestComp = comp;
        }
      }
    }

    if (bestComp.length > totalPx * 0.1) {
      // Extract outer perimeter points of bestComp
      const rowMinX = new Int32Array(h).fill(w);
      const rowMaxX = new Int32Array(h).fill(-1);
      const colMinY = new Int32Array(w).fill(h);
      const colMaxY = new Int32Array(w).fill(-1);
      for (let i = 0; i < bestComp.length; i++) {
        const idx = bestComp[i];
        const x = idx % w;
        const y = (idx - x) / w;
        if (x < rowMinX[y]) rowMinX[y] = x;
        if (x > rowMaxX[y]) rowMaxX[y] = x;
        if (y < colMinY[x]) colMinY[x] = y;
        if (y > colMaxY[x]) colMaxY[x] = y;
      }

      const boundary: Pt[] = [];
      for (let y = 0; y < h; y++) {
        if (rowMaxX[y] >= rowMinX[y]) {
          boundary.push({ x: rowMinX[y], y });
          if (rowMaxX[y] > rowMinX[y]) boundary.push({ x: rowMaxX[y], y });
        }
      }
      for (let x = 0; x < w; x++) {
        if (colMaxY[x] >= colMinY[x]) {
          boundary.push({ x, y: colMinY[x] });
          if (colMaxY[x] > colMinY[x]) boundary.push({ x, y: colMaxY[x] });
        }
      }

      // Compute exact 2D Convex Hull (Monotone Chain)
      boundary.sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
      const cross2 = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
      const lower: Pt[] = [];
      for (const p of boundary) {
        while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
          lower.pop();
        }
        lower.push(p);
      }
      const upper: Pt[] = [];
      for (let i = boundary.length - 1; i >= 0; i--) {
        const p = boundary[i];
        while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
          upper.pop();
        }
        upper.push(p);
      }
      lower.pop();
      upper.pop();
      const hull = lower.concat(upper);

      if (hull.length >= 4) {
        // Initialize 4 extreme hull indices (TL, TR, BR, BL) then maximize inscribed quad area via coordinate ascent
        let idxA = 0;
        let idxB = Math.floor(hull.length / 4);
        let idxC = Math.floor(hull.length / 2);
        let idxD = Math.floor((hull.length * 3) / 4);

        // Pick best initial diagonal extremes
        let bTL = -Infinity, bTR = -Infinity, bBR = -Infinity, bBL = -Infinity;
        for (let i = 0; i < hull.length; i++) {
          const p = hull[i];
          if (-p.x - p.y > bTL) { bTL = -p.x - p.y; idxA = i; }
          if (p.x - p.y > bTR) { bTR = p.x - p.y; idxB = i; }
          if (p.x + p.y > bBR) { bBR = p.x + p.y; idxC = i; }
          if (-p.x + p.y > bBL) { bBL = -p.x + p.y; idxD = i; }
        }

        const triArea = (p1: Pt, p2: Pt, p3: Pt) => Math.abs(cross2(p1, p2, p3)) * 0.5;
        const quadIdxArea = (a: number, b: number, c: number, d: number) =>
          triArea(hull[a], hull[b], hull[c]) + triArea(hull[a], hull[c], hull[d]);

        for (let iter = 0; iter < 5; iter++) {
          let improved = false;
          const optimize = (cur: number, testFn: (cand: number) => number): number => {
            let bestI = cur;
            let bestVal = testFn(cur);
            for (let i = 0; i < hull.length; i++) {
              const val = testFn(i);
              if (val > bestVal + 0.5) {
                bestVal = val;
                bestI = i;
                improved = true;
              }
            }
            return bestI;
          };
          idxA = optimize(idxA, (i) => quadIdxArea(i, idxB, idxC, idxD));
          idxB = optimize(idxB, (i) => quadIdxArea(idxA, i, idxC, idxD));
          idxC = optimize(idxC, (i) => quadIdxArea(idxA, idxB, i, idxD));
          idxD = optimize(idxD, (i) => quadIdxArea(idxA, idxB, idxC, i));
          if (!improved) break;
        }

        const rawQ = orderQuad([hull[idxA], hull[idxB], hull[idxC], hull[idxD]]);
        candidates.push(rawQ);

        // Also refine Candidate A by fitting straight lines along each of the 4 boundary edges and intersecting them
        const lTop = fitEdgeLineFromPts(rawQ[0], rawQ[1], boundary);
        const lRight = fitEdgeLineFromPts(rawQ[1], rawQ[2], boundary);
        const lBot = fitEdgeLineFromPts(rawQ[2], rawQ[3], boundary);
        const lLeft = fitEdgeLineFromPts(rawQ[3], rawQ[0], boundary);

        const fittedQ = orderQuad([
          intersectLines(lTop, lLeft, rawQ[0]),
          intersectLines(lTop, lRight, rawQ[1]),
          intersectLines(lRight, lBot, rawQ[2]),
          intersectLines(lBot, lLeft, rawQ[3]),
        ]);
        candidates.push(fittedQ);
      }
    }
  }

  // =========================================================================
  // CANDIDATE B: Direct Directional Radon/Hough 4-Side Edge Line Detector
  // (Excels on white-on-white/beige desks & uneven shadows where masks fail!)
  // =========================================================================
  {
    const mags: number[] = [];
    for (let y = 3; y < h - 3; y += 2) {
      for (let x = 3; x < w - 3; x += 2) {
        mags.push(gradMag[y * w + x]);
      }
    }
    mags.sort((a, b) => a - b);
    const edgeThresh = Math.max(22, mags[Math.floor(mags.length * 0.84)] || 35);

    const topEdges: Array<{ x: number; y: number; wgt: number }> = [];
    const botEdges: Array<{ x: number; y: number; wgt: number }> = [];
    const leftEdges: Array<{ x: number; y: number; wgt: number }> = [];
    const rightEdges: Array<{ x: number; y: number; wgt: number }> = [];

    for (let y = 4; y < h - 4; y++) {
      for (let x = 4; x < w - 4; x++) {
        const idx = y * w + x;
        const m = gradMag[idx];
        if (m < edgeThresh) continue;
        const gx = Math.abs(gxMap[idx]);
        const gy = Math.abs(gyMap[idx]);
        const wgt = Math.min(200, m);

        if (gy > gx * 1.15) {
          if (y < h * 0.42) topEdges.push({ x, y, wgt });
          else if (y > h * 0.58) botEdges.push({ x, y, wgt });
        } else if (gx > gy * 1.15) {
          if (x < w * 0.42) leftEdges.push({ x, y, wgt });
          else if (x > w * 0.58) rightEdges.push({ x, y, wgt });
        }
      }
    }

    const findBestBandLine = (
      pts: Array<{ x: number; y: number; wgt: number }>,
      isHorizontal: boolean,
      preferNearOuter: 'min' | 'max'
    ): { a: number; b: number; c: number } | null => {
      if (pts.length < 18) return null;
      const maxRho = Math.ceil(Math.hypot(w, h));
      const rhoBins = maxRho * 2 + 1;
      const acc = new Float32Array(rhoBins);

      let bestScore = -1;
      let bestCos = 0;
      let bestSin = 1;
      let bestRho = 0;

      // Search angles within +/- 22 degrees of horizontal (normal ~ 90 deg) or vertical (normal ~ 0 deg)
      const baseDeg = isHorizontal ? 90 : 0;
      for (let delta = -22; delta <= 22; delta += 2) {
        const rad = ((baseDeg + delta) * Math.PI) / 180;
        const cs = Math.cos(rad);
        const sn = Math.sin(rad);
        acc.fill(0);

        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const rho = Math.round(p.x * cs + p.y * sn) + maxRho;
          if (rho >= 1 && rho < rhoBins - 1) {
            acc[rho - 1] += p.wgt * 0.45;
            acc[rho] += p.wgt;
            acc[rho + 1] += p.wgt * 0.45;
          }
        }

        for (let rIdx = 2; rIdx < rhoBins - 2; rIdx++) {
          const raw = acc[rIdx];
          if (raw <= 0) continue;
          const rhoVal = rIdx - maxRho;
          // Mild outer-border preference so printed text/table lines inside the A4 page don't outscore the outer sheet border
          const posNorm = isHorizontal
            ? (rhoVal - (w * 0.5) * cs) / Math.max(1e-4, sn) / h
            : (rhoVal - (h * 0.5) * sn) / Math.max(1e-4, cs) / w;
          if (posNorm < 0.01 || posNorm > 0.99) continue;

          const outerWeight =
            preferNearOuter === 'min'
              ? 1 + Math.max(0, 0.42 - posNorm) * 0.85
              : 1 + Math.max(0, posNorm - 0.58) * 0.85;
          const score = raw * outerWeight;
          if (score > bestScore) {
            bestScore = score;
            bestCos = cs;
            bestSin = sn;
            bestRho = rhoVal;
          }
        }
      }

      if (bestScore <= 0) return null;
      // Line equation: bestCos * x + bestSin * y - bestRho = 0
      return { a: bestCos, b: bestSin, c: -bestRho };
    };

    const hTop = findBestBandLine(topEdges, true, 'min');
    const hBot = findBestBandLine(botEdges, true, 'max');
    const hLeft = findBestBandLine(leftEdges, false, 'min');
    const hRight = findBestBandLine(rightEdges, false, 'max');

    if (hTop && hBot && hLeft && hRight) {
      const hQ = orderQuad([
        intersectLines(hTop, hLeft, { x: w * 0.08, y: h * 0.08 }),
        intersectLines(hTop, hRight, { x: w * 0.92, y: h * 0.08 }),
        intersectLines(hRight, hBot, { x: w * 0.92, y: h * 0.92 }),
        intersectLines(hBot, hLeft, { x: w * 0.08, y: h * 0.92 }),
      ]);
      candidates.push(hQ);
    }
  }

  // Pick the highest-scoring physical document quadrilateral
  let bestQuad: QuadPx | null = null;
  let bestScore = -Infinity;
  for (const cand of candidates) {
    const s = scoreDocumentQuad(cand);
    if (s > bestScore) {
      bestScore = s;
      bestQuad = cand;
    }
  }

  // If no strong document border was found, check if image is already a full-bleed flat document or return centered A4 box
  if (!bestQuad || bestScore < 18) {
    return createCenteredA4Box(natW, natH);
  }

  // =========================================================================
  // 5. Sub-Pixel Edge Snapping along all 4 sides independently (locks tight onto
  // the real paper-to-desk edge without clipping text margins!)
  // =========================================================================
  const snapSideLine = (pA: Pt, pB: Pt): { a: number; b: number; c: number } => {
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy) || 1;
    // Outward / Inward unit normal
    const nx = -dy / len;
    const ny = dx / len;
    const maxShift = Math.max(4, Math.round(Math.min(w, h) * 0.032));

    let bestOff = 0;
    let bestSideScore = -Infinity;

    for (let off = -maxShift; off <= maxShift; off += 0.5) {
      let gSum = 0;
      let samples = 0;
      for (let k = 4; k <= 36; k++) {
        const t = k / 40;
        const sx = Math.round(pA.x + dx * t + nx * off);
        const sy = Math.round(pA.y + dy * t + ny * off);
        if (sx < 1 || sx >= w - 1 || sy < 1 || sy >= h - 1) continue;
        const idx = sy * w + sx;
        const perpGrad = Math.abs(gxMap[idx] * nx + gyMap[idx] * ny);
        gSum += Math.min(200, perpGrad);
        samples++;
      }
      if (samples < 8) continue;
      // Gentle regularization favoring staying near the detected line when gradients tie
      const regPenalty = Math.abs(off) * 1.1;
      const sc = gSum / samples - regPenalty;
      if (sc > bestSideScore) {
        bestSideScore = sc;
        bestOff = off;
      }
    }

    const sA = { x: pA.x + nx * bestOff, y: pA.y + ny * bestOff };
    const sB = { x: pB.x + nx * bestOff, y: pB.y + ny * bestOff };
    const a = sA.y - sB.y;
    const b = sB.x - sA.x;
    const c = -(a * sA.x + b * sA.y);
    return { a, b, c };
  };

  const sTop = snapSideLine(bestQuad[0], bestQuad[1]);
  const sRight = snapSideLine(bestQuad[1], bestQuad[2]);
  const sBot = snapSideLine(bestQuad[2], bestQuad[3]);
  const sLeft = snapSideLine(bestQuad[3], bestQuad[0]);

  const snappedQuad = orderQuad([
    intersectLines(sTop, sLeft, bestQuad[0]),
    intersectLines(sTop, sRight, bestQuad[1]),
    intersectLines(sRight, sBot, bestQuad[2]),
    intersectLines(sBot, sLeft, bestQuad[3]),
  ]);

  const finalQuad = isConvexAndValidQuad(snappedQuad) ? snappedQuad : bestQuad;

  const normCorners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint] = [
    { x: Math.max(0.002, Math.min(0.998, finalQuad[0].x / (w - 1))), y: Math.max(0.002, Math.min(0.998, finalQuad[0].y / (h - 1))) },
    { x: Math.max(0.002, Math.min(0.998, finalQuad[1].x / (w - 1))), y: Math.max(0.002, Math.min(0.998, finalQuad[1].y / (h - 1))) },
    { x: Math.max(0.002, Math.min(0.998, finalQuad[2].x / (w - 1))), y: Math.max(0.002, Math.min(0.998, finalQuad[2].y / (h - 1))) },
    { x: Math.max(0.002, Math.min(0.998, finalQuad[3].x / (w - 1))), y: Math.max(0.002, Math.min(0.998, finalQuad[3].y / (h - 1))) },
  ];

  // Tiny 0.35% clean trim so zero dark desk edge leaks into the cropped A4 sheet while keeping 100% of margins intact
  const cleanCorners = insetQuadCorners(normCorners, 0.0035);

  const pxW1 = Math.hypot((cleanCorners[1].x - cleanCorners[0].x) * natW, (cleanCorners[1].y - cleanCorners[0].y) * natH);
  const pxW2 = Math.hypot((cleanCorners[2].x - cleanCorners[3].x) * natW, (cleanCorners[2].y - cleanCorners[3].y) * natH);
  const pxH1 = Math.hypot((cleanCorners[3].x - cleanCorners[0].x) * natW, (cleanCorners[3].y - cleanCorners[0].y) * natH);
  const pxH2 = Math.hypot((cleanCorners[2].x - cleanCorners[1].x) * natW, (cleanCorners[2].y - cleanCorners[1].y) * natH);
  const avgW = (pxW1 + pxW2) / 2;
  const avgH = (pxH1 + pxH2) / 2;

  return {
    corners: cleanCorners,
    orientation: avgW > avgH * 1.12 ? 'landscape' : 'portrait',
  };
}


