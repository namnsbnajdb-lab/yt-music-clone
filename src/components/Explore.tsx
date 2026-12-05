import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Disc3, Music2, Play, Smile, TrendingUp, User } from 'lucide-react';
import type { ArtistResult, Song } from '../types';
import { artistLine, searchArtists } from '../services/musicApi';
import { searchYoutube } from '../services/youtubeApi';
import { formatDuration } from './SongRow';

/** Moods & genres — each tile gets a different coloured left stripe. */
export const MOODS: { name: string; color: string }[] = [
  { name: 'Chill', color: '#4fc3f7' },
  { name: 'Party', color: '#ff5252' },
  { name: 'Romance', color: '#f48fb1' },
  { name: 'Sad', color: '#90a4ae' },
  { name: 'Workout', color: '#ff9800' },
  { name: 'Focus', color: '#81c784' },
  { name: 'Bollywood', color: '#e91e63' },
  { name: 'Punjabi', color: '#ffb300' },
  { name: '2010s', color: '#ba68c8' },
  { name: '2020s', color: '#64b5f6' },
  { name: '2000s', color: '#4db6ac' },
  { name: '1990s', color: '#ffd54f' },
  { name: '1980s', color: '#ff8a65' },
  { name: 'Tamil', color: '#a1887f' },
  { name: 'Telugu', color: '#7986cb' },
  { name: 'Bengali', color: '#f06292' },
  { name: 'Commute', color: '#aed581' },
  { name: 'Sleep', color: '#9575cd' },
];

const TOP_ARTIST_NAMES = [
  'Arijit Singh', 'Atif Aslam', 'Shreya Ghoshal', 'Pritam', 'A. R. Rahman',
  'Sonu Nigam', 'Neha Kakkar', 'Badshah', 'Kishore Kumar', 'Lata Mangeshkar',
  'Kumar Sanu', 'Udit Narayan', 'Alka Yagnik', 'Mohammed Rafi', 'Asha Bhosle',
  'Anirudh Ravichander',
];

interface ExploreProps {
  current: Song | null;
  isPlaying: boolean;
  onPlay: (song: Song, contextList?: Song[], contextName?: string) => void;
  onMenu: (song: Song) => void;
  onSearch: (query: string) => void;
}

