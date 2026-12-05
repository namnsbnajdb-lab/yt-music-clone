// Media Session API — lock-screen / notification controls and background
// playback on Android Chrome. This is what makes the song show up on the
// lock screen with play/pause/next/previous, and lets audio keep playing
// with the screen off. Everything here is guarded: on browsers without
// mediaSession this is a silent no-op and playback is unaffected.
import type { Song } from '../types';
import { primaryArtistName } from './musicApi';

/** Largest artwork URL for the track (MediaMetadata wants one big image). */
function largestArtwork(song: Song): string | undefined {
  const scored = (song.artworkVariants ?? [])
    .filter((v) => v.url)
    .map((v) => {
      const m = /(\d+)\s*x\s*(\d+)/i.exec(v.quality ?? '');
      const px = m ? Math.max(Number(m[1]), Number(m[2])) : 0;
      return { px, url: v.url as string };
    })
    .sort((a, b) => b.px - a.px);
  return scored[0]?.url ?? song.artwork ?? undefined;
}

export function updateMediaSession(song: Song | null, isPlaying: boolean): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    if (!song) {
      navigator.mediaSession.playbackState = 'none';
      return;
    }
    const artwork = largestArtwork(song);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.name,
      artist: primaryArtistName(song),
      album: song.album?.name ?? '',
      artwork: artwork ? [{ src: artwork, sizes: '512x512', type: 'image/jpeg' }] : [],
    });
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  } catch {
    // Media Session is best-effort — never break playback.
  }
}

export type MediaSessionHandlers = {
  onPlay: () => void;
  onPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeekTo: (seconds: number) => void;
  onSeekBy: (deltaSeconds: number) => void;
};

/** Wire lock-screen / headset / notification buttons to the real player. */
export function setupMediaSessionHandlers(h: MediaSessionHandlers): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', h.onPlay);
    ms.setActionHandler('pause', h.onPause);
    ms.setActionHandler('previoustrack', h.onPrevious);
    ms.setActionHandler('nexttrack', h.onNext);
    ms.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') h.onSeekTo(details.seekTime);
    });
    ms.setActionHandler('seekbackward', (details) => {
      h.onSeekBy(-(details.seekOffset ?? 10));
    });
    ms.setActionHandler('seekforward', (details) => {
      h.onSeekBy(details.seekOffset ?? 10);
    });
  } catch {
    // A browser may reject a handler it doesn't support — playback continues.
  }
}
