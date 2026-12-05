import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Heart,
  History,
  Home,
  Library,
  ListMusic,
  ListPlus,
  Music2,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type { AlbumResult, ArtistResult, Playlist, RepeatMode, Song } from './types';
import { getSongDetails, playableUrl, primaryArtistName, searchAlbums, searchArtists, searchSongs, artistLine } from './services/musicApi';
import { setupMediaSessionHandlers, updateMediaSession } from './services/mediaSession';
import { getYoutubeAudioUrl, searchYoutube } from './services/youtubeApi';
import { fetchLyrics, type FetchLyricsResult } from './services/lyricsApi';
import {
  addSearchQuery,
  addSongToHistory,
  clearHistory,
  getAutoplayOn,
  getLastPlayedSong,
  getLikedSongs,
  getPlaylists,
  getSavedHistory,
  getSavedQueue,
  getSavedSearches,
  getSavedVolume,
  newPlaylistId,
  removeSearchQuery,
  saveAutoplayOn,
  saveLikedSongs,
  savePlaylists,
  saveQueue,
  saveLastPlayedSong,
  saveVolume,
} from './services/storage';
import { SongRow } from './components/SongRow';
import { ShelfCard } from './components/ShelfCard';
import { Explore } from './components/Explore';
import { Player, type FullTab } from './components/Player';

type Tab = 'home' | 'explore' | 'search' | 'library';
type SearchFilter = 'songs' | 'youtube' | 'artists' | 'albums';

interface Shelf {
  loading: boolean;
  error: string | null;
  songs: Song[];
}

const EMPTY_SHELF: Shelf = { loading: true, error: null, songs: [] };
const MOOD_CHIPS = ['Top Hits', 'Bollywood Hits', 'Arijit Singh', 'Lo-fi Beats', 'Workout', 'Chill', 'Atif Aslam', 'Punjabi Hits', 'Romantic', 'Party', '90s Hits', 'Sad Songs'];

const YT_NOTE =
  'YouTube results play through the backup audio link. If one won’t play in the browser, try a Songs result instead — JioSaavn streams are the reliable path.';

