import { SuitOverlayState } from '../types/studio';

export interface SuitOption {
  id: SuitOverlayState['id'];
  label: string;
  subtitle: string;
}

export const SUIT_OPTIONS: SuitOption[] = [
  { id: 'none', label: 'Original Attire', subtitle: 'No overlay' },
  { id: 'navy_suit', label: 'Navy Suit & Tie', subtitle: 'Male Formal' },
  { id: 'charcoal_suit', label: 'Charcoal Suit', subtitle: 'Male Executive' },
  { id: 'panjabi', label: 'White Panjabi', subtitle: 'Traditional Collar' },
  { id: 'female_blazer', label: 'Formal Blazer', subtitle: 'Female Studio' },
];

/**
 * Generates crisp vector SVG overlays for formal studio attire,
 * positioned cleanly for passport/stamp shoulder proportions.
 */
function buildSuitSvg(id: Exclude<SuitOverlayState['id'], 'none'>): string {
  if (id === 'navy_suit' || id === 'charcoal_suit') {
    const jacket = id === 'navy_suit' ? '#132743' : '#262b34';
    const jacketShadow = id === 'navy_suit' ? '#0c1a2e' : '#181c22';
    const lapel = id === 'navy_suit' ? '#1c375e' : '#323945';
    const tieMain = id === 'navy_suit' ? '#8b1e2f' : '#1e4e8c';
    const tieAccent = id === 'navy_suit' ? '#d4af37' : '#93c5fd';

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" width="400" height="260">
      <defs>
        <linearGradient id="jk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${jacket}"/>
          <stop offset="100%" stop-color="${jacketShadow}"/>
        </linearGradient>
      </defs>
      <!-- Shirt Base -->
      <path d="M135,18 L265,18 L245,230 L155,230 Z" fill="#f8fafc"/>
      <!-- Shirt Collar -->
      <path d="M140,12 L198,64 L162,78 L128,36 Z" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
      <path d="M260,12 L202,64 L238,78 L272,36 Z" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
      <!-- Neck Tie -->
      <polygon points="184,48 216,48 209,74 191,74" fill="${tieMain}"/>
      <polygon points="191,74 209,74 218,225 200,248 182,225" fill="${tieMain}"/>
      <line x1="188" y1="108" x2="212" y2="96" stroke="${tieAccent}" stroke-width="2.5" opacity="0.65"/>
      <line x1="186" y1="145" x2="214" y2="133" stroke="${tieAccent}" stroke-width="2.5" opacity="0.65"/>
      <line x1="184" y1="182" x2="216" y2="170" stroke="${tieAccent}" stroke-width="2.5" opacity="0.65"/>
      <!-- Jacket Shoulders & Body -->
      <path d="M134,26 C88,36 28,58 10,98 L0,260 L198,260 L198,212 L144,44 Z" fill="url(#jk)"/>
      <path d="M266,26 C312,36 372,58 390,98 L400,260 L202,260 L202,212 L256,44 Z" fill="url(#jk)"/>
      <!-- Left & Right Lapels -->
      <polygon points="134,26 155,95 130,104 176,204 198,214 146,50" fill="${lapel}" stroke="#09111e" stroke-opacity="0.35" stroke-width="1.2"/>
      <polygon points="266,26 245,95 270,104 224,204 202,214 254,50" fill="${lapel}" stroke="#09111e" stroke-opacity="0.35" stroke-width="1.2"/>
      <!-- Subtle Pocket & Stitch -->
      <line x1="304" y1="188" x2="352" y2="184" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2.5"/>
    </svg>`;
  }

  if (id === 'panjabi') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" width="400" height="260">
      <defs>
        <linearGradient id="pj" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#eef2f6"/>
        </linearGradient>
      </defs>
      <!-- Shoulders & Body -->
      <path d="M138,24 C90,34 30,58 12,96 L0,260 L400,260 L388,96 C370,58 310,34 262,24 L232,42 C214,54 186,54 168,42 Z" fill="url(#pj)" stroke="#cbd5e1" stroke-width="1.5"/>
      <!-- Band Collar -->
      <path d="M138,22 Q200,54 262,22 L266,46 Q200,76 134,46 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.4"/>
      <!-- Subtle Collar Embroidery -->
      <path d="M144,34 Q200,62 256,34" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="3,3"/>
      <!-- Front Placket -->
      <rect x="188" y="54" width="24" height="150" rx="2" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.3"/>
      <line x1="193" y1="64" x2="193" y2="196" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="2,3"/>
      <line x1="207" y1="64" x2="207" y2="196" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="2,3"/>
      <!-- Buttons -->
      <circle cx="200" cy="76" r="4" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
      <circle cx="200" cy="116" r="4" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
      <circle cx="200" cy="156" r="4" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
      <circle cx="200" cy="192" r="4" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
    </svg>`;
  }

  // female_blazer
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" width="400" height="260">
    <defs>
      <linearGradient id="fb" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>
    </defs>
    <!-- Blouse Base -->
    <path d="M138,20 L262,20 L242,240 L158,240 Z" fill="#ffffff"/>
    <!-- Blouse V-Collar -->
    <path d="M138,16 L198,84 L160,96 L128,42 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.4"/>
    <path d="M262,16 L202,84 L240,96 L272,42 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.4"/>
    <!-- Tailored Blazer Body -->
    <path d="M136,28 C92,38 38,62 18,104 L0,260 L188,260 L192,216 L146,48 Z" fill="url(#fb)"/>
    <path d="M264,28 C308,38 362,62 382,104 L400,260 L212,260 L208,216 L254,48 Z" fill="url(#fb)"/>
    <!-- Slim Feminine Lapels -->
    <polygon points="136,28 158,102 138,110 184,218 194,222 148,48" fill="#334155"/>
    <polygon points="264,28 242,102 262,110 216,218 206,222 252,48" fill="#334155"/>
    <!-- Subtle Blazer Button -->
    <circle cx="200" cy="226" r="5.5" fill="#475569" stroke="#0f172a" stroke-width="1"/>
  </svg>`;
}

const suitImageCache = new Map<string, HTMLImageElement>();

export function loadSuitOverlayImage(
  id: SuitOverlayState['id']
): Promise<HTMLImageElement | null> {
  if (id === 'none') return Promise.resolve(null);
  const cached = suitImageCache.get(id);
  if (cached && cached.complete) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const svg = buildSuitSvg(id);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      suitImageCache.set(id, img);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}
