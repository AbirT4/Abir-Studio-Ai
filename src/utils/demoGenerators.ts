import { CornerPoint } from '../types/studio';

export const DEMO_PASSPORT_PORTRAIT_URL =
  '/src/assets/images/demo_passport_portrait_1794939986372.jpg';

/**
 * Draws a realistic tilted Bangladesh Smart NID Card (Front + Back) on a textured desk canvas
 * so users can immediately test the 4-corner perspective flattener, filters, and A4 sheet layout.
 */
export function generateDemoNIDImages(): {
  frontUrl: string;
  backUrl: string;
  frontCorners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  backCorners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  width: number;
  height: number;
} {
  const W = 1200;
  const H = 850;

  const drawPerspectiveCard = (
    cardCanvas: HTMLCanvasElement,
    cornersPx: [[number, number], [number, number], [number, number], [number, number]]
  ): string => {
    const desk = document.createElement('canvas');
    desk.width = W;
    desk.height = H;
    const ctx = desk.getContext('2d')!;

    // Desk wood/slate backdrop
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#cbd5e1');
    grad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle desk grain lines
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.04)';
    ctx.lineWidth = 2;
    for (let y = 0; y < H; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y + 14);
      ctx.stroke();
    }

    // Soft drop shadow beneath tilted card
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.beginPath();
    ctx.moveTo(cornersPx[0][0] + 10, cornersPx[0][1] + 16);
    ctx.lineTo(cornersPx[1][0] + 10, cornersPx[1][1] + 16);
    ctx.lineTo(cornersPx[2][0] + 10, cornersPx[2][1] + 16);
    ctx.lineTo(cornersPx[3][0] + 10, cornersPx[3][1] + 16);
    ctx.closePath();
    ctx.filter = 'blur(8px)';
    ctx.fill();
    ctx.restore();

    // Subdivided bilinear quad warp to draw the sample card at realistic tilted perspective
    const cw = cardCanvas.width;
    const ch = cardCanvas.height;
    const steps = 28;
    const bilerp = (u: number, v: number): [number, number] => {
      const topX = cornersPx[0][0] * (1 - u) + cornersPx[1][0] * u;
      const topY = cornersPx[0][1] * (1 - u) + cornersPx[1][1] * u;
      const botX = cornersPx[3][0] * (1 - u) + cornersPx[2][0] * u;
      const botY = cornersPx[3][1] * (1 - u) + cornersPx[2][1] * u;
      return [topX * (1 - v) + botX * v, topY * (1 - v) + botY * v];
    };

    for (let row = 0; row < steps; row++) {
      const v0 = row / steps;
      const v1 = (row + 1) / steps;
      for (let col = 0; col < steps; col++) {
        const u0 = col / steps;
        const u1 = (col + 1) / steps;
        const p00 = bilerp(u0, v0);
        const p10 = bilerp(u1, v0);
        const p11 = bilerp(u1, v1);
        const p01 = bilerp(u0, v1);

        const sx = u0 * cw;
        const sy = v0 * ch;
        const sw = cw / steps;
        const sh = ch / steps;

        // Draw two triangles covering the quad cell
        const drawTri = (
          dx0: number, dy0: number,
          dx1: number, dy1: number,
          dx2: number, dy2: number,
          sx0: number, sy0: number,
          sx1: number, sy1: number,
          sx2: number, sy2: number
        ) => {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(dx0, dy0);
          ctx.lineTo(dx1, dy1);
          ctx.lineTo(dx2, dy2);
          ctx.closePath();
          ctx.clip();

          const denom = sx0 * (sy1 - sy2) - sy0 * (sx1 - sx2) + (sx1 * sy2 - sx2 * sy1);
          if (Math.abs(denom) > 0.001) {
            const a = (dx0 * (sy1 - sy2) - sy0 * (dx1 - dx2) + (dx1 * sy2 - dx2 * sy1)) / denom;
            const b = (dy0 * (sy1 - sy2) - sy0 * (dy1 - dy2) + (dy1 * sy2 - dy2 * sy1)) / denom;
            const c = (sx0 * (dx1 - dx2) - dx0 * (sx1 - sx2) + (sx1 * dx2 - sx2 * dx1)) / denom;
            const d = (sx0 * (dy1 - dy2) - dy0 * (sx1 - sx2) + (sx1 * dy2 - sx2 * dy1)) / denom;
            const e = (sx0 * (sy1 * dx2 - sy2 * dx1) - sy0 * (sx1 * dx2 - sx2 * dx1) + dx0 * (sx1 * sy2 - sx2 * sy1)) / denom;
            const f = (sx0 * (sy1 * dy2 - sy2 * dy1) - sy0 * (sx1 * dy2 - sx2 * dy1) + dy0 * (sx1 * sy2 - sx2 * sy1)) / denom;
            ctx.transform(a, b, c, d, e, f);
            ctx.drawImage(cardCanvas, 0, 0);
          }
          ctx.restore();
        };

        drawTri(
          p00[0], p00[1], p10[0], p10[1], p11[0], p11[1],
          sx, sy, sx + sw, sy, sx + sw, sy + sh
        );
        drawTri(
          p00[0], p00[1], p11[0], p11[1], p01[0], p01[1],
          sx, sy, sx + sw, sy + sh, sx, sy + sh
        );
      }
    }

    return desk.toDataURL('image/jpeg', 0.92);
  };

  // --- Build Synthetic BD Smart Card Front ---
  const frontCard = document.createElement('canvas');
  frontCard.width = 856;
  frontCard.height = 540;
  const fctx = frontCard.getContext('2d')!;

  fctx.fillStyle = '#f8fafc';
  fctx.fillRect(0, 0, 856, 540);
  // Subtle green/red Bangladesh guilloche tint
  const fg = fctx.createLinearGradient(0, 0, 856, 540);
  fg.addColorStop(0, '#ecfdf5');
  fg.addColorStop(0.5, '#f8fafc');
  fg.addColorStop(1, '#fef2f2');
  fctx.fillStyle = fg;
  fctx.fillRect(0, 0, 856, 540);

  // Header band
  fctx.fillStyle = '#006a4e';
  fctx.fillRect(0, 0, 856, 18);
  fctx.fillStyle = '#f42a41';
  fctx.beginPath();
  fctx.arc(72, 68, 28, 0, Math.PI * 2);
  fctx.fill();

  fctx.fillStyle = '#0f172a';
  fctx.font = 'bold 21px sans-serif';
  fctx.fillText("Government of the People's Republic of Bangladesh", 122, 60);
  fctx.fillStyle = '#006a4e';
  fctx.font = 'bold 17px sans-serif';
  fctx.fillText('NATIONAL ID CARD (SAMPLE DEMO)', 122, 88);

  fctx.strokeStyle = '#cbd5e1';
  fctx.lineWidth = 2;
  fctx.beginPath();
  fctx.moveTo(28, 108);
  fctx.lineTo(828, 108);
  fctx.stroke();

  // Sample photo box
  fctx.fillStyle = '#dbeafe';
  fctx.fillRect(36, 134, 175, 220);
  fctx.strokeStyle = '#94a3b8';
  fctx.strokeRect(36, 134, 175, 220);
  // Silhouette
  fctx.fillStyle = '#1e3a8a';
  fctx.beginPath();
  fctx.arc(123, 210, 40, 0, Math.PI * 2);
  fctx.fill();
  fctx.beginPath();
  fctx.ellipse(123, 315, 65, 55, 0, Math.PI, Math.PI * 2);
  fctx.fill();

  // Gold smart chip
  fctx.fillStyle = '#eab308';
  fctx.fillRect(245, 148, 72, 56);
  fctx.strokeStyle = '#854d0e';
  fctx.lineWidth = 1.5;
  fctx.strokeRect(245, 148, 72, 56);

  // Sample fields
  fctx.fillStyle = '#475569';
  fctx.font = '16px sans-serif';
  fctx.fillText('Name', 245, 240);
  fctx.fillStyle = '#0f172a';
  fctx.font = 'bold 25px sans-serif';
  fctx.fillText('MD. ABIR HOSSAIN', 245, 270);

  fctx.fillStyle = '#475569';
  fctx.font = '16px sans-serif';
  fctx.fillText('Father', 245, 312);
  fctx.fillStyle = '#0f172a';
  fctx.font = 'bold 20px sans-serif';
  fctx.fillText('MD. RAFIQUL ISLAM', 245, 340);

  fctx.fillStyle = '#475569';
  fctx.font = '16px sans-serif';
  fctx.fillText('Mother', 245, 382);
  fctx.fillStyle = '#0f172a';
  fctx.font = 'bold 20px sans-serif';
  fctx.fillText('MRS. ANWARA BEGUM', 245, 410);

  fctx.fillStyle = '#475569';
  fctx.font = '16px sans-serif';
  fctx.fillText('Date of Birth', 245, 456);
  fctx.fillStyle = '#b91c1c';
  fctx.font = 'bold 21px monospace';
  fctx.fillText('15 AUG 1998', 360, 456);

  fctx.fillStyle = '#475569';
  fctx.font = '16px sans-serif';
  fctx.fillText('NID No', 245, 496);
  fctx.fillStyle = '#0f172a';
  fctx.font = 'bold 24px monospace';
  fctx.fillText('199 845 6789', 360, 496);

  // --- Build Synthetic BD Smart Card Back ---
  const backCard = document.createElement('canvas');
  backCard.width = 856;
  backCard.height = 540;
  const bctx = backCard.getContext('2d')!;
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(0, 0, 856, 540);
  bctx.fillStyle = '#0f172a';
  bctx.fillRect(0, 32, 856, 68);

  bctx.fillStyle = '#0f172a';
  bctx.font = 'bold 18px sans-serif';
  bctx.fillText('Address: House 14, Road 07, Mirpur-10, Dhaka-1216, Bangladesh', 36, 150);
  bctx.font = '17px sans-serif';
  bctx.fillStyle = '#334155';
  bctx.fillText('Blood Group: B+    Place of Birth: Dhaka    Issue Date: 12 Jan 2022', 36, 195);

  // Barcode block
  bctx.fillStyle = '#ffffff';
  bctx.fillRect(36, 235, 784, 130);
  bctx.strokeStyle = '#cbd5e1';
  bctx.strokeRect(36, 235, 784, 130);
  bctx.fillStyle = '#0f172a';
  for (let x = 52; x < 795; x += 7) {
    const bw = ((x * 13) % 4) + 1.5;
    bctx.fillRect(x, 252, bw, 94);
  }

  // MRZ lines
  bctx.fillStyle = '#0f172a';
  bctx.font = 'bold 21px monospace';
  bctx.fillText('I<BGD1998456789<<<<<<<<<<<<<<<<<<', 36, 430);
  bctx.fillText('9808154M2901128BGD<<<<<<<<<<<<<<<4', 36, 464);
  bctx.fillText('HOSSAIN<<MD<ABIR<<<<<<<<<<<<<<<<<', 36, 498);

  const frontPx: [[number, number], [number, number], [number, number], [number, number]] = [
    [160, 145],
    [1010, 95],
    [1085, 675],
    [115, 725],
  ];
  const backPx: [[number, number], [number, number], [number, number], [number, number]] = [
    [135, 110],
    [1045, 155],
    [1015, 735],
    [175, 690],
  ];

  const toNorm = (pts: [[number, number], [number, number], [number, number], [number, number]]): [CornerPoint, CornerPoint, CornerPoint, CornerPoint] => [
    { x: pts[0][0] / W, y: pts[0][1] / H },
    { x: pts[1][0] / W, y: pts[1][1] / H },
    { x: pts[2][0] / W, y: pts[2][1] / H },
    { x: pts[3][0] / W, y: pts[3][1] / H },
  ];

  return {
    frontUrl: drawPerspectiveCard(frontCard, frontPx),
    backUrl: drawPerspectiveCard(backCard, backPx),
    frontCorners: toNorm(frontPx),
    backCorners: toNorm(backPx),
    width: W,
    height: H,
  };
}

