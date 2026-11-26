import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction =
  process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) {
    throw new Error('Invalid image data URL provided.');
  }
  return {
    mimeType: match[1] || 'image/jpeg',
    data: match[2],
  };
}

function extractImageDataUrl(response: any): string {
  const parts = response?.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType || 'image/png';
      return `data:${mime};base64,${part.inlineData.data}`;
    }
  }
  throw new Error('Gemini did not return an edited image in its response.');
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status || err?.code;
      const retryable = status === 429 || status === 503 || status === 500;
      if (!retryable || attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  throw lastErr;
}

function formatGeminiError(err: any, fallback: string): { status: number; message: string } {
  const status = Number(err?.status || err?.code) || 500;
  let rawMsg = typeof err?.message === 'string' ? err.message.trim() : '';

  if (rawMsg.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMsg);
      if (parsed?.error?.message) {
        rawMsg = String(parsed.error.message);
      }
    } catch {
      // keep rawMsg
    }
  }

  if (status === 403 || /PERMISSION_DENIED|free tier is not available/i.test(rawMsg)) {
    return {
      status: 403,
      message:
        rawMsg ||
        'Gemini API access requires an enabled project/API key in AI Studio Settings > Secrets or billing enabled for this project.',
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMsg)) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached. Please retry in a moment or connect a billing-enabled API key.',
    };
  }
  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(rawMsg)) {
    return {
      status: 400,
      message: 'GEMINI_API_KEY is invalid. Please update it in Settings > Secrets.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMsg || fallback,
  };
}

