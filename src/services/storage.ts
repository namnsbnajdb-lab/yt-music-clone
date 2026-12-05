// Local-only library — NO sign-in, NO account, NO server.
// Playlists, Liked songs, History, Queue and recent searches all live
// in this browser's localStorage, same pattern as Music Vault's
// storage.ts. Clearing browser data clears the library; nothing ever
// leaves the device.
import type { PlayedHistoryItem, Playlist, Song } from '../types';

const PREFIX = 'ytmusic_clone';
const QUEUE_KEY = `${PREFIX}_queue_v1`;
const HISTORY_KEY = `${PREFIX}_history_v1`;
const SEARCHES_KEY = `${PREFIX}_searches_v1`;
const LIKED_KEY = `${PREFIX}_liked_v1`;
const PLAYLISTS_KEY = `${PREFIX}_playlists_v1`;
const LAST_SONG_KEY = `${PREFIX}_last_song_v1`;
const VOLUME_KEY = `${PREFIX}_volume_v1`;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or private browsing — library just won't persist.
  }
}

function isValidSong(value: unknown): value is Song {
  const song = value as Song | null;
  return Boolean(song && typeof song.id === 'string' && typeof song.name === 'string');
}

// --- Queue ---------------------------------------------------------------
export function getSavedQueue(): Song[] {
  const parsed = readJson<Song[]>(QUEUE_KEY, []);
  return Array.isArray(parsed) ? parsed.filter(isValidSong) : [];
}
export function saveQueue(queue: Song[]): void {
  writeJson(QUEUE_KEY, queue.slice(0, 100));
}

// --- History -------------------------------------------------------------
export function getSavedHistory(): PlayedHistoryItem[] {
  const parsed = readJson<PlayedHistoryItem[]>(HISTORY_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item) => item && isValidSong(item.song));
}
export function saveHistory(history: PlayedHistoryItem[]): void {
  writeJson(HISTORY_KEY, history.slice(0, 80));
}
export function addSongToHistory(song: Song): PlayedHistoryItem[] {
  const current = getSavedHistory();
  const filtered = current.filter((item) => item.song.id !== song.id);
  const updated: PlayedHistoryItem[] = [{ song, playedAt: Date.now() }, ...filtered].slice(0, 80);
  saveHistory(updated);
  return updated;
}
export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignored
  }
}

// --- Liked songs ---------------------------------------------------------
export function getLikedSongs(): Song[] {
  const parsed = readJson<Song[]>(LIKED_KEY, []);
  return Array.isArray(parsed) ? parsed.filter(isValidSong) : [];
}
export function saveLikedSongs(songs: Song[]): void {
  writeJson(LIKED_KEY, songs.slice(0, 500));
}
export function isLiked(songId: string): boolean {
  return getLikedSongs().some((song) => song.id === songId);
}

// --- Playlists -----------------------------------------------------------
export function getPlaylists(): Playlist[] {
  const parsed = readJson<Playlist[]>(PLAYLISTS_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((pl) => pl && typeof pl.id === 'string' && typeof pl.name === 'string' && Array.isArray(pl.songs))
    .map((pl) => ({ ...pl, songs: pl.songs.filter(isValidSong) }));
}
export function savePlaylists(playlists: Playlist[]): void {
  writeJson(PLAYLISTS_KEY, playlists);
}
export function newPlaylistId(): string {
  return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// --- Recent searches -----------------------------------------------------
const DEFAULT_SEARCHES = ['Arijit Singh', 'Top Hits 2026', 'Bollywood Hits', 'Lo-fi Beats', 'Atif Aslam'];

export function getSavedSearches(): string[] {
  const parsed = readJson<string[]>(SEARCHES_KEY, []);
  return Array.isArray(parsed) && parsed.length ? parsed : DEFAULT_SEARCHES;
}
export function addSearchQuery(query: string): string[] {
  const clean = query.trim();
  if (!clean) return getSavedSearches();
  const current = getSavedSearches();
  const updated = [clean, ...current.filter((term) => term.toLowerCase() !== clean.toLowerCase())].slice(0, 20);
  writeJson(SEARCHES_KEY, updated);
  return updated;
}
export function removeSearchQuery(query: string): string[] {
  const updated = getSavedSearches().filter((term) => term.toLowerCase() !== query.toLowerCase());
  writeJson(SEARCHES_KEY, updated);
  return updated;
}

// --- Last played / volume ------------------------------------------------
export function getLastPlayedSong(): Song | null {
  const parsed = readJson<Song | null>(LAST_SONG_KEY, null);
  return isValidSong(parsed) ? parsed : null;
}
export function saveLastPlayedSong(song: Song | null): void {
  try {
    if (song) localStorage.setItem(LAST_SONG_KEY, JSON.stringify(song));
    else localStorage.removeItem(LAST_SONG_KEY);
  } catch {
    // Ignored
  }
}
export function getSavedVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    const v = raw === null ? NaN : Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.8;
  } catch {
    return 0.8;
  }
}
export function saveVolume(volume: number): void {
  try {
    localStorage.setItem(VOLUME_KEY, String(volume));
  } catch {
    // Ignored
  }
}

// --- Autoplay (Up Next) --------------------------------------------------
const AUTOPLAY_KEY = `${PREFIX}_autoplay_v1`;

export function getAutoplayOn(): boolean {
  try {
    const raw = localStorage.getItem(AUTOPLAY_KEY);
    return raw === null ? true : raw !== 'off';
  } catch {
    return true;
  }
}
export function saveAutoplayOn(on: boolean): void {
  try {
    localStorage.setItem(AUTOPLAY_KEY, on ? 'on' : 'off');
  } catch {
    // Ignored
  }
}
