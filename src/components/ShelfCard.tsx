import { Music2, Play } from 'lucide-react';
import type { Song } from '../types';
import { artistLine } from '../services/musicApi';
import { formatDuration } from './SongRow';

interface ShelfCardProps {
  song: Song;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: (song: Song) => void;
}

/**
 * Artwork-first card for horizontal shelves — the YouTube Music home
 * layout. Square artwork on top, title + artist underneath, tap to play.
 */
export function ShelfCard({ song, isCurrent, isPlaying, onPlay }: ShelfCardProps) {
  const sub = [artistLine(song), formatDuration(song.duration)].filter(Boolean).join(' • ');
  return (
    <button type="button" className="shelf-card" aria-label={`Play ${song.name}`} onClick={() => onPlay(song)}>
      <span className="shelf-art">
        {song.artwork ? (
          <img src={song.artwork} alt="" loading="lazy" />
        ) : (
          <span className="shelf-art-fallback">
            <Music2 size={28} />
          </span>
        )}
        {isCurrent ? (
          <span className="shelf-playing" aria-label={isPlaying ? 'Now playing' : 'Paused'}>
            {isPlaying ? <Play size={18} fill="currentColor" /> : <span className="shelf-paused">❚❚</span>}
          </span>
        ) : null}
      </span>
      <span className="shelf-title">{song.name}</span>
      <span className="shelf-sub">{sub || 'Unknown artist'}</span>
    </button>
  );
}
