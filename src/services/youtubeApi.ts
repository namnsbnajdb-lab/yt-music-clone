// Xrahat YouTube API — discovery + fallback playback.
// Base: https://xrahat-dev.vercel.app — CORS open, no API key.
// Verified live 2026-12-05:
//   GET /api/search?q=&type=video — 10 results/page; pass
//     pagination.nextPageToken as `continuation` for the next 10.
//     Video results carry: videoId, title, thumbnail (i.ytimg.com),
//     channel_name, duration { text, seconds }, viewCount.
//     NOTE: search results always arrive with formats: [] — call
//     /api/formats separately when audio is needed.
//   GET /api/video?id=VIDEO_ID — full metadata + formats. FLAKY:
//     worked for dQw4w9WgXcQ, failed twice for W6yQ88FpMOs.
//   GET /api/formats?url=YOUTUBE_URL — takes 3–6s, returns exactly
//     two links: 360p MP4 (video+audio) and an audio-only file
//     (M4A/Opus ~46–49kbps), both shortened.
//   WARNING: the audio short-link redirects via snapyt and curl got
//     403 — in-browser <audio> playback is NOT proven. This client is
//     a FALLBACK ONLY: JioSaavn streams first, Xrahat audio second,
//     and a clear error if both fail. /formats is loaded lazily on
//     play, never up front, and never blocks the UI.
//
// The /api/formats and /api/video response envelopes were NOT fully
// pinned down (only their behaviour was verified), so the parsers
// below accept every plausible field layout instead of asserting one
// invented contract. If the API changes shape, parsing degrades to
// "no audio link" + a clear error rather than a crash.
import type { Song } from '../types';

const API_BASE = 'https://xrahat-dev.vercel.app';
const SEARCH_TIMEOUT_MS = 12_000;
const FORMATS_TIMEOUT_MS = 20_000;

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue =>
  value && typeof value === 'object' ? (value as RecordValue) : {};
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const validHttpUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
};

async function getJson(url: string, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`YouTube service returned HTTP ${response.status}.`);
    return (await response.json()) as unknown;
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error(signal?.aborted ? 'Request cancelled.' : 'The request timed out. Please try again.');
    if (error instanceof TypeError) throw new Error('Could not reach the YouTube service. Check your connection and try again.');
    throw error instanceof Error ? error : new Error('The YouTube service is unavailable right now.');
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Unwrap { data: {...} } envelopes; otherwise return the payload itself. */
function unwrapData(payload: unknown): RecordValue {
  const top = record(payload);
  const data = top.data;
  if (data && typeof data === 'object') return record(data);
  return top;
}