export default function App() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const resolveToken = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const lyricsToken = useRef(0);
  const shelfRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [tab, setTab] = useState<Tab>('home');

  // --- Home shelves ---
  const [quickPicks, setQuickPicks] = useState<Shelf>(EMPTY_SHELF);
  const [charts, setCharts] = useState<Shelf>(EMPTY_SHELF);
  const [ytTrending, setYtTrending] = useState<Shelf>(EMPTY_SHELF);

  // --- Search ---
  const [query, setQuery] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchFilter, setSearchFilter] = useState<SearchFilter>('songs');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [songResults, setSongResults] = useState<Song[]>([]);
  const [songPage, setSongPage] = useState(0);
  const [songHasMore, setSongHasMore] = useState(false);
  const [ytResults, setYtResults] = useState<Song[]>([]);
  const [ytContinuation, setYtContinuation] = useState<string | undefined>(undefined);
  const [ytLoadedFor, setYtLoadedFor] = useState('');
  const [artistResults, setArtistResults] = useState<ArtistResult[]>([]);
  const [artistsLoadedFor, setArtistsLoadedFor] = useState('');
  const [albumResults, setAlbumResults] = useState<AlbumResult[]>([]);
  const [albumsLoadedFor, setAlbumsLoadedFor] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getSavedSearches());
  // As-you-type suggestions: live JioSaavn quick matches (max 6).
  const [suggestions, setSuggestions] = useState<Song[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const suggestToken = useRef(0);

  // --- Library (local only) ---
  const [liked, setLiked] = useState<Song[]>(() => getLikedSongs());
  const [playlists, setPlaylists] = useState<Playlist[]>(() => getPlaylists());
  const [history, setHistory] = useState(() => getSavedHistory());
  const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null);
  const [showCreatePlaylist, setShowCreatePlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [renameValue, setRenameValue] = useState('');

  // --- Player ---
  const [queue, setQueue] = useState<Song[]>(() => getSavedQueue());
  const [queueIndex, setQueueIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => getSavedVolume());
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const [showFull, setShowFull] = useState(false);
  const [fullTab, setFullTab] = useState<FullTab>('player');
  const [lyrics, setLyrics] = useState<FetchLyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [playingFrom, setPlayingFrom] = useState<string | null>(null);

  // --- Autoplay (Up Next) ---
  const [autoplayOn, setAutoplayOnState] = useState<boolean>(() => getAutoplayOn());
  const [autoplaySongs, setAutoplaySongs] = useState<Song[]>([]);
  const [autoplayLoading, setAutoplayLoading] = useState(false);
  const autoplaySeed = useRef('');

  // --- Home: "More like <artist>" shelf, built from the last played song ---
  const [relatedShelf, setRelatedShelf] = useState<Shelf>(EMPTY_SHELF);
  const [relatedArtist, setRelatedArtist] = useState<string | null>(null);

  // --- Sheets / toast ---
  const [menuSong, setMenuSong] = useState<Song | null>(null);
  const [menuPlaylistId, setMenuPlaylistId] = useState<string | null>(null);
  const [addToPlaylistSong, setAddToPlaylistSong] = useState<Song | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const current: Song | null = queue[queueIndex] ?? null;
  const likedIds = new Set(liked.map((s) => s.id));
  const openPlaylist = playlists.find((p) => p.id === openPlaylistId) ?? null;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Restore last played track (paused) on first load.
  useEffect(() => {
    const last = getLastPlayedSong();
    if (last && queue.length === 0) {
      setQueue([last]);
      setQueueIndex(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist queue + last song.
  useEffect(() => {
    saveQueue(queue);
    if (current) saveLastPlayedSong(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, queueIndex]);

  // Apply saved volume once.
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Home shelves (each independent; a failed shelf just hides) ---
  useEffect(() => {
    let cancelled = false;
    searchSongs('Top Hits 2026', 0, 10)
      .then((res) => {
        if (!cancelled) setQuickPicks({ loading: false, error: null, songs: res.results });
      })
      .catch(() => {
        if (!cancelled) setQuickPicks({ loading: false, error: 'Quick picks unavailable.', songs: [] });
      });
    searchSongs('Bollywood Hits', 0, 10)
      .then((res) => {
        if (!cancelled) setCharts({ loading: false, error: null, songs: res.results });
      })
      .catch(() => {
        if (!cancelled) setCharts({ loading: false, error: 'Charts unavailable.', songs: [] });
      });
    searchYoutube('trending music')
      .then((page) => {
        if (!cancelled) setYtTrending({ loading: false, error: null, songs: page.results });
      })
      .catch(() => {
        if (!cancelled) setYtTrending({ loading: false, error: 'YouTube trending unavailable.', songs: [] });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // --- "More like <artist>" — Home re-personalises after playback ---
  const relatedFetchedFor = useRef('');
  useEffect(() => {
    if (!current) return;
    const artist = primaryArtistName(current);
    if (!artist || artist === 'Unknown artist') return;
    if (relatedFetchedFor.current === `${current.id}:${artist}`) return;
    relatedFetchedFor.current = `${current.id}:${artist}`;
    let cancelled = false;
    setRelatedArtist(artist);
    setRelatedShelf(EMPTY_SHELF);
    searchSongs(artist, 0, 10)
      .then((res) => {
        if (cancelled) return;
        setRelatedShelf({ loading: false, error: null, songs: res.results.filter((s) => s.id !== current.id) });
      })
      .catch(() => {
        if (!cancelled) setRelatedShelf({ loading: false, error: 'Unavailable.', songs: [] });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  // --- Autoplay: generate similar songs when the queue runs low ---
  useEffect(() => {
    if (!autoplayOn) {
      setAutoplaySongs([]);
      autoplaySeed.current = '';
      return;
    }
    if (!current) return;
    const remaining = queue.length - queueIndex - 1;
    if (remaining > 3) return;
    if (autoplaySeed.current === current.id && autoplaySongs.length > 0) return;
    const seed = current.id;
    autoplaySeed.current = seed;
    setAutoplayLoading(true);
    const artist = primaryArtistName(current);
    const queries = [artist, current.album?.name, 'Top Hits 2026'].filter(Boolean) as string[];
    void (async () => {
      let found: Song[] = [];
      for (const q of queries) {
        try {
          const res = await searchSongs(q, 0, 20);
          if (res.results.length > 0) {
            found = res.results;
            break;
          }
        } catch {
          // Try the next fallback query.
        }
      }
      if (autoplaySeed.current !== seed) return;
      const seen = new Set([...queue.map((s) => s.id), ...history.map((h) => h.song.id), seed]);
      setAutoplaySongs(found.filter((s) => !seen.has(s.id)).slice(0, 20));
      setAutoplayLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, queue.length, queueIndex, autoplayOn]);

  // --- As-you-type suggestions (debounced 300ms, max 6) ---
  useEffect(() => {
    const term = searchInput.trim();
    if (term.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      const token = ++suggestToken.current;
      void searchSongs(term, 0, 6)
        .then((res) => {
          if (token === suggestToken.current) setSuggestions(res.results);
        })
        .catch(() => {
          // Suggestions are best-effort — the full search still works.
        });
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);
  useEffect(() => {
    if (!showFull || fullTab !== 'lyrics' || !current) return;
    const token = ++lyricsToken.current;
    setLyrics(null);
    setLyricsLoading(true);
    fetchLyrics(current)
      .then((result) => {
        if (token === lyricsToken.current) setLyrics(result);
      })
      .catch(() => {
        if (token === lyricsToken.current) setLyrics({ lyrics: null, lines: [] });
      })
      .finally(() => {
        if (token === lyricsToken.current) setLyricsLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFull, fullTab, current?.id]);

  // --- Playback core ---
  const setAudioSrc = useCallback((url: string) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.src = url;
    audio.load();
    void audio.play().catch(() => {
      // play() rejection (e.g. interrupted by a newer load) is handled
      // by the audio error event / next resolve; don't spam the user.
    });
  }, []);

  const resolveAndPlay = useCallback(
    async (song: Song, token: number) => {
      setPlayError(null);
      if (song.source === 'jiosaavn') {
        let url = playableUrl(song);
        let resolved = song;
        if (!url) {
          try {
            resolved = await getSongDetails(song.id);
            url = playableUrl(resolved);
          } catch {
            url = undefined;
          }
        }
        if (token !== resolveToken.current) return;
        if (!url) {
          setPlayError('No playable stream was found for this track. Try another one.');
          setIsPlaying(false);
          return;
        }
        if (resolved !== song) {
          setQueue((prev) => prev.map((s) => (s.id === song.id ? resolved : s)));
        }
        setAudioSrc(url);
        return;
      }
      // YouTube track — lazy /formats resolution (3–6s). Fallback only.
      if (!song.youtubeId) {
        setPlayError('This YouTube result has no video id to resolve audio for.');
        setIsPlaying(false);
        return;
      }
      setLoadingAudio(true);
      const res = await getYoutubeAudioUrl(song.youtubeId);
      if (token !== resolveToken.current) return;
      setLoadingAudio(false);
      if (!res) {
        setPlayError(
          'Couldn’t load audio for this YouTube video — the backup audio link failed. Try a Songs result instead; JioSaavn streams play reliably.',
        );
        setIsPlaying(false);
        return;
      }
      setAudioSrc(res.audioUrl);
    },
    [setAudioSrc],
  );

  const playSong = useCallback(
    (song: Song, contextList?: Song[], contextName?: string) => {
      const list = contextList && contextList.length > 0 ? contextList : [song];
      const index = Math.max(0, list.findIndex((s) => s.id === song.id));
      const token = ++resolveToken.current;
      setQueue(list);
      setQueueIndex(index);
      setCurrentTime(0);
      setDuration(song.duration ?? 0);
      if (contextName) setPlayingFrom(contextName);
      setHistory(addSongToHistory(song));
      void resolveAndPlay(list[index], token);
    },
    [resolveAndPlay],
  );

  /** Move a queue row (drag reorder in Up Next) — playing index follows. */
  const moveQueue = useCallback(
    (from: number, to: number) => {
      if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
      const next = [...queue];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      let ni = queueIndex;
      if (from === queueIndex) ni = to;
      else if (from < queueIndex && to >= queueIndex) ni = queueIndex - 1;
      else if (from > queueIndex && to <= queueIndex) ni = queueIndex + 1;
      setQueue(next);
      setQueueIndex(ni);
    },
    [queue, queueIndex],
  );

  /** Remove a queue row. Removing the current track advances playback. */
  const removeQueueAt = useCallback(
    (index: number) => {
      if (index < 0 || index >= queue.length) return;
      const next = queue.filter((_, i) => i !== index);
      if (index === queueIndex) {
        if (next.length === 0) {
          setQueue([]);
          setQueueIndex(0);
          setIsPlaying(false);
          audioRef.current?.pause();
          return;
        }
        const target = Math.min(index, next.length - 1);
        const token = ++resolveToken.current;
        setQueue(next);
        setQueueIndex(target);
        setCurrentTime(0);
        setDuration(next[target].duration ?? 0);
        setHistory(addSongToHistory(next[target]));
        void resolveAndPlay(next[target], token);
        return;
      }
      setQueue(next);
      if (index < queueIndex) setQueueIndex(queueIndex - 1);
    },
    [queue, queueIndex, resolveAndPlay],
  );

  /** Play an autoplay-generated song: merge the generated list into the queue. */
  const playGenerated = useCallback(
    (song: Song) => {
      const merged = [...queue.slice(0, queueIndex + 1), ...autoplaySongs];
      const index = merged.findIndex((s) => s.id === song.id);
      if (index < 0) {
        playSong(song);
        return;
      }
      const token = ++resolveToken.current;
      setQueue(merged);
      setQueueIndex(index);
      setCurrentTime(0);
      setDuration(song.duration ?? 0);
      setPlayingFrom('Autoplay');
      setAutoplaySongs([]);
      autoplaySeed.current = '';
      setHistory(addSongToHistory(song));
      void resolveAndPlay(merged[index], token);
    },
    [queue, queueIndex, autoplaySongs, playSong, resolveAndPlay],
  );

  const toggleAutoplay = useCallback(() => {
    const next = !autoplayOn;
    setAutoplayOnState(next);
    saveAutoplayOn(next);
    if (!next) {
      setAutoplaySongs([]);
      autoplaySeed.current = '';
      showToast('Autoplay is now off');
    } else {
      showToast('Autoplay is now on');
    }
  }, [autoplayOn, showToast]);

  const playAt = useCallback(
    (index: number) => {
      if (index < 0 || index >= queue.length) return;
      const token = ++resolveToken.current;
      setQueueIndex(index);
      setCurrentTime(0);
      setDuration(queue[index].duration ?? 0);
      setHistory(addSongToHistory(queue[index]));
      void resolveAndPlay(queue[index], token);
    },
    [queue, resolveAndPlay],
  );

  const playNext = useCallback(() => {
    if (queue.length === 0) return;
    if (repeat === 'one') {
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        void audio.play().catch(() => undefined);
      }
      return;
    }
    if (shuffle) {
      let next = queueIndex;
      if (queue.length > 1) {
        do {
          next = Math.floor(Math.random() * queue.length);
        } while (next === queueIndex);
      }
      playAt(next);
      return;
    }
    if (queueIndex + 1 < queue.length) {
      playAt(queueIndex + 1);
      return;
    }
    if (repeat === 'all') {
      playAt(0);
      return;
    }
    setIsPlaying(false);
  }, [queue, queueIndex, repeat, shuffle, playAt]);

  const endedRef = useRef(playNext);
  endedRef.current = playNext;

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!current || !audio) return;
    if (audio.paused) {
      if (!audio.src) {
        const token = ++resolveToken.current;
        void resolveAndPlay(current, token);
        return;
      }
      void audio.play().catch(() => {
        setPlayError('Playback was blocked. Tap play again.');
      });
    } else {
      audio.pause();
    }
  }, [current, resolveAndPlay]);

  const playPrev = useCallback(() => {
    const audio = audioRef.current;
    if (!current) return;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (queueIndex > 0) playAt(queueIndex - 1);
  }, [current, queueIndex, playAt]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = seconds;
    setCurrentTime(seconds);
  }, []);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    setVolumeState(clamped);
    saveVolume(clamped);
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  // --- Media Session API: lock-screen / notification controls + background
  // playback on Android Chrome. Guarded inside the service — no-ops where
  // the browser has no mediaSession. Wired to the real <audio> element.
  useEffect(() => {
    setupMediaSessionHandlers({
      onPlay: () => {
        const audio = audioRef.current;
        if (audio && audio.paused && current) {
          void audio.play().catch(() => undefined);
        }
      },
      onPause: () => {
        audioRef.current?.pause();
      },
      onPrevious: playPrev,
      onNext: playNext,
      onSeekTo: seek,
      onSeekBy: (delta) => {
        const audio = audioRef.current;
        if (!audio) return;
        const next = Math.min(
          Math.max(0, audio.currentTime + delta),
          audio.duration || Number.POSITIVE_INFINITY,
        );
        audio.currentTime = next;
        setCurrentTime(next);
      },
    });
  }, [current, playPrev, playNext, seek]);

  // Keep the lock-screen metadata + play/pause state in sync with the track.
  useEffect(() => {
    updateMediaSession(current, isPlaying);
  }, [current, isPlaying]);

  const onAudioError = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !current) return;
    // Ignore errors from an interrupted load (a newer resolve replaced src).
    if (!audio.currentSrc) return;
    if (current.source === 'youtube') {
      setPlayError(
        'This YouTube audio link wouldn’t play in the browser. The backup link may be blocked — try a Songs result instead.',
      );
    } else {
      setPlayError('This track failed to play. Try another one.');
    }
    setIsPlaying(false);
    setLoadingAudio(false);
  }, [current]);

  // --- Search ---
  const runSongSearch = useCallback(
    async (q: string, page: number, append: boolean) => {
      setSearchLoading(true);
      setSearchError(null);
      try {
        const res = await searchSongs(q, page, 12);
        setSongResults((prev) => (append ? [...prev, ...res.results] : res.results));
        setSongPage(page);
        setSongHasMore(res.results.length >= 12);
      } catch (error) {
        if (!append) setSongResults([]);
        setSearchError(error instanceof Error ? error.message : 'Search failed.');
      } finally {
        setSearchLoading(false);
      }
    },
    [],
  );

  const runYoutubeSearch = useCallback(async (q: string, continuation?: string) => {
    setSearchLoading(true);
    setSearchError(null);
    try {
      const page = await searchYoutube(q, continuation);
      if (continuation) {
        setYtResults((prev) => [...prev, ...page.results]);
      } else {
        setYtResults(page.results);
      }
      setYtContinuation(page.nextPageToken);
      setYtLoadedFor(q);
    } catch (error) {
      if (!continuation) setYtResults([]);
      setSearchError(error instanceof Error ? error.message : 'YouTube search failed.');
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const runArtistSearch = useCallback(async (q: string) => {
    setSearchLoading(true);
    setSearchError(null);
    try {
      const res = await searchArtists(q, 0, 12);
      setArtistResults(res.results);
      setArtistsLoadedFor(q);
    } catch (error) {
      setArtistResults([]);
      setSearchError(error instanceof Error ? error.message : 'Artist search failed.');
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const runAlbumSearch = useCallback(async (q: string) => {
    setSearchLoading(true);
    setSearchError(null);
    try {
      const res = await searchAlbums(q, 0, 12);
      setAlbumResults(res.results);
      setAlbumsLoadedFor(q);
    } catch (error) {
      setAlbumResults([]);
      setSearchError(error instanceof Error ? error.message : 'Album search failed.');
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const submitSearch = useCallback(
    (raw: string) => {
      const q = raw.trim();
      if (!q) return;
      setQuery(q);
      setSearchFilter('songs');
      setShowSuggest(false);
      setSuggestions([]);
      setRecentSearches(addSearchQuery(q));
      setYtResults([]);
      setYtContinuation(undefined);
      setYtLoadedFor('');
      setArtistsLoadedFor('');
      setAlbumsLoadedFor('');
      void runSongSearch(q, 0, false);
    },
    [runSongSearch],
  );

  const switchSearchFilter = useCallback(
    (filter: SearchFilter) => {
      setSearchFilter(filter);
      if (!query) return;
      if (filter === 'youtube' && ytLoadedFor !== query) void runYoutubeSearch(query);
      if (filter === 'artists' && artistsLoadedFor !== query) void runArtistSearch(query);
      if (filter === 'albums' && albumsLoadedFor !== query) void runAlbumSearch(query);
    },
    [query, ytLoadedFor, artistsLoadedFor, albumsLoadedFor, runYoutubeSearch, runArtistSearch, runAlbumSearch],
  );

  // --- Library actions (all local) ---
  const toggleLike = useCallback(
    (song: Song) => {
      setLiked((prev) => {
        const exists = prev.some((s) => s.id === song.id);
        const updated = exists ? prev.filter((s) => s.id !== song.id) : [song, ...prev];
        saveLikedSongs(updated);
        showToast(exists ? 'Removed from Liked songs' : 'Added to Liked songs');
        return updated;
      });
    },
    [showToast],
  );

  const createPlaylist = useCallback(
    (name: string) => {
      const clean = name.trim().slice(0, 60);
      if (!clean) return;
      const pl: Playlist = { id: newPlaylistId(), name: clean, createdAt: Date.now(), updatedAt: Date.now(), songs: [] };
      setPlaylists((prev) => {
        const updated = [pl, ...prev];
        savePlaylists(updated);
        return updated;
      });
      setNewPlaylistName('');
      setShowCreatePlaylist(false);
      showToast(`Playlist “${clean}” created`);
    },
    [showToast],
  );

  const renamePlaylist = useCallback(
    (id: string, name: string) => {
      const clean = name.trim().slice(0, 60);
      if (!clean) return;
      setPlaylists((prev) => {
        const updated = prev.map((p) => (p.id === id ? { ...p, name: clean, updatedAt: Date.now() } : p));
        savePlaylists(updated);
        return updated;
      });
      showToast('Playlist renamed');
    },
    [showToast],
  );

  const deletePlaylist = useCallback(
    (id: string) => {
      setPlaylists((prev) => {
        const updated = prev.filter((p) => p.id !== id);
        savePlaylists(updated);
        return updated;
      });
      setOpenPlaylistId(null);
      showToast('Playlist deleted');
    },
    [showToast],
  );

  const addSongToPlaylist = useCallback(
    (song: Song, playlistId: string) => {
      setPlaylists((prev) => {
        const updated = prev.map((p) => {
          if (p.id !== playlistId) return p;
          if (p.songs.some((s) => s.id === song.id)) return p;
          return { ...p, songs: [...p.songs, song], updatedAt: Date.now() };
        });
        savePlaylists(updated);
        return updated;
      });
      setAddToPlaylistSong(null);
      showToast('Added to playlist');
    },
    [showToast],
  );

  const removeSongFromPlaylist = useCallback(
    (songId: string, playlistId: string) => {
      setPlaylists((prev) => {
        const updated = prev.map((p) =>
          p.id === playlistId ? { ...p, songs: p.songs.filter((s) => s.id !== songId), updatedAt: Date.now() } : p,
        );
        savePlaylists(updated);
        return updated;
      });
      showToast('Removed from playlist');
    },
    [showToast],
  );

  const playNextInQueue = useCallback(
    (song: Song) => {
      if (!current) {
        playSong(song);
        return;
      }
      setQueue((prev) => {
        const next = [...prev];
        next.splice(queueIndex + 1, 0, song);
        return next;
      });
      showToast('Will play next');
    },
    [current, queueIndex, playSong, showToast],
  );

  const addToQueueEnd = useCallback(
    (song: Song) => {
      setQueue((prev) => {
        const next = [...prev, song];
        return next;
      });
      showToast('Added to queue');
    },
    [showToast],
  );

  const openMenu = (song: Song, playlistId?: string) => {
    setMenuSong(song);
    setMenuPlaylistId(playlistId ?? null);
  };

  const shufflePlay = (songs: Song[]) => {
    if (songs.length === 0) return;
    const shuffled = [...songs].sort(() => Math.random() - 0.5);
    playSong(shuffled[0], shuffled);
  };

  const goSearch = (q: string) => {
    setSearchInput(q);
    setTab('search');
    submitSearch(q);
  };

  // Horizontal artwork-card shelf (YouTube Music home layout) with
  // Play all + Shuffle in the section header, a "More" pill, and
  // Previous/Next arrows that PAGE the carousel by one screen.
  const pageShelf = (key: string, dir: 1 | -1) => {
    const el = shelfRefs.current[key];
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth, behavior: 'smooth' });
  };

  const renderShelf = (shelf: Shelf, title: string, sub: string, keyPrefix: string, moreQuery: string) => {
    if (!shelf.loading && shelf.songs.length === 0) return null;
    return (
      <section className="section">
        <div className="section-head">
          <h2>{title}</h2>
          <span className="sub">{sub}</span>
          {!shelf.loading && shelf.songs.length > 0 ? (
            <span className="section-actions">
              <button type="button" className="more-pill" onClick={() => goSearch(moreQuery)}>
                More
              </button>
              <button
                type="button"
                className="shelf-nav-btn"
                aria-label={`Previous: ${title}`}
                onClick={() => pageShelf(keyPrefix, -1)}
              >
                <ChevronLeft />
              </button>
              <button
                type="button"
                className="shelf-nav-btn"
                aria-label={`Next: ${title}`}
                onClick={() => pageShelf(keyPrefix, 1)}
              >
                <ChevronRight />
              </button>
              <button
                type="button"
                className="play-all-btn"
                aria-label={`Play all: ${title}`}
                onClick={() => playSong(shelf.songs[0], shelf.songs, title)}
              >
                <Play size={15} /> Play all
              </button>
              <button
                type="button"
                className="icon-btn small"
                aria-label={`Shuffle play: ${title}`}
                onClick={() => shufflePlay(shelf.songs)}
              >
                <Shuffle size={19} />
              </button>
            </span>
          ) : null}
        </div>
        {shelf.loading ? (
          <div className="spinner"><span className="spin" />&nbsp;Loading…</div>
        ) : (
          <div
            className="shelf-scroll"
            ref={(el) => {
              shelfRefs.current[keyPrefix] = el;
            }}
          >
            {shelf.songs.map((song) => (
              <ShelfCard
                key={`${keyPrefix}-${song.id}`}
                song={song}
                isCurrent={current?.id === song.id}
                isPlaying={isPlaying}
                onPlay={(s) => playSong(s, shelf.songs, title)}
                onMenu={(s) => openMenu(s)}
              />
            ))}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="app">
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => endedRef.current()}
        onError={onAudioError}
      />

      <header className="topbar">
        <button
          type="button"
          className="logo"
          aria-label="YT Music Clone — go home"
          onClick={() => {
            setTab('home');
            setOpenPlaylistId(null);
          }}
        >
          <span className="logo-badge">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
          </span>
          <span>
            YouTube <em>Music</em>
          </span>
        </button>
        <span className="topbar-spacer" />
        <button
          type="button"
          className="icon-btn"
          aria-label="Search"
          onClick={() => setTab('search')}
        >
          <Search />
        </button>
      </header>

      <main className={`content${current ? '' : ' no-player'}`}>
        {tab === 'home' ? (
          <>
            <div className="section-head" style={{ padding: '18px 16px 0' }}>
              <h2>Moods &amp; genres</h2>
              <span className="sub">Pick a vibe</span>
            </div>
            <div className="chip-row">
              {MOOD_CHIPS.map((chip) => (
                <button key={chip} type="button" className="chip" onClick={() => goSearch(chip)}>
                  {chip}
                </button>
              ))}
            </div>

            {history.length > 0 ? (
              <section className="section">
                <div className="section-head">
                  <h2>Jump back in</h2>
                  <span className="sub">Recently played</span>
                  <span className="section-actions">
                    <button
                      type="button"
                      className="play-all-btn"
                      aria-label="Play all recently played"
                      onClick={() => playSong(history[0].song, history.map((h) => h.song), 'Jump back in')}
                    >
                      <Play size={15} /> Play all
                    </button>
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-label="Shuffle recently played"
                      onClick={() => shufflePlay(history.map((h) => h.song))}
                    >
                      <Shuffle size={19} />
                    </button>
                  </span>
                </div>
                <div className="shelf-scroll">
                  {history.slice(0, 10).map((item) => (
                    <ShelfCard
                      key={`hist-${item.song.id}`}
                      song={item.song}
                      isCurrent={current?.id === item.song.id}
                      isPlaying={isPlaying}
                      onPlay={(s) => playSong(s, history.map((h) => h.song), 'Jump back in')}
                      onMenu={(s) => openMenu(s)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {relatedArtist && relatedShelf.songs.length > 0
              ? renderShelf(relatedShelf, `More like ${relatedArtist}`, 'Because you played them', 'rel', relatedArtist)
              : null}

            {renderShelf(quickPicks, 'Quick picks', 'Made for you', 'qp', 'Top Hits 2026')}
            {renderShelf(charts, 'Charts', 'Top songs right now', 'ch', 'Bollywood Hits')}
            {renderShelf(ytTrending, 'Trending on YouTube', 'What everyone is watching', 'yt', 'trending music')}
          </>
        ) : null}

        {tab === 'explore' ? (
          <Explore
            current={current}
            isPlaying={isPlaying}
            onPlay={(s, list, name) => playSong(s, list, name)}
            onMenu={(s) => openMenu(s)}
            onSearch={(q) => goSearch(q)}
          />
        ) : null}

        {tab === 'search' ? (
          <>
            <div className="search-wrap">
              <form
                className="searchbar"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitSearch(searchInput);
                }}
              >
                <Search size={20} />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onFocus={() => setShowSuggest(true)}
                  onBlur={() => window.setTimeout(() => setShowSuggest(false), 150)}
                  placeholder="Search songs, artists, albums"
                  aria-label="Search songs, artists, albums"
                />
                {searchInput ? (
                  <button type="button" aria-label="Clear search" onClick={() => setSearchInput('')}>
                    <X size={18} />
                  </button>
                ) : null}
              </form>

              {/* As-you-type suggestions: recent searches first, then live matches. */}
              {showSuggest && searchInput.trim().length >= 2 ? (
                (() => {
                  const term = searchInput.trim().toLowerCase();
                  const recentMatches = recentSearches.filter((t) => t.toLowerCase().includes(term)).slice(0, 3);
                  if (recentMatches.length === 0 && suggestions.length === 0) return null;
                  return (
                    <div className="suggest-drop" role="listbox" aria-label="Search suggestions">
                      {recentMatches.length > 0 ? (
                        <>
                          <div className="suggest-head">Recent</div>
                          {recentMatches.map((t) => (
                            <button
                              key={`rs-${t}`}
                              type="button"
                              className="suggest-row"
                              onClick={() => submitSearch(t)}
                            >
                              <History size={18} />
                              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t}</span>
                            </button>
                          ))}
                        </>
                      ) : null}
                      {suggestions.length > 0 ? (
                        <>
                          <div className="suggest-head">Songs</div>
                          {suggestions.slice(0, 6).map((song) => (
                            <button
                              key={`sg-${song.id}`}
                              type="button"
                              className="suggest-row"
                              onClick={() => {
                                setShowSuggest(false);
                                playSong(song, suggestions, 'Search results');
                              }}
                            >
                              {song.artwork ? (
                                <img src={song.artwork} alt="" style={{ width: 36, height: 36, borderRadius: 6, objectFit: 'cover', flex: 'none' }} />
                              ) : (
                                <Music2 size={18} />
                              )}
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{song.name}</span>
                                <span className="suggest-sub" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  Song • {artistLine(song)}
                                </span>
                              </span>
                            </button>
                          ))}
                        </>
                      ) : null}
                    </div>
                  );
                })()
              ) : null}
            </div>

            <div className="chip-row">
              {(['songs', 'youtube', 'artists', 'albums'] as SearchFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`chip${searchFilter === f ? ' active' : ''}`}
                  onClick={() => switchSearchFilter(f)}
                >
                  {f === 'songs' ? 'Songs' : f === 'youtube' ? 'YouTube' : f === 'artists' ? 'Artists' : 'Albums'}
                </button>
              ))}
              {searchFilter !== 'songs' ? (
                <button
                  type="button"
                  className="chip"
                  aria-label="Clear filters"
                  onClick={() => switchSearchFilter('songs')}
                >
                  ✕ Clear filters
                </button>
              ) : null}
            </div>

            {searchFilter === 'youtube' ? <div className="notice-banner">{YT_NOTE}</div> : null}

            {!query ? (
              <section className="section">
                <div className="section-head"><h2>Recent searches</h2></div>
                {recentSearches.map((term) => (
                  <div key={term} className="song-row" style={{ cursor: 'default' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput(term);
                        submitSearch(term);
                      }}
                      style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left' }}
                    >
                      <span className="thumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)' }}>
                        <History size={20} />
                      </span>
                      <span className="song-meta">
                        <span className="song-title" style={{ display: 'block' }}>{term}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-label={`Remove ${term} from recent searches`}
                      onClick={() => setRecentSearches(removeSearchQuery(term))}
                    >
                      <X size={18} />
                    </button>
                  </div>
                ))}
                <div className="empty">
                  <div className="big">Find your next favourite</div>
                  <p>Search JioSaavn songs, or switch to the YouTube tab for video results.</p>
                </div>
              </section>
            ) : (
              <>
                {searchError ? <div className="error-banner">{searchError}</div> : null}
                {searchLoading &&
                (searchFilter === 'songs' ? songResults.length === 0
                  : searchFilter === 'youtube' ? ytResults.length === 0
                  : searchFilter === 'artists' ? artistResults.length === 0
                  : albumResults.length === 0) ? (
                  <div className="spinner"><span className="spin" />&nbsp;Searching…</div>
                ) : null}

                {searchFilter === 'songs' ? (
                  <section className="section">
                    {songResults.map((song) => (
                      <SongRow
                        key={`sr-${song.id}`}
                        song={song}
                        isCurrent={current?.id === song.id}
                        isPlaying={isPlaying}
                        isLiked={likedIds.has(song.id)}
                        onPlay={(s) => playSong(s, songResults, 'Search results')}
                        onToggleLike={toggleLike}
                        onMenu={(s) => openMenu(s)}
                      />
                    ))}
                    {!searchLoading && songResults.length === 0 && !searchError ? (
                      <div className="empty">
                        <div className="big">No results for “{query}”</div>
                        <p>Check the spelling, or try the YouTube tab.</p>
                      </div>
                    ) : null}
                    {songHasMore ? (
                      <button
                        type="button"
                        className="load-more"
                        disabled={searchLoading}
                        onClick={() => void runSongSearch(query, songPage + 1, true)}
                      >
                        {searchLoading ? 'Loading…' : 'Load more'}
                      </button>
                    ) : null}
                  </section>
                ) : searchFilter === 'youtube' ? (
                  <section className="section">
                    {ytResults.map((song) => (
                      <SongRow
                        key={`yt-${song.id}`}
                        song={song}
                        isCurrent={current?.id === song.id}
                        isPlaying={isPlaying}
                        isLiked={likedIds.has(song.id)}
                        onPlay={(s) => playSong(s, ytResults, 'Search results')}
                        onToggleLike={toggleLike}
                        onMenu={(s) => openMenu(s)}
                      />
                    ))}
                    {!searchLoading && ytResults.length === 0 && !searchError ? (
                      <div className="empty">
                        <div className="big">No YouTube results for “{query}”</div>
                        <p>The YouTube service may be down — try the Songs tab.</p>
                      </div>
                    ) : null}
                    {ytContinuation ? (
                      <button
                        type="button"
                        className="load-more"
                        disabled={searchLoading}
                        onClick={() => void runYoutubeSearch(query, ytContinuation)}
                      >
                        {searchLoading ? 'Loading…' : 'Load more'}
                      </button>
                    ) : null}
                  </section>
                ) : searchFilter === 'artists' ? (
                  <section className="section">
                    {artistResults.map((artist) => (
                      <button
                        key={artist.id ?? artist.name}
                        type="button"
                        className="rank-row"
                        onClick={() => {
                          setSearchInput(artist.name);
                          submitSearch(artist.name);
                        }}
                      >
                        {artist.artwork ? (
                          <img className="rank-avatar" src={artist.artwork} alt="" loading="lazy" />
                        ) : (
                          <span className="rank-avatar-fallback"><Music2 size={20} /></span>
                        )}
                        <span className="song-meta">
                          <span className="song-title" style={{ display: 'block' }}>{artist.name}</span>
                          <span className="song-sub" style={{ display: 'block' }}>{artist.role ?? 'Artist'}</span>
                        </span>
                      </button>
                    ))}
                    {!searchLoading && artistResults.length === 0 && !searchError ? (
                      <div className="empty">
                        <div className="big">No artists for “{query}”</div>
                        <p>Check the spelling, or try the Songs tab.</p>
                      </div>
                    ) : null}
                  </section>
                ) : (
                  <section className="section">
                    {albumResults.map((album) => (
                      <button
                        key={album.id ?? album.name}
                        type="button"
                        className="rank-row"
                        onClick={() => {
                          setSearchInput(album.name);
                          submitSearch(album.name);
                        }}
                      >
                        {album.artwork ? (
                          <img className="playlist-cover" src={album.artwork} alt="" loading="lazy" />
                        ) : (
                          <span className="playlist-cover-fallback"><Music2 size={20} /></span>
                        )}
                        <span className="song-meta">
                          <span className="song-title" style={{ display: 'block' }}>{album.name}</span>
                          <span className="song-sub" style={{ display: 'block' }}>
                            {[album.artist, album.year].filter(Boolean).join(' • ') || 'Album'}
                          </span>
                        </span>
                      </button>
                    ))}
                    {!searchLoading && albumResults.length === 0 && !searchError ? (
                      <div className="empty">
                        <div className="big">No albums for “{query}”</div>
                        <p>Check the spelling, or try the Songs tab.</p>
                      </div>
                    ) : null}
                  </section>
                )}
              </>
            )}
          </>
        ) : null}

        {tab === 'library' ? (
          openPlaylist ? (
            <section className="section">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setOpenPlaylistId(null)}
                style={{ marginBottom: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <ChevronLeft size={16} /> All playlists
              </button>
              <div className="section-head">
                <h2>{openPlaylist.name}</h2>
                <span className="sub">{openPlaylist.songs.length} songs</span>
              </div>
              <div className="sheet-input-row" style={{ paddingLeft: 0, paddingRight: 0 }}>
                <input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  placeholder="Rename playlist"
                  aria-label="Rename playlist"
                />
                <button
                  type="button"
                  className="btn-red"
                  disabled={!renameValue.trim() || renameValue.trim() === openPlaylist.name}
                  onClick={() => renamePlaylist(openPlaylist.id, renameValue)}
                >
                  Rename
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <button type="button" className="btn-red" onClick={() => shufflePlay(openPlaylist.songs)} disabled={openPlaylist.songs.length === 0}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Shuffle size={16} /> Shuffle play</span>
                </button>
                <button type="button" className="btn-ghost" onClick={() => deletePlaylist(openPlaylist.id)}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Trash2 size={16} /> Delete</span>
                </button>
              </div>
              {openPlaylist.songs.length === 0 ? (
                <div className="empty">
                  <div className="big">This playlist is empty</div>
                  <p>Tap ⋮ on any song, then “Add to playlist”, to add songs here.</p>
                </div>
              ) : (
                openPlaylist.songs.map((song) => (
                  <SongRow
                    key={`pl-${song.id}`}
                    song={song}
                    isCurrent={current?.id === song.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.has(song.id)}
                    onPlay={(s) => playSong(s, openPlaylist.songs, openPlaylist.name)}
                    onToggleLike={toggleLike}
                    onMenu={(s) => openMenu(s, openPlaylist.id)}
                  />
                ))
              )}
            </section>
          ) : (
            <>
              <section className="section">
                <div className="section-head"><h2>Your library</h2></div>
                <div className="notice-banner" style={{ margin: '0 0 8px' }}>
                  No sign-in needed — playlists, likes and history are saved only in this browser, on this device.
                </div>
                <button
                  type="button"
                  className="lib-row"
                  onClick={() => {
                    if (liked.length > 0) playSong(liked[0], liked, 'Liked songs');
                  }}
                >
                  <span className="lib-icon red"><Heart fill="currentColor" /></span>
                  <span className="song-meta">
                    <span className="lib-title" style={{ display: 'block' }}>Liked songs</span>
                    <span className="lib-sub" style={{ display: 'block' }}>{liked.length} songs</span>
                  </span>
                  {liked.length > 0 ? <Play size={20} /> : null}
                </button>
                <button
                  type="button"
                  className="lib-row"
                  onClick={() => setShowCreatePlaylist(true)}
                >
                  <span className="lib-icon"><Plus /></span>
                  <span className="song-meta">
                    <span className="lib-title" style={{ display: 'block' }}>New playlist</span>
                    <span className="lib-sub" style={{ display: 'block' }}>Create your own mix</span>
                  </span>
                </button>
              </section>

              {liked.length > 0 ? (
                <section className="section">
                  <div className="section-head"><h2>Liked songs</h2><span className="sub">{liked.length}</span></div>
                  {liked.slice(0, 8).map((song) => (
                    <SongRow
                      key={`lk-${song.id}`}
                      song={song}
                      isCurrent={current?.id === song.id}
                      isPlaying={isPlaying}
                      isLiked
                      onPlay={(s) => playSong(s, liked, 'Liked songs')}
                      onToggleLike={toggleLike}
                      onMenu={(s) => openMenu(s)}
                    />
                  ))}
                </section>
              ) : null}

              <section className="section">
                <div className="section-head">
                  <h2>Playlists</h2>
                  <span className="sub">{playlists.length}</span>
                </div>
                {playlists.length === 0 ? (
                  <div className="empty">
                    <div className="big">No playlists yet</div>
                    <p>Create one above, or tap ⋮ on any song and choose “Add to playlist”.</p>
                  </div>
                ) : (
                  playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      className="lib-row"
                      onClick={() => {
                        setOpenPlaylistId(pl.id);
                        setRenameValue(pl.name);
                      }}
                    >
                      {pl.songs[0]?.artwork ? (
                        <img className="playlist-cover" src={pl.songs[0].artwork} alt="" />
                      ) : (
                        <span className="playlist-cover-fallback"><ListMusic size={22} /></span>
                      )}
                      <span className="song-meta">
                        <span className="lib-title" style={{ display: 'block' }}>{pl.name}</span>
                        <span className="lib-sub" style={{ display: 'block' }}>
                          Playlist • {pl.songs.length} songs
                        </span>
                      </span>
                    </button>
                  ))
                )}
              </section>

              {history.length > 0 ? (
                <section className="section">
                  <div className="section-head">
                    <h2>History</h2>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => {
                        clearHistory();
                        setHistory([]);
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  {history.slice(0, 10).map((item) => (
                    <SongRow
                      key={`lh-${item.song.id}`}
                      song={item.song}
                      isCurrent={current?.id === item.song.id}
                      isPlaying={isPlaying}
                      isLiked={likedIds.has(item.song.id)}
                      onPlay={(s) => playSong(s, history.map((h) => h.song), 'History')}
                      onToggleLike={toggleLike}
                      onMenu={(s) => openMenu(s)}
                    />
                  ))}
                </section>
              ) : null}
            </>
          )
        ) : null}
      </main>

      {/* Bottom stack: mini player + nav */}
      <div className="bottom-stack">
        {current ? (
          <Player
            current={current}
            isPlaying={isPlaying}
            loadingAudio={loadingAudio}
            playError={playError}
            currentTime={currentTime}
            duration={duration}
            volume={volume}
            shuffle={shuffle}
            repeat={repeat}
            queue={queue}
            queueIndex={queueIndex}
            isLiked={likedIds.has(current.id)}
            showFull={showFull}
            fullTab={fullTab}
            lyrics={lyrics}
            lyricsLoading={lyricsLoading}
            playingFrom={playingFrom}
            autoplayOn={autoplayOn}
            autoplaySongs={autoplaySongs}
            autoplayLoading={autoplayLoading}
            onToggleAutoplay={toggleAutoplay}
            onPlayGenerated={playGenerated}
            onMoveQueue={moveQueue}
            onRemoveQueue={removeQueueAt}
            onTogglePlay={togglePlay}
            onNext={playNext}
            onPrev={playPrev}
            onSeek={seek}
            onVolume={setVolume}
            onToggleShuffle={() => setShuffle((v) => !v)}
            onCycleRepeat={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
            onToggleLike={() => toggleLike(current)}
            onOpenFull={() => {
              setFullTab('player');
              setShowFull(true);
            }}
            onCloseFull={() => setShowFull(false)}
            onSetFullTab={setFullTab}
            onPlayAt={playAt}
            onMenu={(s) => openMenu(s)}
          />
        ) : null}
        <nav className="bottom-nav" aria-label="Main">
          <button type="button" className={`nav-item${tab === 'home' ? ' active' : ''}`} onClick={() => setTab('home')}>
            <Home /> Home
          </button>
          <button type="button" className={`nav-item${tab === 'explore' ? ' active' : ''}`} onClick={() => setTab('explore')}>
            <Compass /> Explore
          </button>
          <button type="button" className={`nav-item${tab === 'library' ? ' active' : ''}`} onClick={() => setTab('library')}>
            <Library /> Library
          </button>
        </nav>
      </div>

      {/* Song overflow menu */}
      {menuSong ? (
        <div className="sheet-backdrop" onClick={() => setMenuSong(null)}>
          <div className="sheet" role="dialog" aria-label="Song options" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-title">{menuSong.name}</div>
            <div style={{ padding: '0 20px 8px', color: 'var(--text-2)', fontSize: 13 }}>{artistLine(menuSong)}</div>
            <button type="button" className="sheet-row" onClick={() => { playNextInQueue(menuSong); setMenuSong(null); }}>
              <ListPlus /> Play next
            </button>
            <button type="button" className="sheet-row" onClick={() => { addToQueueEnd(menuSong); setMenuSong(null); }}>
              <ListMusic /> Add to queue
            </button>
            <button type="button" className="sheet-row" onClick={() => { setAddToPlaylistSong(menuSong); setMenuSong(null); }}>
              <Plus /> Add to playlist
            </button>
            <button
              type="button"
              className="sheet-row"
              onClick={() => {
                toggleLike(menuSong);
                setMenuSong(null);
              }}
            >
              <Heart /> {likedIds.has(menuSong.id) ? 'Remove from Liked songs' : 'Add to Liked songs'}
            </button>
            {queue.findIndex((s) => s.id === menuSong.id) >= 0 ? (
              <button
                type="button"
                className="sheet-row danger"
                onClick={() => {
                  removeQueueAt(queue.findIndex((s) => s.id === menuSong.id));
                  setMenuSong(null);
                }}
              >
                <Trash2 /> Remove from queue
              </button>
            ) : null}
            {menuPlaylistId ? (
              <button
                type="button"
                className="sheet-row danger"
                onClick={() => {
                  removeSongFromPlaylist(menuSong.id, menuPlaylistId);
                  setMenuSong(null);
                }}
              >
                <Trash2 /> Remove from this playlist
              </button>
            ) : null}
            <button type="button" className="sheet-row" onClick={() => setMenuSong(null)}>
              <X /> Close
            </button>
          </div>
        </div>
      ) : null}

      {/* Add to playlist sheet */}
      {addToPlaylistSong ? (
        <div className="sheet-backdrop" onClick={() => setAddToPlaylistSong(null)}>
          <div className="sheet" role="dialog" aria-label="Add to playlist" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-title">Add to playlist</div>
            <div style={{ padding: '0 20px 8px', color: 'var(--text-2)', fontSize: 13 }}>{addToPlaylistSong.name}</div>
            {playlists.length === 0 ? (
              <div className="empty">
                <div className="big">No playlists yet</div>
                <p>Create your first playlist below.</p>
              </div>
            ) : (
              playlists.map((pl) => (
                <button key={pl.id} type="button" className="sheet-row" onClick={() => addSongToPlaylist(addToPlaylistSong, pl.id)}>
                  <ListMusic /> {pl.name} <span style={{ color: 'var(--text-2)', fontSize: 13 }}>· {pl.songs.length} songs</span>
                </button>
              ))
            )}
            <div className="sheet-input-row">
              <input
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist name"
                aria-label="New playlist name"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') createPlaylist(newPlaylistName);
                }}
              />
              <button type="button" className="btn-red" disabled={!newPlaylistName.trim()} onClick={() => createPlaylist(newPlaylistName)}>
                Create
              </button>
            </div>
            <button type="button" className="sheet-row" onClick={() => setAddToPlaylistSong(null)}>
              <X /> Close
            </button>
          </div>
        </div>
      ) : null}

      {/* Create playlist sheet */}
      {showCreatePlaylist ? (
        <div className="sheet-backdrop" onClick={() => setShowCreatePlaylist(false)}>
          <div className="sheet" role="dialog" aria-label="Create playlist" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-title">New playlist</div>
            <div className="sheet-input-row">
              <input
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Playlist name"
                aria-label="Playlist name"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') createPlaylist(newPlaylistName);
                }}
              />
              <button type="button" className="btn-red" disabled={!newPlaylistName.trim()} onClick={() => createPlaylist(newPlaylistName)}>
                Create
              </button>
            </div>
            <button type="button" className="sheet-row" onClick={() => setShowCreatePlaylist(false)}>
              <X /> Cancel
            </button>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast" role="status">{toast}</div> : null}

      {/* Empty state when nothing is playing yet */}
      {!current && tab === 'home' && quickPicks.songs.length === 0 && !quickPicks.loading ? (
        <div className="empty">
          <Music2 size={28} style={{ margin: '0 auto 10px' }} />
          <div className="big">Music isn’t loading</div>
          <p>The music service didn’t answer. Check your connection and reload the page.</p>
        </div>
      ) : null}
    </div>
  );
}
