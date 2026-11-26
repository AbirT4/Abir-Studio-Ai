import { CornerPoint, EducationRow, NidOcrData } from '../types/studio';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function canvasToJpegDataUrl(
  canvas: HTMLCanvasElement,
  quality = 0.92
): string {
  // Composite onto white if canvas has transparency or send PNG for cutout
  return canvas.toDataURL('image/png');
}

export async function geminiPassportRetouch(params: {
  imageDataUrl: string;
  bgColorHex: string;
  bgColorName: string;
}): Promise<string> {
  const res = await postJson<{ imageDataUrl: string }>(
    '/api/gemini/passport-retouch',
    params
  );
  return res.imageDataUrl;
}

export async function geminiPassportDressChange(params: {
  imageDataUrl: string;
  dressStyle: 'navy_suit' | 'black_suit' | 'white_shirt' | 'panjabi' | 'female_blazer';
  bgColorHex: string;
  bgColorName: string;
}): Promise<string> {
  const res = await postJson<{ imageDataUrl: string }>(
    '/api/gemini/passport-dress',
    params
  );
  return res.imageDataUrl;
}

export interface GeminiIdCornersResult {
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  rotationNeeded: 0 | 90 | 180 | 270;
}

export async function geminiDetectIdCorners(
  imageDataUrl: string,
  imageWidth?: number,
  imageHeight?: number
): Promise<GeminiIdCornersResult> {
  const res = await postJson<{
    topLeft: { x: number; y: number };
    topRight: { x: number; y: number };
    bottomRight: { x: number; y: number };
    bottomLeft: { x: number; y: number };
    rotationNeeded: 0 | 90 | 180 | 270;
  }>('/api/gemini/id-corners', { imageDataUrl, imageWidth, imageHeight });

  const pts = [res.topLeft, res.topRight, res.bottomRight, res.bottomLeft];
  const scaleDiv = pts.some((p) => Number(p.x) > 1.5 || Number(p.y) > 1.5) ? 1000 : 1;

  const corners = pts.map((p) => ({
    x: Math.max(0.001, Math.min(0.999, Number(p.x) / scaleDiv)),
    y: Math.max(0.001, Math.min(0.999, Number(p.y) / scaleDiv)),
  })) as [CornerPoint, CornerPoint, CornerPoint, CornerPoint];

  const rawRot = Number(res.rotationNeeded);
  const rotationNeeded: 0 | 90 | 180 | 270 =
    rawRot === 90 || rawRot === 180 || rawRot === 270 ? rawRot : 0;

  return { corners, rotationNeeded };
}

export async function geminiRestoreIdDocument(
  imageDataUrl: string
): Promise<string> {
  const res = await postJson<{ imageDataUrl: string }>(
    '/api/gemini/id-restore',
    { imageDataUrl }
  );
  return res.imageDataUrl;
}

export async function geminiExtractNidOcr(params: {
  frontDataUrl?: string | null;
  backDataUrl?: string | null;
}): Promise<NidOcrData> {
  const res = await postJson<{ ocr: NidOcrData }>(
    '/api/gemini/nid-ocr',
    params
  );
  return res.ocr;
}

export async function geminiEnhanceCv(params: {
  fullName: string;
  educations: EducationRow[];
  experience: string;
  computerSkills: string;
  targetRole?: string;
}): Promise<{
  careerObjective: string;
  formattedComputerSkills: string;
  formattedLanguages: string;
}> {
  return postJson('/api/gemini/cv-enhance', params);
}

export async function geminiCleanSignature(
  imageDataUrl: string
): Promise<string> {
  const res = await postJson<{ imageDataUrl: string }>(
    '/api/gemini/signature-clean',
    { imageDataUrl }
  );
  return res.imageDataUrl;
}