function parseDuration(value: unknown): number | undefined {
  const d = record(value);
  const seconds = num(d.seconds);
  if (seconds !== undefined) return seconds;
  const t = text(d.text);
  if (!t) return undefined;
  const parts = t.split(':').map((p) => Number(p));
  if (parts.some((p) => !Number.isFinite(p))) return undefined;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

function parseViewCount(value: unknown): string | undefined {
  if (typeof value === 'number') return `${value.toLocaleString('en-US')} views`;
  const s = text(value);
  if (!s) return undefined;
  return /view/i.test(s) ? s : `${s} views`;
}

export function normalizeYoutubeVideo(value: unknown): Song | null {
  const raw = record(value);
  const videoId =
    text(raw.videoId) || text(raw.video_id) || text(raw.id) || extractVideoId(text(raw.url));
  const title = text(raw.title) || text(raw.name);
  if (!videoId || !title) return null;

  const thumb = record(raw.thumbnail);
  const artwork =
    validHttpUrl(raw.thumbnail) ||
    validHttpUrl(thumb.url) ||
    validHttpUrl(raw.thumbnailUrl) ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const channel = text(raw.channel_name) || text(raw.channelName) || text(record(raw.channel).name) || 'YouTube';
  const duration = parseDuration(raw.duration);
  const viewCountText = parseViewCount(raw.viewCount) || parseViewCount(raw.views);

  return {
    id: `yt:${videoId}`,
    name: title,
    artists: [{ name: channel }],
    featuredArtists: [],
    album: undefined,
    duration,
    artwork,
    artworkVariants: artwork ? [{ quality: 'hqdefault', url: artwork }] : [],
    url: `https://www.youtube.com/watch?v=${videoId}`,
    downloadOptions: [],
    source: 'youtube',
    youtubeId: videoId,
    viewCountText,
  };
}

export function extractVideoId(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const m = value.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  if (m) return m[1];
  if (/^[\w-]{11}$/.test(value.trim())) return value.trim();
  return undefined;
}

export interface YoutubeSearchPage {
  results: Song[];
  /** Pass as `continuation` to fetch the next 10. Undefined = no more pages. */
  nextPageToken?: string;
}

export async function searchYoutube(
  query: string,
  continuation?: string,
  signal?: AbortSignal,
): Promise<YoutubeSearchPage> {
  const clean = query.trim().slice(0, 120);
  if (!clean && !continuation) throw new Error('Enter something to search for.');
  const url = new URL(`${API_BASE}/api/search`);
  if (continuation) url.searchParams.set('continuation', continuation);
  else url.searchParams.set('q', clean);
  url.searchParams.set('type', 'video');
  const payload = await getJson(url.toString(), SEARCH_TIMEOUT_MS, signal);
  const data = unwrapData(payload);
  const list = Array.isArray(data.results)
    ? data.results
    : Array.isArray(data.videos)
      ? data.videos
      : Array.isArray(payload)
        ? (payload as unknown[])
        : [];
  const pagination = record(data.pagination);
  const nextPageToken = text(pagination.nextPageToken) || text(data.nextPageToken);
  return {
    results: list.map(normalizeYoutubeVideo).filter((song): song is Song => Boolean(song)),
    nextPageToken: nextPageToken || undefined,
  };
}

export async function getYoutubeVideoDetails(videoId: string, signal?: AbortSignal): Promise<Song | null> {
  const clean = videoId.trim();
  if (!clean) return null;
  const url = new URL(`${API_BASE}/api/video`);
  url.searchParams.set('id', clean);
  try {
    const payload = await getJson(url.toString(), SEARCH_TIMEOUT_MS, signal);
    const data = unwrapData(payload);
    // /api/video may return the video object directly or nested under `video`.
    const candidate = data.videoId || data.title ? data : record(data.video);
    return normalizeYoutubeVideo(candidate);
  } catch {
    // Known flaky endpoint — callers treat null as "details unavailable".
    return null;
  }
}

// ---------------------------------------------------------------------------
// /api/formats — lazy audio resolution (fallback playback only)
// ---------------------------------------------------------------------------

type FormatLink = { url: string; mime: string; label: string };

function collectFormatLinks(container: unknown): FormatLink[] {
  const out: FormatLink[] = [];
  const push = (entry: unknown) => {
    const item = record(entry);
    const url =
      validHttpUrl(item.url) ||
      validHttpUrl(item.link) ||
      validHttpUrl(item.downloadUrl) ||
      validHttpUrl(item.download_url) ||
      validHttpUrl(item.shortUrl) ||
      validHttpUrl(item.short_url);
    if (!url) return;
    const mime = [item.mimeType, item.mime, item.type, item.format, item.quality, item.label, item.note]
      .map((v) => (typeof v === 'string' ? v : ''))
      .join(' ')
      .toLowerCase();
    const label = [item.quality, item.format, item.label, item.note]
      .map((v) => (typeof v === 'string' ? v : ''))
      .filter(Boolean)
      .join(' ');
    out.push({ url, mime, label });
  };
  if (Array.isArray(container)) container.forEach(push);
  else if (typeof container === 'string') {
    const url = validHttpUrl(container);
    if (url) out.push({ url, mime: '', label: '' });
  } else {
    const obj = record(container);
    // { audio: {...}|"url", video: {...}|"url" } shape
    if (obj.audio !== undefined) push(obj.audio);
    if (obj.video !== undefined) push(obj.video);
    if (obj.audioUrl) push({ url: obj.audioUrl });
    if (obj.videoUrl) push({ url: obj.videoUrl });
  }
  return out;
}

function findFormatLinks(payload: unknown): FormatLink[] {
  const top = record(payload);
  const data = unwrapData(payload);
  const candidates: unknown[] = [
    data.formats,
    data.links,
    data.downloadLinks,
    data.download_links,
    top.formats,
    top.links,
    data,
    top,
  ];
  for (const candidate of candidates) {
    const links = collectFormatLinks(candidate);
    if (links.length > 0) return links;
  }
  return [];
}

function isAudioOnly(link: FormatLink): boolean {
  const hay = `${link.mime} ${link.label}`.toLowerCase();
  if (/audio.only|audio-only/.test(hay)) return true;
  if (/audio\//.test(link.mime) && !/video\//.test(link.mime)) return true;
  if (/\b(m4a|opus|mp3|aac|ogg)\b/.test(hay) && !/video|mp4|360p|720p|1080p/.test(hay)) return true;
  return false;
}

/**
 * Resolve a playable audio URL for a YouTube video. Takes 3–6s on the
 * server, so call only when the user actually presses play on a YouTube
 * result. Returns null when no audio-only link could be found — the
 * caller must then show a clear error, not spin forever.
 * Unproven in-browser: the short link redirects via snapyt (curl got
 * 403), so even a resolved URL may fail inside <audio>.
 */
export async function getYoutubeAudioUrl(
  videoId: string,
  signal?: AbortSignal,
): Promise<{ audioUrl: string; videoUrl?: string } | null> {
  const clean = videoId.trim();
  if (!clean) return null;
  const url = new URL(`${API_BASE}/api/formats`);
  url.searchParams.set('url', `https://www.youtube.com/watch?v=${clean}`);
  let payload: unknown;
  try {
    payload = await getJson(url.toString(), FORMATS_TIMEOUT_MS, signal);
  } catch {
    return null;
  }
  const links = findFormatLinks(payload);
  if (links.length === 0) return null;
  const audioOnly = links.find(isAudioOnly);
  const video = links.find((link) => !isAudioOnly(link));
  if (audioOnly) return { audioUrl: audioOnly.url, videoUrl: video?.url };
  // Exactly two links are expected; if classification failed, the second
  // link is the audio-only one per the verified behaviour.
  if (links.length >= 2) return { audioUrl: links[1].url, videoUrl: links[0].url };
  return { audioUrl: links[0].url };
}
