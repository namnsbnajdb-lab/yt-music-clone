// JioSaavn client — adapted from Music Vault X Advanced
// (src/services/musicApi.ts). Same API base, same normalisation, plus a
// `source: 'jiosaavn'` tag on every track so the player knows the stream
// URL is already on the track (no lazy resolution needed).
import type { Artist, DownloadOption, ImageVariant, SearchResponse, Song } from '../types';

const API_BASE = 'https://jiosavanapiryden.vercel.app/api';
const TIMEOUT_MS = 12_000;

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
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:' || parsed.protocol === 'data:'
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
};

function images(value: unknown): ImageVariant[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      const item = record(entry);
      return { quality: text(item.quality), url: validHttpUrl(item.url) };
    })
    .filter((image) => Boolean(image.url));
}

function artists(value: unknown): Artist[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const item = record(entry);
    return {
      id: text(item.id),
      name: text(item.name) || 'Unknown artist',
      role: text(item.role),
      image: images(item.image),
    };
  });
}

function downloads(value: unknown): DownloadOption[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      const item = record(entry);
      return { quality: text(item.quality) || 'Audio', url: validHttpUrl(item.url) || '' };
    })
    .filter((item) => Boolean(item.url));
}

export function normalizeSong(value: unknown): Song | null {
  const raw = record(value);
  const id = text(raw.id);
  const name = text(raw.name);
  if (!id || !name) return null;
  const variants = images(raw.image);
  const albumValue = record(raw.album);
  const album = Object.keys(albumValue).length
    ? { id: text(albumValue.id), name: text(albumValue.name), url: validHttpUrl(albumValue.url) }
    : undefined;
  const artistValues = record(raw.artists);
  return {
    id,
    name,
    artists: artists(artistValues.primary),
    featuredArtists: artists(artistValues.featured),
    album,
    duration: num(raw.duration),
    year: text(raw.year),
    language: text(raw.language),
    explicitContent: raw.explicitContent === true,
    playCount: num(raw.playCount),
    artwork: variants.find((item) => item.quality === '500x500')?.url || variants.at(-1)?.url,
    artworkVariants: variants,
    url: validHttpUrl(raw.url),
    copyright: text(raw.copyright),
    downloadOptions: downloads(raw.downloadUrl),
    source: 'jiosaavn',
  };
}

async function getJson(
  path: string,
  params?: Record<string, string | number>,
  externalSignal?: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  const abort = () => controller.abort();
  externalSignal?.addEventListener('abort', abort, { once: true });
  const url = new URL(`${API_BASE}${path}`);
  Object.entries(params || {}).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`The music service returned HTTP ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new Error('The music service returned malformed data. Please try again.');
    }
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error(externalSignal?.aborted ? 'Request cancelled.' : 'The request timed out. Please try again.');
    if (error instanceof TypeError) throw new Error('Could not reach the music service. Check your connection and try again.');
    throw error instanceof Error ? error : new Error('The music service is unavailable right now.');
  } finally {
    window.clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', abort);
  }
}

export async function searchSongs(
  query: string,
  page = 0,
  limit = 10,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const clean = query.trim().slice(0, 120);
  if (!clean) throw new Error('Enter a track, artist, or album to search.');
  const payload = record(
    await getJson(
      '/search/songs',
      { query: clean, page: Math.max(0, Math.floor(page)), limit: Math.min(20, Math.max(1, Math.floor(limit))) },
      signal,
    ),
  );
  if (payload.success !== true) throw new Error('The music catalog could not complete this search.');
  const data = record(payload.data);
  if (!Array.isArray(data.results)) throw new Error('The music service returned an unexpected search response.');
  return {
    results: data.results.map(normalizeSong).filter((song): song is Song => Boolean(song)),
    total: typeof data.total === 'number' && Number.isFinite(data.total) ? Math.max(0, data.total) : 0,
  };
}

export async function getSongDetails(id: string, signal?: AbortSignal): Promise<Song> {
  if (!id || !/^[\w-]+$/.test(id)) throw new Error('This track identifier is not valid.');
  const payload = record(await getJson(`/songs/${encodeURIComponent(id)}`, undefined, signal));
  if (payload.success !== true) throw new Error('The music catalog could not load track details.');
  if (!Array.isArray(payload.data)) throw new Error('The music service returned unexpected track details.');
  const song = normalizeSong(payload.data[0]);
  if (!song) throw new Error('Track details are no longer available.');
  return song;
}

export function artistLine(song: Song): string {
  return [...song.artists, ...song.featuredArtists].map((artist) => artist.name).filter(Boolean).join(', ') || 'Unknown artist';
}

/** Highest-quality stream URL on the track (JioSaavn serves up to 320kbps). */
export function playableUrl(song: Song): string | undefined {
  return song.downloadOptions
    .map((option) => option.url)
    .reverse()
    .find((url) => Boolean(validHttpUrl(url)));
}