function canonicalizeCornerQuad1000(
  pts: Array<{ x: number; y: number }>
): [
  { x: number; y: number },
  { x: number; y: number },
  { x: number; y: number },
  { x: number; y: number },
] {
  const clamped = pts.map((p) => ({
    x: Math.max(0, Math.min(1000, p.x)),
    y: Math.max(0, Math.min(1000, p.y)),
  }));
  const cx = (clamped[0].x + clamped[1].x + clamped[2].x + clamped[3].x) / 4;
  const cy = (clamped[0].y + clamped[1].y + clamped[2].y + clamped[3].y) / 4;
  // Clockwise order in image coordinates (y increases downward)
  clamped.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  // Start at visual Top-Left (smallest x + y)
  let tlIdx = 0;
  for (let i = 1; i < 4; i++) {
    if (clamped[i].x + clamped[i].y < clamped[tlIdx].x + clamped[tlIdx].y) {
      tlIdx = i;
    }
  }
  return [
    clamped[tlIdx],
    clamped[(tlIdx + 1) % 4],
    clamped[(tlIdx + 2) % 4],
    clamped[(tlIdx + 3) % 4],
  ];
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // 1. AI Studio Background & Face Retouch (gemini-2.5-flash-image)
  app.post('/api/gemini/passport-retouch', async (req: Request, res: Response) => {
    try {
      const { imageDataUrl, bgColorHex, bgColorName } = req.body;
      const ai = getGeminiClient();
      const imagePart = { inlineData: parseDataUrl(imageDataUrl) };

      const prompt = `Edit this portrait photograph into a clean Bangladeshi studio passport photo. Strictly preserve the exact facial identity, facial structure, eyes, nose, mouth, skin tone, hair, and expression of the person without altering their features. Cleanly replace the entire background with a solid uniform ${bgColorName || 'Studio Blue'} (${bgColorHex || '#0052cc'}) studio backdrop. Apply balanced soft studio key lighting on the face, gently remove minor skin blemishes, and sharpen facial details naturally. Keep the subject centered and facing forward.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: { parts: [imagePart, { text: prompt }] },
        })
      );

      const editedUrl = extractImageDataUrl(response);
      res.json({ imageDataUrl: editedUrl });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Gemini passport retouch failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. AI Formal Dress Changer (gemini-2.5-flash-image)
  app.post('/api/gemini/passport-dress', async (req: Request, res: Response) => {
    try {
      const { imageDataUrl, dressStyle, bgColorHex, bgColorName } = req.body;
      const ai = getGeminiClient();
      const imagePart = { inlineData: parseDataUrl(imageDataUrl) };

      const dressMap: Record<string, string> = {
        navy_suit:
          "Men's tailored formal dark navy blue suit jacket, crisp white collared dress shirt, and neat striped silk tie",
        black_suit:
          "Men's tailored formal jet-black suit jacket, crisp white collared dress shirt, and classic dark formal tie",
        white_shirt:
          "Men's crisp formal full-sleeve white collared button-down dress shirt",
        panjabi:
          'Traditional Bangladeshi formal white cotton Panjabi with neat embroidered band collar',
        female_blazer:
          "Women's tailored formal dark navy blazer over a crisp white collared blouse",
      };

      const dressDesc = dressMap[dressStyle] || dressMap.navy_suit;
      const prompt = `Edit this portrait photograph so the person is wearing a ${dressDesc}. Strictly keep the original face, head position, hair, ears, neck angle, skin tone, facial features, and identity 100% unchanged and untouched. Maintain a clean solid uniform ${bgColorName || 'Studio Blue'} (${bgColorHex || '#0052cc'}) studio background with natural studio lighting.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: { parts: [imagePart, { text: prompt }] },
        })
      );

      const editedUrl = extractImageDataUrl(response);
      res.json({ imageDataUrl: editedUrl });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Gemini formal dress changer failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Gemini Vision ID Card Auto-Corner Detection & Orientation (gemini-2.5-flash + structured JSON)
  app.post('/api/gemini/id-corners', async (req: Request, res: Response) => {
    try {
      const { imageDataUrl, imageWidth, imageHeight } = req.body;
      const ai = getGeminiClient();
      const imagePart = { inlineData: parseDataUrl(imageDataUrl) };

      const pointSchema = {
        type: Type.OBJECT,
        properties: {
          x: {
            type: Type.NUMBER,
            description: 'Horizontal coordinate on a 0 to 1000 scale (0 = left edge, 1000 = right edge).',
          },
          y: {
            type: Type.NUMBER,
            description: 'Vertical coordinate on a 0 to 1000 scale (0 = top edge, 1000 = bottom edge).',
          },
        },
        required: ['x', 'y'],
      };

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              imagePart,
              {
                text: [
                  'You are a precision document scanner computer-vision engine specializing in Bangladesh National ID (NID) cards, Smart Cards, Driving Licenses, and standard CR80 ID cards.',
                  'Task: Detect the EXACT 4 corners of the INNER WHITE PHYSICAL ID CARD ITSELF (both Front and Back sides).',
                  'CRITICAL RULES:',
                  '1. STRICTLY IGNORE any transparent outer plastic lamination pouch/cover, glossy plastic overhang, sealed plastic rim, fingers, drop shadows, or table/desk/paper background surface.',
                  '2. Hug tightly onto the 4 straight outer edges of the white printed card body itself. Extrapolate the sharp geometric intersection across rounded CR80 corners so none of the card content or bottom border is cut off.',
                  '3. Use a 0 to 1000 normalized coordinate scale (x=0 left, x=1000 right, y=0 top, y=1000 bottom).',
                  '4. Return topLeft, topRight, bottomRight, bottomLeft ordered clockwise in IMAGE SPACE starting from the card corner nearest the top-left of the image.',
                  '5. Determine rotationNeeded (strictly one of 0, 90, 180, or 270 clockwise degrees) required so that the printed Bengali/English text and barcode on the card become upright horizontal landscape reading orientation (e.g., if the card is standing vertically rotated 90 degrees counterclockwise, rotationNeeded is 90; if rotated 90 degrees clockwise, rotationNeeded is 270; if upside down, 180; if already upright horizontal, 0).',
                ].join('\n'),
              },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                topLeft: pointSchema,
                topRight: pointSchema,
                bottomRight: pointSchema,
                bottomLeft: pointSchema,
                rotationNeeded: {
                  type: Type.INTEGER,
                  description:
                    'Clockwise rotation degrees needed to make the card upright horizontal landscape: 0, 90, 180, or 270.',
                },
              },
              required: [
                'topLeft',
                'topRight',
                'bottomRight',
                'bottomLeft',
                'rotationNeeded',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text || '{}').trim());
      const rawPoints = [
        parsed.topLeft,
        parsed.topRight,
        parsed.bottomRight,
        parsed.bottomLeft,
      ];
      if (
        rawPoints.some(
          (p) => !p || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))
        )
      ) {
        throw new Error('Gemini did not return 4 valid corner coordinates.');
      }

      // Support 0..1000 scale (expected) and gracefully scale 0..1 if ever returned
      const rawCoords = rawPoints.map((p) => ({ x: Number(p.x), y: Number(p.y) }));
      const looksNormalized01 = rawCoords.every(
        (p) => p.x >= 0 && p.x <= 1.05 && p.y >= 0 && p.y <= 1.05
      );
      const pts1000 = looksNormalized01
        ? rawCoords.map((p) => ({ x: p.x * 1000, y: p.y * 1000 }))
        : rawCoords;

      const [topLeft, topRight, bottomRight, bottomLeft] =
        canonicalizeCornerQuad1000(pts1000);

      // Verify quad is non-degenerate (> 2% image area)
      const area1000 =
        0.5 *
        Math.abs(
          topLeft.x * topRight.y - topRight.x * topLeft.y +
            topRight.x * bottomRight.y - bottomRight.x * topRight.y +
            bottomRight.x * bottomLeft.y - bottomLeft.x * bottomRight.y +
            bottomLeft.x * topLeft.y - topLeft.x * bottomLeft.y
        );
      if (area1000 < 20000) {
        throw new Error('Detected card quad area was too small. Please adjust corners manually.');
      }

      // Normalize rotationNeeded to 0 | 90 | 180 | 270 and verify against physical card aspect
      const rawRot = Number(parsed.rotationNeeded);
      let rotationNeeded: 0 | 90 | 180 | 270 =
        rawRot === 90 || rawRot === 180 || rawRot === 270 ? rawRot : 0;

      const iw = Number(imageWidth) > 0 ? Number(imageWidth) : 1000;
      const ih = Number(imageHeight) > 0 ? Number(imageHeight) : 1000;
      const pxPts = [topLeft, topRight, bottomRight, bottomLeft].map((p) => ({
        x: (p.x / 1000) * iw,
        y: (p.y / 1000) * ih,
      }));
      const avgW =
        (Math.hypot(pxPts[1].x - pxPts[0].x, pxPts[1].y - pxPts[0].y) +
          Math.hypot(pxPts[2].x - pxPts[3].x, pxPts[2].y - pxPts[3].y)) *
        0.5;
      const avgH =
        (Math.hypot(pxPts[3].x - pxPts[0].x, pxPts[3].y - pxPts[0].y) +
          Math.hypot(pxPts[2].x - pxPts[1].x, pxPts[2].y - pxPts[1].y)) *
        0.5;

      // Keep rotation consistent with actual card aspect in image space so vertical cards always stand upright landscape
      if (avgH > avgW * 1.15 && (rotationNeeded === 0 || rotationNeeded === 180)) {
        rotationNeeded = 90;
      } else if (avgW > avgH * 1.15 && (rotationNeeded === 90 || rotationNeeded === 270)) {
        rotationNeeded = 0;
      }

      res.json({
        topLeft,
        topRight,
        bottomRight,
        bottomLeft,
        rotationNeeded,
      });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Gemini corner detection failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Gemini AI HD Document Restore / CamScanner Magic Pro Cleanup (gemini-2.5-flash-image)
  app.post('/api/gemini/id-restore', async (req: Request, res: Response) => {
    try {
      const { imageDataUrl } = req.body;
      const ai = getGeminiClient();
      const imagePart = { inlineData: parseDataUrl(imageDataUrl) };

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: {
            parts: [
              imagePart,
              {
                text: 'Clean up and restore this cropped ID card scan like CamScanner Magic Pro. Completely remove harsh shadows, uneven darkness, lamination glare, dust spots, smudges, and yellowing so the card background paper looks crisp clean white. Keep every single Bengali and English letter, NID number, date, signature, barcode, QR code, government emblem, and portrait photograph 100% authentic, sharp, and completely unaltered.',
              },
            ],
          },
        })
      );

      const restoredUrl = extractImageDataUrl(response);
      res.json({ imageDataUrl: restoredUrl });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Gemini HD document restore failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Gemini NID OCR Data Extractor (gemini-4-hydrogen + structured JSON)
  app.post('/api/gemini/nid-ocr', async (req: Request, res: Response) => {
    try {
      const { frontDataUrl, backDataUrl } = req.body;
      const ai = getGeminiClient();
      const parts: any[] = [];
      if (frontDataUrl) parts.push({ inlineData: parseDataUrl(frontDataUrl) });
      if (backDataUrl) parts.push({ inlineData: parseDataUrl(backDataUrl) });

      if (parts.length === 0) {
        res.status(400).json({ error: 'Upload at least one ID side before running OCR.' });
        return;
      }

      parts.push({
        text: 'Extract all visible Bangladesh National ID / Smart Card / Driving License details from the provided card image(s). Format dob as YYYY-MM-DD if possible (or as printed if unclear). Leave any unavailable field as an empty string.',
      });

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                nameEn: { type: Type.STRING },
                nameBn: { type: Type.STRING },
                fatherName: { type: Type.STRING },
                motherName: { type: Type.STRING },
                dob: { type: Type.STRING },
                nidNo: { type: Type.STRING },
                address: { type: Type.STRING },
                bloodGroup: { type: Type.STRING },
              },
              required: [
                'nameEn',
                'nameBn',
                'fatherName',
                'motherName',
                'dob',
                'nidNo',
                'address',
                'bloodGroup',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text || '{}').trim());
      res.json({ ocr: parsed });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Gemini NID OCR extraction failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Gemini AI CV Objective & Skills Polisher (gemini-4-hydrogen)
  app.post('/api/gemini/cv-enhance', async (req: Request, res: Response) => {
    try {
      const { fullName, educations, experience, computerSkills, targetRole } = req.body;
      const ai = getGeminiClient();

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Create a concise, formal Bangladeshi job CV career objective (2-3 sentences), well-structured computer skills summary, and language proficiency summary for an applicant named "${fullName || 'Candidate'}" targeting "${targetRole || 'Administrative / Computer Operator / Office Executive role'}". Education: ${JSON.stringify(educations || [])}. Existing Experience: "${experience || 'Fresher'}". Raw Computer Skills: "${computerSkills || 'MS Office, Typing'}".`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                careerObjective: { type: Type.STRING },
                formattedComputerSkills: { type: Type.STRING },
                formattedLanguages: { type: Type.STRING },
              },
              required: [
                'careerObjective',
                'formattedComputerSkills',
                'formattedLanguages',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text || '{}').trim());
      res.json(parsed);
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Gemini CV enhancement failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 7. Gemini AI Teletalk Signature Paper Cleaner (gemini-2.5-flash-image)
  app.post('/api/gemini/signature-clean', async (req: Request, res: Response) => {
    try {
      const { imageDataUrl } = req.body;
      const ai = getGeminiClient();
      const imagePart = { inlineData: parseDataUrl(imageDataUrl) };

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: {
            parts: [
              imagePart,
              {
                text: 'Clean this handwritten signature photograph for a Bangladesh government job application (Teletalk 300x80 standard). Make the entire background pure solid clean white (#FFFFFF). Completely remove paper texture, shadows, uneven lighting, stains, creases, and ruled notebook lines. Strictly preserve the exact original handwritten signature strokes, pen curves, and authentic dark ink without redrawing or changing the person’s signature.',
              },
            ],
          },
        })
      );

      const cleanedUrl = extractImageDataUrl(response);
      res.json({ imageDataUrl: cleanedUrl });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Gemini AI signature cleanup failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Mount Vite middleware in dev, or serve static dist in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AbirStudio AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