/**
 * Generates a realistic ink signature on slightly gray paper for Teletalk signature demo testing.
 */
export function generateDemoSignatureDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 600;
  c.height = 180;
  const ctx = c.getContext('2d')!;

  // Slightly shadowed gray paper background (typical mobile photo)
  const g = ctx.createLinearGradient(0, 0, 600, 180);
  g.addColorStop(0, '#d8dde3');
  g.addColorStop(0.5, '#e5e7eb');
  g.addColorStop(1, '#cfd5dc');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 600, 180);

  // Handwritten dark blue/black ink signature strokes
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(95, 118);
  ctx.bezierCurveTo(130, 38, 175, 36, 165, 118);
  ctx.bezierCurveTo(160, 130, 195, 75, 225, 95);
  ctx.bezierCurveTo(245, 108, 260, 62, 285, 86);
  ctx.bezierCurveTo(300, 102, 328, 72, 356, 88);
  ctx.bezierCurveTo(395, 110, 445, 78, 495, 94);
  ctx.stroke();

  // Signature underline flourish
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(115, 138);
  ctx.quadraticCurveTo(295, 126, 475, 134);
  ctx.stroke();

  return c.toDataURL('image/jpeg', 0.9);
}

/**
 * Generates a realistic tilted A4 official application / certificate document on a dark desk
 * with realistic uneven phone-camera shadow so users can test A4 corner detection, warp,
 * Magic Pro shadow removal, and Direct Print A4 in 1 click.
 */
