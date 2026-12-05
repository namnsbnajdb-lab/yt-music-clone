// Lyrics — adapted from Music Vault X Advanced (src/services/lyricsApi.ts).
// Two providers, same as the bot's .lyrics command: LRCLib first
// (synced LRC when available), lyrics.ovh as backup. In-memory cache
// so a song's lyrics are fetched once per session.
import type { Song } from '../types';
import { artistLine } from './musicApi';

const LRCLIB_API_BASE = 'https://lrclib.net/api';
const LYRICS_OVH_BASE = 'https://api.lyrics.ovh/v1';
const REQUEST_TIMEOUT_MS = 8_000;
const LRCLIB_USER_AGENT = 'LRCGET v0.2.0 (https://github.com/tranxuanthang/lrcget)';

export interface SyncedLyricLine {
  time?: number;
  text: string;
}

export interface FetchLyricsResult {
  lyrics: string | null;
  syncedLyrics?: string | null;
  lines: SyncedLyricLine[];
  provider?: 'lrclib' | 'lyrics.ovh';
  isLrcSynced?: boolean;
  error?: string;
}

const lyricsCache = new Map<string, FetchLyricsResult>();

export function cleanTitle(title: string): string {
  if (!title) return '';
  return title
    .replace(/\s*[\(\[](official\s*(music)?\s*(video|audio)|lyric(s)?\s*video|audio|remastered|hd|hq|live|remix)[\)\]]/gi, '')
    .replace(/\s*[\(\[](feat|ft)\.?\s+[^\)\]]+[\)\]]/gi, '')
    .replace(/\s*-\s*(single|remastered|live|deluxe|version).*$/gi, '')
    .trim();
}

export function primaryArtistName(song: Song): string {
  if (song.artists && song.artists.length > 0 && song.artists[0]?.name) {
    const raw = song.artists[0].name.trim();
    return raw.split(/[,&/]/)[0].trim() || raw;
  }
  const line = artistLine(song);
  return line.split(/[,&/]/)[0].trim() || line;
}

export function parseLrcLines(lrcText: string): SyncedLyricLine[] {
  if (!lrcText) return [];
  const lines: SyncedLyricLine[] = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const raw of lrcText.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (/^\[(ti|ar|al|au|length|by|offset|re|ve):/i.test(trimmed)) continue;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(trimmed)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const fraction = parseFloat(`0.${match[3] || '0'}`);
      timestamps.push(minutes * 60 + seconds + fraction);
    }
    const text = trimmed.replace(timeRegex, '').trim();
    if (!text) continue;
    if (timestamps.length > 0) {
      for (const time of timestamps) lines.push({ time, text });
    } else {
      lines.push({ text });
    }
  }
  lines.sort((a, b) => {
    if (a.time !== undefined && b.time !== undefined) return a.time - b.time;
    return 0;
  });
  return lines;
}

export function stripLrcTimestamps(lrcText: string): string {
  if (!lrcText) return '';
  return lrcText
    .split(/\r?\n/)
    .map((line) => line.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim())
    .filter((line) => line.length > 0 && !/^\[(ti|ar|al|au|length|by|offset|re|ve):/i.test(line))
    .join('\n');
}

export function parseLyricLines(lyricsText: string): string[] {
  if (!lyricsText) return [];
  if (/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/.test(lyricsText)) {
    return parseLrcLines(lyricsText).map((item) => item.text);
  }
  return lyricsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

async function fetchLyricsFromLrclib(
  songName: string,
  artist: string,
  externalSignal?: AbortSignal,
  duration?: number,
): Promise<{ lyrics: string; syncedLyrics: string | null; plainLyrics: string | null; isSynced: boolean; lines: SyncedLyricLine[] } | null> {
  const cleanSong = cleanTitle(songName);
  const cleanArtist = artist.trim();
  if (!cleanSong) return null;
  const searchUrls: string[] = [];
  if (cleanArtist) {
    searchUrls.push(`${LRCLIB_API_BASE}/search?track_name=${encodeURIComponent(cleanSong)}&artist_name=${encodeURIComponent(cleanArtist)}`);
  }
  searchUrls.push(`${LRCLIB_API_BASE}/search?q=${encodeURIComponent(`${cleanSong} ${cleanArtist}`.trim())}`);
  if (cleanSong !== songName.trim()) {
    searchUrls.push(`${LRCLIB_API_BASE}/search?q=${encodeURIComponent(songName.trim())}`);
  }

  for (const url of searchUrls) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'Lrclib-Client': LRCLIB_USER_AGENT, 'X-User-Agent': LRCLIB_USER_AGENT },
      });
      if (response.ok) {
        const records = (await response.json()) as LrclibRecord[];
        if (Array.isArray(records) && records.length > 0) {
          let bestRecord: LrclibRecord | undefined;
          const syncedCandidates = records.filter((r) => typeof r.syncedLyrics === 'string' && r.syncedLyrics.trim().length > 0);
          if (syncedCandidates.length > 0) {
            bestRecord =
              duration && duration > 5
                ? syncedCandidates.reduce((prev, curr) => {
                    const prevDiff = prev.duration ? Math.abs(prev.duration - duration) : 9999;
                    const currDiff = curr.duration ? Math.abs(curr.duration - duration) : 9999;
                    return currDiff < prevDiff ? curr : prev;
                  }, syncedCandidates[0])
                : syncedCandidates[0];
          } else {
            bestRecord = records.find((r) => typeof r.plainLyrics === 'string' && r.plainLyrics.trim().length > 0);
          }
          if (bestRecord) {
            const hasSynced = Boolean(bestRecord.syncedLyrics && bestRecord.syncedLyrics.trim());
            const rawSynced = hasSynced ? bestRecord.syncedLyrics!.trim() : null;
            const rawPlain = bestRecord.plainLyrics && bestRecord.plainLyrics.trim() ? bestRecord.plainLyrics.trim() : null;
            const textLyrics = rawPlain || (rawSynced ? stripLrcTimestamps(rawSynced) : '');
            const parsedLines: SyncedLyricLine[] = rawSynced
              ? parseLrcLines(rawSynced)
              : parseLyricLines(textLyrics).map((text) => ({ text }));
            if (parsedLines.length > 0) {
              return {
                lyrics: textLyrics || (rawSynced ? stripLrcTimestamps(rawSynced) : ''),
                syncedLyrics: rawSynced,
                plainLyrics: rawPlain,
                isSynced: hasSynced && parsedLines.some((l) => l.time !== undefined),
                lines: parsedLines,
              };
            }
          }
        }
      }
    } catch {
      if (externalSignal?.aborted) return null;
    } finally {
      window.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }
  }
  return null;
}