export function Explore({ current, isPlaying, onPlay, onMenu, onSearch }: ExploreProps) {
  const [artists, setArtists] = useState<ArtistResult[]>([]);
  const [artistsLoading, setArtistsLoading] = useState(true);
  const [artistPage, setArtistPage] = useState(0);
  const [videos, setVideos] = useState<Song[]>([]);
  const [videosLoading, setVideosLoading] = useState(true);
  const moodsRef = useRef<HTMLDivElement | null>(null);
  const chartsRef = useRef<HTMLDivElement | null>(null);
  const videoScrollRef = useRef<HTMLDivElement | null>(null);

  // Top artists: first match for each well-known name, ranked in order.
  useEffect(() => {
    let cancelled = false;
    setArtistsLoading(true);
    void Promise.all(TOP_ARTIST_NAMES.map((name) => searchArtists(name, 0, 1).catch(() => null))).then((pages) => {
      if (cancelled) return;
      const seen = new Set<string>();
      const list: ArtistResult[] = [];
      for (const page of pages) {
        const hit = page?.results[0];
        if (hit && !seen.has(hit.name.toLowerCase())) {
          seen.add(hit.name.toLowerCase());
          list.push(hit);
        }
      }
      setArtists(list);
      setArtistsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // New music videos (YouTube search, 16:9 cards).
  useEffect(() => {
    let cancelled = false;
    searchYoutube('new music videos 2026')
      .then((page) => {
        if (!cancelled) setVideos(page.results);
      })
      .catch(() => {
        if (!cancelled) setVideos([]);
      })
      .finally(() => {
        if (!cancelled) setVideosLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pageSize = 12;
  const pageCount = Math.max(1, Math.ceil(artists.length / pageSize));
  const shownArtists = artists.slice(artistPage * pageSize, artistPage * pageSize + pageSize);

  const pageBy = (dir: 1 | -1) => {
    videoScrollRef.current?.scrollBy({ left: dir * videoScrollRef.current.clientWidth, behavior: 'smooth' });
  };

  return (
    <>
      {/* Hero cards */}
      <section className="section">
        <div className="hero-grid">
          <button type="button" className="hero-card" onClick={() => onSearch('New releases 2026')}>
            <Disc3 />
            <span className="hero-title">New releases</span>
            <span className="hero-sub">The freshest tracks, just out</span>
          </button>
          <button
            type="button"
            className="hero-card"
            onClick={() => chartsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <TrendingUp />
            <span className="hero-title">Charts</span>
            <span className="hero-sub">Top artists, ranked</span>
          </button>
          <button
            type="button"
            className="hero-card"
            onClick={() => moodsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <Smile />
            <span className="hero-title">Moods &amp; genres</span>
            <span className="hero-sub">Pick a vibe to explore</span>
          </button>
        </div>
      </section>

      {/* Moods & genres */}
      <section className="section" ref={moodsRef}>
        <div className="section-head">
          <h2>Moods &amp; genres</h2>
          <span className="sub">Tap a vibe</span>
        </div>
        <div className="moods-grid">
          {MOODS.map((mood) => (
            <button
              key={mood.name}
              type="button"
              className="mood-tile"
              style={{ ['--mood' as string]: mood.color }}
              onClick={() => onSearch(`${mood.name} songs`)}
            >
              {mood.name}
            </button>
          ))}
        </div>
      </section>

      {/* New music videos */}
      <section className="section">
        <div className="section-head">
          <h2>New music videos</h2>
          <span className="section-actions">
            <button type="button" className="shelf-nav-btn" aria-label="Previous videos" onClick={() => pageBy(-1)}>
              <ChevronLeft />
            </button>
            <button type="button" className="shelf-nav-btn" aria-label="Next videos" onClick={() => pageBy(1)}>
              <ChevronRight />
            </button>
          </span>
        </div>
        {videosLoading ? (
          <div className="spinner"><span className="spin" />&nbsp;Loading…</div>
        ) : videos.length === 0 ? (
          <div className="empty">
            <div className="big">Videos unavailable</div>
            <p>The YouTube service didn’t answer. Try again later.</p>
          </div>
        ) : (
          <div className="shelf-scroll" ref={videoScrollRef}>
            {videos.map((song) => (
              <div key={song.id} className="video-card">
                <button
                  type="button"
                  className="video-art"
                  aria-label={`Play ${song.name}`}
                  onClick={() => onPlay(song, videos, 'New music videos')}
                >
                  {song.artwork ? (
                    <img src={song.artwork} alt="" loading="lazy" />
                  ) : (
                    <span className="shelf-art-fallback"><Music2 size={28} /></span>
                  )}
                  <span className="video-play"><Play fill="currentColor" /></span>
                </button>
                <span className="shelf-title">{song.name}</span>
                <span className="shelf-sub">
                  {[artistLine(song), formatDuration(song.duration)].filter(Boolean).join(' • ') || 'YouTube'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Charts — Top artists, ranked */}
      <section className="section" ref={chartsRef}>
        <div className="section-head">
          <h2>Charts</h2>
          <span className="sub">Top artists</span>
          <span className="section-actions">
            <button
              type="button"
              className="shelf-nav-btn"
              aria-label="Previous artists page"
              disabled={artistPage === 0}
              onClick={() => setArtistPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              className="shelf-nav-btn"
              aria-label="Next artists page"
              disabled={artistPage >= pageCount - 1}
              onClick={() => setArtistPage((p) => Math.min(pageCount - 1, p + 1))}
            >
              <ChevronRight />
            </button>
          </span>
        </div>
        {artistsLoading ? (
          <div className="spinner"><span className="spin" />&nbsp;Loading…</div>
        ) : shownArtists.length === 0 ? (
          <div className="empty">
            <div className="big">Artists unavailable</div>
            <p>The music service didn’t answer. Try again later.</p>
          </div>
        ) : (
          shownArtists.map((artist, i) => {
            const rank = artistPage * pageSize + i + 1;
            return (
              <button
                key={artist.id ?? artist.name}
                type="button"
                className="rank-row"
                onClick={() => onSearch(artist.name)}
              >
                <span className="rank-num">{rank}</span>
                {artist.artwork ? (
                  <img className="rank-avatar" src={artist.artwork} alt="" loading="lazy" />
                ) : (
                  <span className="rank-avatar-fallback"><User size={20} /></span>
                )}
                <span className="song-meta">
                  <span className="song-title" style={{ display: 'block' }}>{artist.name}</span>
                  <span className="song-sub" style={{ display: 'block' }}>{artist.role ?? 'Artist'}</span>
                </span>
                <span className="duration">{current?.artists[0]?.name === artist.name && isPlaying ? '▶' : ''}</span>
              </button>
            );
          })
        )}
      </section>
    </>
  );
}