export function generateDemoA4DocumentImage(): {
  url: string;
  corners: [CornerPoint, CornerPoint, CornerPoint, CornerPoint];
  width: number;
  height: number;
} {
  const W = 1100;
  const H = 1480;

  // Build crisp A4 page source canvas (portrait)
  const doc = document.createElement('canvas');
  doc.width = 840;
  doc.height = 1188;
  const dctx = doc.getContext('2d')!;

  // Base off-white paper with realistic uneven warm camera shadow across bottom-right
  const paperGrad = dctx.createLinearGradient(0, 0, 840, 1188);
  paperGrad.addColorStop(0, '#f4f4f0');
  paperGrad.addColorStop(0.55, '#e7e5de');
  paperGrad.addColorStop(1, '#c8c4b8');
  dctx.fillStyle = paperGrad;
  dctx.fillRect(0, 0, 840, 1188);

  // Outer document border frame
  dctx.strokeStyle = '#1e3a8a';
  dctx.lineWidth = 4;
  dctx.strokeRect(42, 42, 756, 1104);
  dctx.strokeStyle = '#94a3b8';
  dctx.lineWidth = 1.5;
  dctx.strokeRect(52, 52, 736, 1084);

  // Header Crest & Title
  dctx.fillStyle = '#0F4C81';
  dctx.beginPath();
  dctx.arc(420, 118, 34, 0, Math.PI * 2);
  dctx.fill();
  dctx.fillStyle = '#F4B400';
  dctx.font = 'bold 26px sans-serif';
  dctx.textAlign = 'center';
  dctx.fillText('BD', 420, 128);

  dctx.fillStyle = '#0f172a';
  dctx.font = 'bold 24px sans-serif';
  dctx.fillText('OFFICE OF THE DIGITAL STUDIO & SERVICE CENTER', 420, 186);
  dctx.fillStyle = '#0F4C81';
  dctx.font = 'bold 20px sans-serif';
  dctx.fillText('OFFICIAL VERIFICATION & APPLICATION FORM (A4 SAMPLE)', 420, 218);

  dctx.strokeStyle = '#0F4C81';
  dctx.lineWidth = 2;
  dctx.beginPath();
  dctx.moveTo(85, 240);
  dctx.lineTo(755, 240);
  dctx.stroke();

  // Reference & Date line
  dctx.textAlign = 'left';
  dctx.fillStyle = '#1e293b';
  dctx.font = 'bold 16px sans-serif';
  dctx.fillText('Memo No: AS-2026/DHAKA/0492', 85, 278);
  dctx.textAlign = 'right';
  dctx.fillText('Date: 24 February 2026', 755, 278);

  // Body paragraphs
  dctx.textAlign = 'left';
  dctx.fillStyle = '#0f172a';
  dctx.font = 'bold 18px sans-serif';
  dctx.fillText('Subject: Request for Document Verification & Certified A4 Copy.', 85, 330);

  dctx.fillStyle = '#1e293b';
  dctx.font = '16px sans-serif';
  const bodyLines = [
    'Dear Sir / Madam,',
    'With due respect, I would like to submit this official application along with all supporting',
    'documents for verification and record updating. Every line and table entry below should',
    'appear razor-sharp on a spotless pure-white A4 print sheet after Magic Pro cleanup.',
  ];
  bodyLines.forEach((line, i) => {
    dctx.fillText(line, 85, 376 + i * 28);
  });

  // Structured details table
  const tableTop = 515;
  const rows: Array<[string, string]> = [
    ['Applicant Full Name', 'MD. ABIR HOSSAIN'],
    ['Father / Guardian Name', 'MD. RAFIQUL ISLAM'],
    ['National ID (NID) No', '199 845 6789'],
    ['Date of Birth', '15 August 1998'],
    ['Present Address', 'House 14, Road 07, Mirpur-10, Dhaka-1216'],
    ['Application Category', 'Standard Verification & Certified A4 Print'],
  ];

  dctx.strokeStyle = '#334155';
  dctx.lineWidth = 1.5;
  rows.forEach(([k, v], idx) => {
    const ry = tableTop + idx * 54;
    dctx.fillStyle = idx % 2 === 0 ? 'rgba(15, 76, 129, 0.06)' : 'rgba(255,255,255,0.2)';
    dctx.fillRect(85, ry, 670, 54);
    dctx.strokeRect(85, ry, 250, 54);
    dctx.strokeRect(335, ry, 420, 54);
    dctx.fillStyle = '#0f172a';
    dctx.font = 'bold 16px sans-serif';
    dctx.fillText(k, 100, ry + 33);
    dctx.font = '16px sans-serif';
    dctx.fillText(v, 352, ry + 33);
  });

  // Official Stamp Circle & Signature Block
  dctx.strokeStyle = '#1d4ed8';
  dctx.lineWidth = 3;
  dctx.beginPath();
  dctx.arc(205, 965, 58, 0, Math.PI * 2);
  dctx.stroke();
  dctx.beginPath();
  dctx.arc(205, 965, 48, 0, Math.PI * 2);
  dctx.stroke();
  dctx.fillStyle = '#1d4ed8';
  dctx.font = 'bold 14px sans-serif';
  dctx.textAlign = 'center';
  dctx.fillText('VERIFIED SEAL', 205, 962);
  dctx.font = '12px sans-serif';
  dctx.fillText('DHAKA · 2026', 205, 980);

  // Handwritten signature
  dctx.strokeStyle = '#0f172a';
  dctx.lineWidth = 3;
  dctx.beginPath();
  dctx.moveTo(525, 968);
  dctx.bezierCurveTo(555, 918, 595, 922, 610, 965);
  dctx.bezierCurveTo(630, 940, 665, 938, 708, 962);
  dctx.stroke();

  dctx.strokeStyle = '#334155';
  dctx.lineWidth = 1.5;
  dctx.beginPath();
  dctx.moveTo(500, 995);
  dctx.lineTo(735, 995);
  dctx.stroke();
  dctx.fillStyle = '#0f172a';
  dctx.font = 'bold 15px sans-serif';
  dctx.fillText('Authorized Signature', 618, 1020);

  // Project onto desk canvas with realistic camera perspective tilt
  const desk = document.createElement('canvas');
  desk.width = W;
  desk.height = H;
  const ctx = desk.getContext('2d')!;

  const deskGrad = ctx.createLinearGradient(0, 0, W, H);
  deskGrad.addColorStop(0, '#64748b');
  deskGrad.addColorStop(1, '#334155');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle wood grain
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.lineWidth = 2;
  for (let y = 0; y < H; y += 30) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y + 18);
    ctx.stroke();
  }

  const cornersPx: [[number, number], [number, number], [number, number], [number, number]] = [
    [155, 130],
    [955, 98],
    [1005, 1340],
    [102, 1382],
  ];

  // Drop shadow under A4 sheet
  ctx.save();
  ctx.fillStyle = 'rgba(2, 6, 23, 0.38)';
  ctx.beginPath();
  ctx.moveTo(cornersPx[0][0] + 12, cornersPx[0][1] + 18);
  ctx.lineTo(cornersPx[1][0] + 12, cornersPx[1][1] + 18);
  ctx.lineTo(cornersPx[2][0] + 12, cornersPx[2][1] + 18);
  ctx.lineTo(cornersPx[3][0] + 12, cornersPx[3][1] + 18);
  ctx.closePath();
  ctx.filter = 'blur(10px)';
  ctx.fill();
  ctx.restore();

  // Bilinear subdivided perspective draw
  const steps = 28;
  const bilerp = (u: number, v: number): [number, number] => {
    const topX = cornersPx[0][0] * (1 - u) + cornersPx[1][0] * u;
    const topY = cornersPx[0][1] * (1 - u) + cornersPx[1][1] * u;
    const botX = cornersPx[3][0] * (1 - u) + cornersPx[2][0] * u;
    const botY = cornersPx[3][1] * (1 - u) + cornersPx[2][1] * u;
    return [topX * (1 - v) + botX * v, topY * (1 - v) + botY * v];
  };

  for (let row = 0; row < steps; row++) {
    const v0 = row / steps;
    const v1 = (row + 1) / steps;
    for (let col = 0; col < steps; col++) {
      const u0 = col / steps;
      const u1 = (col + 1) / steps;
      const p00 = bilerp(u0, v0);
      const p10 = bilerp(u1, v0);
      const p11 = bilerp(u1, v1);
      const p01 = bilerp(u0, v1);

      const sx = u0 * doc.width;
      const sy = v0 * doc.height;
      const sw = doc.width / steps;
      const sh = doc.height / steps;

      const drawTri = (
        dx0: number, dy0: number,
        dx1: number, dy1: number,
        dx2: number, dy2: number,
        sx0: number, sy0: number,
        sx1: number, sy1: number,
        sx2: number, sy2: number
      ) => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(dx0, dy0);
        ctx.lineTo(dx1, dy1);
        ctx.lineTo(dx2, dy2);
        ctx.closePath();
        ctx.clip();
        const denom = sx0 * (sy1 - sy2) - sy0 * (sx1 - sx2) + (sx1 * sy2 - sx2 * sy1);
        if (Math.abs(denom) > 0.001) {
          const a = (dx0 * (sy1 - sy2) - sy0 * (dx1 - dx2) + (dx1 * sy2 - dx2 * sy1)) / denom;
          const b = (dy0 * (sy1 - sy2) - sy0 * (dy1 - dy2) + (dy1 * sy2 - dy2 * sy1)) / denom;
          const c = (sx0 * (dx1 - dx2) - dx0 * (sx1 - sx2) + (sx1 * dx2 - sx2 * dx1)) / denom;
          const d = (sx0 * (dy1 - dy2) - dy0 * (sx1 - sx2) + (sx1 * dy2 - sx2 * dy1)) / denom;
          const e = (sx0 * (sy1 * dx2 - sy2 * dx1) - sy0 * (sx1 * dx2 - sx2 * dx1) + dx0 * (sx1 * sy2 - sx2 * sy1)) / denom;
          const f = (sx0 * (sy1 * dy2 - sy2 * dy1) - sy0 * (sx1 * dy2 - sx2 * dy1) + dy0 * (sx1 * sy2 - sx2 * sy1)) / denom;
          ctx.transform(a, b, c, d, e, f);
          ctx.drawImage(doc, 0, 0);
        }
        ctx.restore();
      };

      drawTri(
        p00[0], p00[1], p10[0], p10[1], p11[0], p11[1],
        sx, sy, sx + sw, sy, sx + sw, sy + sh
      );
      drawTri(
        p00[0], p00[1], p11[0], p11[1], p01[0], p01[1],
        sx, sy, sx + sw, sy + sh, sx, sy + sh
      );
    }
  }

  return {
    url: desk.toDataURL('image/jpeg', 0.92),
    corners: [
      { x: cornersPx[0][0] / W, y: cornersPx[0][1] / H },
      { x: cornersPx[1][0] / W, y: cornersPx[1][1] / H },
      { x: cornersPx[2][0] / W, y: cornersPx[2][1] / H },
      { x: cornersPx[3][0] / W, y: cornersPx[3][1] / H },
    ],
    width: W,
    height: H,
  };
}