async function fetchLyricsFromLyricsOvh(
  songName: string,
  artist: string,
  externalSignal?: AbortSignal,
): Promise<{ lyrics: string | null; lines: SyncedLyricLine[] }> {
  const primaryArtist = artist.split(/[,&/]/)[0].trim() || artist.trim();
  const rawTitle = songName.trim();
  const sanitizedTitle = cleanTitle(rawTitle);
  const attempts: Array<[string, string]> = [[primaryArtist, rawTitle]];
  if (sanitizedTitle && sanitizedTitle !== rawTitle) attempts.push([primaryArtist, sanitizedTitle]);
  if (artist && artist !== primaryArtist && sanitizedTitle) attempts.push([artist, sanitizedTitle]);

  for (const [art, tit] of attempts) {
    if (!art || !tit) continue;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      const url = `${LYRICS_OVH_BASE}/${encodeURIComponent(art)}/${encodeURIComponent(tit)}`;
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (response.ok) {
        const data = (await response.json()) as { lyrics?: string };
        if (typeof data.lyrics === 'string' && data.lyrics.trim()) {
          const cleanText = data.lyrics.trim();
          return { lyrics: cleanText, lines: parseLyricLines(cleanText).map((text) => ({ text })) };
        }
      }
    } catch {
      if (externalSignal?.aborted) return { lyrics: null, lines: [] };
    } finally {
      window.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }
  }
  return { lyrics: null, lines: [] };
}

export async function fetchLyrics(song: Song, externalSignal?: AbortSignal): Promise<FetchLyricsResult> {
  if (!song || !song.name) return { lyrics: null, lines: [] };
  if (lyricsCache.has(song.id)) return lyricsCache.get(song.id)!;
  const artist = primaryArtistName(song);

  try {
    const lrclibRes = await fetchLyricsFromLrclib(song.name, artist, externalSignal, song.duration);
    if (lrclibRes && lrclibRes.lines.length > 0) {
      const result: FetchLyricsResult = {
        lyrics: lrclibRes.lyrics,
        syncedLyrics: lrclibRes.syncedLyrics,
        lines: lrclibRes.lines,
        provider: 'lrclib',
        isLrcSynced: lrclibRes.isSynced,
      };
      lyricsCache.set(song.id, result);
      return result;
    }
  } catch {
    // Fall through to backup provider.
  }
  if (externalSignal?.aborted) return { lyrics: null, lines: [], error: 'Aborted' };

  try {
    const ovhRes = await fetchLyricsFromLyricsOvh(song.name, artist, externalSignal);
    if (ovhRes.lyrics && ovhRes.lines.length > 0) {
      const result: FetchLyricsResult = { lyrics: ovhRes.lyrics, lines: ovhRes.lines, provider: 'lyrics.ovh', isLrcSynced: false };
      lyricsCache.set(song.id, result);
      return result;
    }
  } catch {
    // Both providers failed.
  }

  const emptyResult: FetchLyricsResult = { lyrics: null, lines: [] };
  lyricsCache.set(song.id, emptyResult);
  return emptyResult;
}
