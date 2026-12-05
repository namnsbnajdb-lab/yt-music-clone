import { MoreVertical, Music2, Play } from 'lucide-react';
import type { Song } from '../types';
import { artistLine } from '../services/musicApi';
import { formatDuration } from './SongRow';

interface ShelfCardProps {
  song: Song;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: (song: Song) => void;
  onMenu?: (song: Song) => void;
}

/**
 * Artwork-first card for horizontal shelves — the YouTube Music home
 * layout. Square artwork on top, title + artist underneath, tap to play.
 * Hover (desktop): artwork zooms ~1.05, Play fades in bottom-right,
 * ⋮ appears top-right. Touch: press scales the artwork to ~0.97.
 */
export function ShelfCard({ song, isCurrent, isPlaying, onPlay, onMenu }: ShelfCardProps) {
  const sub = [artistLine(song), formatDuration(song.duration)].filter(Boolean).join(' • ');
  return (
    <div className="shelf-card">
      <span className="shelf-art">
        <button
          type="button"
          aria-label={`Play ${song.name}`}
          onClick={() => onPlay(song)}
          style={{ display: 'block', width: '100%', height: '100%', padding: 0 }}
        >
          {song.artwork ? (
            <img src={song.artwork} alt="" loading="lazy" />
          ) : (
            <span className="shelf-art-fallback">
              <Music2 size={28} />
            </span>
          )}
        </button>
        {isCurrent ? (
          <span className="shelf-playing" aria-label={isPlaying ? 'Now playing' : 'Paused'}>
            {isPlaying ? <Play size={18} fill="currentColor" /> : <span className="shelf-paused">❚❚</span>}
          </span>
        ) : (
          <button
            type="button"
            className="shelf-hover-play"
            aria-label={`Play ${song.name}`}
            onClick={() => onPlay(song)}
          >
            <Play size={18} fill="currentColor" />
          </button>
        )}
        {onMenu ? (
          <button
            type="button"
            className="shelf-hover-menu"
            aria-label={`More options for ${song.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onMenu(song);
            }}
          >
            <MoreVertical size={16} />
          </button>
        ) : null}
      </span>
      <button
        type="button"
        onClick={() => onPlay(song)}
        style={{ display: 'block', width: '100%', textAlign: 'left', padding: 0 }}
      >
        <span className="shelf-title">{song.name}</span>
        <span className="shelf-sub">{sub || 'Unknown artist'}</span>
      </button>
    </div>
  );
}
