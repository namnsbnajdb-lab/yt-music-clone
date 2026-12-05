import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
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
import type { Playlist, RepeatMode, Song } from './types';
import { getSongDetails, playableUrl, searchSongs, artistLine } from './services/musicApi';
import { getYoutubeAudioUrl, searchYoutube } from './services/youtubeApi';
import { fetchLyrics, type FetchLyricsResult } from './services/lyricsApi';
import {
  addSearchQuery,
  addSongToHistory,
  clearHistory,
  getLastPlayedSong,
  getLikedSongs,
  getPlaylists,
  getSavedHistory,
  getSavedQueue,
  getSavedSearches,
  getSavedVolume,
  newPlaylistId,
  removeSearchQuery,
  saveLikedSongs,
  savePlaylists,
  saveQueue,
  saveLastPlayedSong,
  saveVolume,
} from './services/storage';
import { SongRow } from './components/SongRow';
import { ShelfCard } from './components/ShelfCard';
import { Player, type FullTab } from './components/Player';

type Tab = 'home' | 'search' | 'library';
type SearchSource = 'songs' | 'youtube';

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

  const [tab, setTab] = useState<Tab>('home');

  // --- Home shelves ---
  const [quickPicks, setQuickPicks] = useState<Shelf>(EMPTY_SHELF);
  const [charts, setCharts] = useState<Shelf>(EMPTY_SHELF);
  const [ytTrending, setYtTrending] = useState<Shelf>(EMPTY_SHELF);

  // --- Search ---
  const [query, setQuery] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchSource, setSearchSource] = useState<SearchSource>('songs');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [songResults, setSongResults] = useState<Song[]>([]);
  const [songPage, setSongPage] = useState(0);
  const [songHasMore, setSongHasMore] = useState(false);
  const [ytResults, setYtResults] = useState<Song[]>([]);
  const [ytContinuation, setYtContinuation] = useState<string | undefined>(undefined);
  const [ytLoadedFor, setYtLoadedFor] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getSavedSearches());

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

  // --- Lyrics: fetch when the Lyrics tab is opened for the current song ---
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
    (song: Song, contextList?: Song[]) => {
      const list = contextList && contextList.length > 0 ? contextList : [song];
      const index = Math.max(0, list.findIndex((s) => s.id === song.id));
      const token = ++resolveToken.current;
      setQueue(list);
      setQueueIndex(index);
      setCurrentTime(0);
      setDuration(song.duration ?? 0);
      setHistory(addSongToHistory(song));
      void resolveAndPlay(list[index], token);
    },
    [resolveAndPlay],
  );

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

  const submitSearch = useCallback(
    (raw: string) => {
      const q = raw.trim();
      if (!q) return;
      setQuery(q);
      setSearchSource('songs');
      setRecentSearches(addSearchQuery(q));
      setYtResults([]);
      setYtContinuation(undefined);
      setYtLoadedFor('');
      void runSongSearch(q, 0, false);
    },
    [runSongSearch],
  );

  const switchSearchSource = useCallback(
    (source: SearchSource) => {
      setSearchSource(source);
      if (source === 'youtube' && query && ytLoadedFor !== query) {
        void runYoutubeSearch(query);
      }
    },
    [query, ytLoadedFor, runYoutubeSearch],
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
  // Play all + Shuffle in the section header.
  const renderShelf = (shelf: Shelf, title: string, sub: string, keyPrefix: string) => {
    if (!shelf.loading && shelf.songs.length === 0) return null;
    return (
      <section className="section">
        <div className="section-head">
          <h2>{title}</h2>
          <span className="sub">{sub}</span>
          {!shelf.loading && shelf.songs.length > 0 ? (
            <span className="section-actions">
              <button
                type="button"
                className="play-all-btn"
                aria-label={`Play all: ${title}`}
                onClick={() => playSong(shelf.songs[0], shelf.songs)}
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
          <div className="shelf-scroll">
            {shelf.songs.map((song) => (
              <ShelfCard
                key={`${keyPrefix}-${song.id}`}
                song={song}
                isCurrent={current?.id === song.id}
                isPlaying={isPlaying}
                onPlay={(s) => playSong(s, shelf.songs)}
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
                      onClick={() => playSong(history[0].song, history.map((h) => h.song))}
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
                      onPlay={(s) => playSong(s, history.map((h) => h.song))}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {renderShelf(quickPicks, 'Quick picks', 'Made for you', 'qp')}
            {renderShelf(charts, 'Charts', 'Top songs right now', 'ch')}
            {renderShelf(ytTrending, 'Trending on YouTube', 'What everyone is watching', 'yt')}
          </>
        ) : null}

        {tab === 'search' ? (
          <>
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
                placeholder="Search songs, artists, albums"
                aria-label="Search songs, artists, albums"
              />
              {searchInput ? (
                <button type="button" aria-label="Clear search" onClick={() => setSearchInput('')}>
                  <X size={18} />
                </button>
              ) : null}
            </form>

            <div className="chip-row">
              <button
                type="button"
                className={`chip${searchSource === 'songs' ? ' active' : ''}`}
                onClick={() => switchSearchSource('songs')}
              >
                Songs
              </button>
              <button
                type="button"
                className={`chip${searchSource === 'youtube' ? ' active' : ''}`}
                onClick={() => switchSearchSource('youtube')}
              >
                YouTube
              </button>
            </div>

            {searchSource === 'youtube' ? <div className="notice-banner">{YT_NOTE}</div> : null}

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
                {searchLoading && (searchSource === 'songs' ? songResults.length === 0 : ytResults.length === 0) ? (
                  <div className="spinner"><span className="spin" />&nbsp;Searching…</div>
                ) : null}

                {searchSource === 'songs' ? (
                  <section className="section">
                    {songResults.map((song) => (
                      <SongRow
                        key={`sr-${song.id}`}
                        song={song}
                        isCurrent={current?.id === song.id}
                        isPlaying={isPlaying}
                        isLiked={likedIds.has(song.id)}
                        onPlay={(s) => playSong(s, songResults)}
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
                ) : (
                  <section className="section">
                    {ytResults.map((song) => (
                      <SongRow
                        key={`yt-${song.id}`}
                        song={song}
                        isCurrent={current?.id === song.id}
                        isPlaying={isPlaying}
                        isLiked={likedIds.has(song.id)}
                        onPlay={(s) => playSong(s, ytResults)}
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
                    onPlay={(s) => playSong(s, openPlaylist.songs)}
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
                    if (liked.length > 0) playSong(liked[0], liked);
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
                      onPlay={(s) => playSong(s, liked)}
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
                      onPlay={(s) => playSong(s, history.map((h) => h.song))}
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
          <button type="button" className={`nav-item${tab === 'search' ? ' active' : ''}`} onClick={() => setTab('search')}>
            <Search /> Search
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
