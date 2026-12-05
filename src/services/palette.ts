// Artwork palette extraction for the YouTube Music-style colour shift.
//
// The real YouTube Music Now Playing screen paints its background from
// the current track's artwork. This module does the same with no new
// dependencies: the artwork is drawn to a tiny offscreen canvas
// (~32px), its pixels are bucketed, and the most vivid + darkest tones
// win. Both artwork CDNs send `Access-Control-Allow-Origin: *`
// (verified live 2026-12-05 for c.saavncdn.com and i.ytimg.com), so
// `crossOrigin='anonymous'` keeps the canvas readable. Anything that
// fails (tainted canvas, bad image, timeout) falls back silently to a
// neutral warm palette — extraction NEVER throws and NEVER touches
// playback.

export interface Palette {
  /** Most vivid tone — used for the top glow and the mini-player tint. */
  vivid: string;
  /** Dark saturated tone — used for the bottom glow. */
  deep: string;
  /** Very dark tone, near the app background — used as the base. */
  dark: string;
  /** The artwork URL this palette was extracted from (cache key). */
  key: string;
}

/** Warm neutral fallback — used before extraction and on any failure. */
export const NEUTRAL_PALETTE: Palette = {
  vivid: '#b45309',
  deep: '#7c2d12',
  dark: '#17110c',
  key: '',
};

const EXTRACT_SIZE = 32;
const LOAD_TIMEOUT_MS = 6000;

const cache = new Map<string, Palette>();

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Multiply every channel by `factor` (0..1) — darkens a colour. */
function shade(hex: string, factor: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return rgbToHex(r * factor, g * factor, b * factor);
}

interface Bucket {
  count: number;
  r: number;
  g: number;
  b: number;
}

/**
 * Pure palette picker: given raw RGBA pixels, return the vivid / deep /
 * dark hex tones. Kept pure (no DOM) so the bucketing math is unit
 * testable without a browser.
 */
export function pickPaletteFromPixels(data: Uint8ClampedArray): { vivid: string; deep: string; dark: string } {
  const buckets = new Map<number, Bucket>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 200) continue; // ignore transparent / edge pixels
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }

  let vivid = NEUTRAL_PALETTE.vivid;
  let deep = NEUTRAL_PALETTE.deep;
  let vividScore = -1;
  let deepScore = -1;
  let vividKey = -1;
  const scored: { key: number; hex: string; count: number; sat: number; light: number }[] = [];

  buckets.forEach((bucket, key) => {
    if (bucket.count < 2) return; // ignore one-off noise pixels
    const r = bucket.r / bucket.count;
    const g = bucket.g / bucket.count;
    const b = bucket.b / bucket.count;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max < 8) return; // pure black carries no colour
    const sat = max === 0 ? 0 : (max - min) / max; // 0 = grey, 1 = fully saturated
    const light = max / 255;
    const hex = rgbToHex(r, g, b);
    scored.push({ key, hex, count: bucket.count, sat, light });
    // Vivid: saturated, frequent, mid-to-bright (very bright colours are
    // still vivid — only blown-out white is penalised).
    const lightFactor = Math.max(0.3, 1 - Math.abs(light - 0.6));
    const vScore = bucket.count * (0.25 + sat) * lightFactor;
    if (vScore > vividScore) {
      vividScore = vScore;
      vivid = hex;
      vividKey = key;
    }
  });

  // No usable pixels at all (blank / fully transparent art): exact neutral.
  if (vividScore < 0) return { vivid: NEUTRAL_PALETTE.vivid, deep: NEUTRAL_PALETTE.deep, dark: NEUTRAL_PALETTE.dark };

  // Pass 2 — deep: darker and still saturated, from a DIFFERENT bucket
  // than the vivid one so the gradient has range.
  for (const s of scored) {
    if (s.light >= 0.5 || s.key === vividKey) continue;
    const dScore = s.count * (0.3 + s.sat);
    if (dScore > deepScore) {
      deepScore = dScore;
      deep = s.hex;
    }
  }
  // If nothing dark enough was found, darken the vivid tone instead.
  if (deepScore < 0) deep = shade(vivid, 0.45);
  const dark = shade(deep, 0.38);
  return { vivid, deep, dark };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => reject(new Error('artwork load timed out')), LOAD_TIMEOUT_MS);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('artwork failed to load'));
    };
    img.src = url;
  });
}

/**
 * Extract a palette for an artwork URL. Results are cached per URL so
 * revisiting a song costs nothing. On ANY failure returns the neutral
 * palette for that URL (also cached) — never throws.
 */
export async function extractPalette(artworkUrl: string | undefined): Promise<Palette> {
  if (!artworkUrl) return { ...NEUTRAL_PALETTE, key: '' };
  const cached = cache.get(artworkUrl);
  if (cached) return cached;
  const fallback: Palette = { ...NEUTRAL_PALETTE, key: artworkUrl };
  try {
    const img = await loadImage(artworkUrl);
    const canvas = document.createElement('canvas');
    canvas.width = EXTRACT_SIZE;
    canvas.height = EXTRACT_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      cache.set(artworkUrl, fallback);
      return fallback;
    }
    ctx.drawImage(img, 0, 0, EXTRACT_SIZE, EXTRACT_SIZE);
    // Throws SecurityError if the image tainted the canvas — caught below.
    const pixels = ctx.getImageData(0, 0, EXTRACT_SIZE, EXTRACT_SIZE).data;
    const picked = pickPaletteFromPixels(pixels);
    const palette: Palette = { ...picked, key: artworkUrl };
    cache.set(artworkUrl, palette);
    return palette;
  } catch {
    cache.set(artworkUrl, fallback);
    return fallback;
  }
}

/** Layered radial-gradient background for the full player, from a palette. */
export function glowBackground(p: Palette): string {
  return (
    `radial-gradient(120% 55% at 50% 0%, ${p.vivid}59 0%, transparent 62%), ` +
    `radial-gradient(95% 65% at 88% 100%, ${p.deep}73 0%, transparent 66%), ` +
    `radial-gradient(80% 50% at 8% 88%, ${p.deep}40 0%, transparent 60%), ` +
    `linear-gradient(180deg, ${p.dark} 0%, #030303 82%)`
  );
}

/** Subtle horizontal wash for the mini player, from a palette. */
export function miniTintBackground(p: Palette): string {
  return `linear-gradient(90deg, ${p.vivid}38 0%, ${p.deep}26 52%, transparent 88%)`;
}
