// Translate — from the bot's plugins/translate.js (no key, GET).
// Endpoint: https://translate.googleapis.com/translate_a/single
//   ?client=gtx&sl=auto&tl=<lang>&dt=t&q=<text>
// Response: data[0] is an array of rows; each row[0] is the translated
// segment — join them to get the translated text.
// Used in the full player to translate displayed lyrics. Lyrics can be
// long, so text is chunked on line boundaries (~1500 chars per request)
// and the chunks are translated sequentially, then joined. Results are
// cached per (song, lang). Any failure throws and the caller falls back
// silently to the original lyrics.
const API_BASE = 'https://translate.googleapis.com/translate_a/single';
const CHUNK_MAX = 1500;
const REQUEST_TIMEOUT_MS = 15_000;

const cache = new Map<string, string>();

function hash(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) | 0;
  }
  return `${text.length}_${h}`;
}

/** Split text into chunks on line boundaries, each at most CHUNK_MAX chars. */
function chunkText(text: string): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';
  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > CHUNK_MAX && current) {
      chunks.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [text];
}

async function translateChunk(chunk: string, targetLang: string, signal?: AbortSignal): Promise<string> {
  const url = new URL(API_BASE);
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'auto');
  url.searchParams.set('tl', targetLang);
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', chunk);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(url.toString(), { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Translate returned HTTP ${response.status}.`);
    const data = (await response.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('Unexpected translate response.');
    const translated = (data[0] as unknown[])
      .map((row) => (Array.isArray(row) && typeof row[0] === 'string' ? row[0] : ''))
      .join('');
    if (!translated.trim()) throw new Error('Translate returned empty text.');
    return translated;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function translateText(
  text: string,
  targetLang: string,
  cacheKey?: string,
  signal?: AbortSignal,
): Promise<string> {
  const clean = text.trim();
  if (!clean) throw new Error('Nothing to translate.');
  const key = `${targetLang}::${cacheKey ?? hash(clean)}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const chunks = chunkText(clean);
  const translatedParts: string[] = [];
  for (const chunk of chunks) {
    if (signal?.aborted) throw new Error('Aborted');
    translatedParts.push(await translateChunk(chunk, targetLang, signal));
  }
  const translated = translatedParts.join('\n');
  cache.set(key, translated);
  return translated;
}

/** BCP-47 locale for speechSynthesis per translate language. */
export function speechLangFor(code: string): string {
  switch (code) {
    case 'bn':
      return 'bn-BD';
    case 'hi':
      return 'hi-IN';
    case 'ur':
      return 'ur-PK';
    case 'es':
      return 'es-ES';
    case 'en':
      return 'en-US';
    default:
      return 'en-US';
  }
}

export const TRANSLATE_LANGS = [
  { code: 'en', label: 'English' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ur', label: 'اردو' },
  { code: 'es', label: 'Español' },
] as const;

export type TranslateLangCode = (typeof TRANSLATE_LANGS)[number]['code'];
