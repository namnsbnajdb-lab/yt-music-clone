import { Heart, MoreVertical, Music2, Pause, Play } from 'lucide-react';
import type { Song } from '../types';
import { artistLine } from '../services/musicApi';

export function formatDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '';
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface SongRowProps {
  song: Song;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onPlay: (song: Song) => void;
  onToggleLike: (song: Song) => void;
  onMenu: (song: Song) => void;
}

export function SongRow({ song, isCurrent, isPlaying, isLiked, onPlay, onToggleLike, onMenu }: SongRowProps) {
  const sub = [artistLine(song), formatDuration(song.duration), song.viewCountText].filter(Boolean).join(' • ');
  return (
    <div className={`song-row${isCurrent ? ' playing' : ''}`}>
      <button
        type="button"
        aria-label={`Play ${song.name}`}
        onClick={() => onPlay(song)}
        style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left' }}
      >
        <span className="thumb-wrap">
          {song.artwork ? (
            <img className="thumb" src={song.artwork} alt="" loading="lazy" />
          ) : (
            <span className="thumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)' }}>
              <Music2 size={20} />
            </span>
          )}
          <span className="thumb-play" aria-hidden="true">
            {isCurrent && isPlaying ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
          </span>
        </span>
        <span className="song-meta">
          <span className="song-title" style={{ display: 'block' }}>
            {isCurrent && isPlaying ? <Play size={13} style={{ display: 'inline', marginRight: 4, verticalAlign: -1 }} /> : null}
            {isCurrent && !isPlaying ? <Pause size={13} style={{ display: 'inline', marginRight: 4, verticalAlign: -1 }} /> : null}
            {song.name}
            {song.source === 'youtube' ? <span className="badge-yt">YouTube</span> : null}
          </span>
          <span className="song-sub" style={{ display: 'block' }}>{sub || 'Unknown artist'}</span>
        </span>
      </button>
      <span className="row-actions">
        <button
          type="button"
          className="icon-btn small"
          aria-label={isLiked ? `Unlike ${song.name}` : `Like ${song.name}`}
          onClick={() => onToggleLike(song)}
          style={{ color: isLiked ? 'var(--accent)' : undefined }}
        >
          <Heart size={19} fill={isLiked ? 'currentColor' : 'none'} />
        </button>
        <button type="button" className="icon-btn small" aria-label={`More options for ${song.name}`} onClick={() => onMenu(song)}>
          <MoreVertical size={19} />
        </button>
      </span>
    </div>
  );
}
