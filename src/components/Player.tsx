import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  Languages,
  ListMusic,
  MoreVertical,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RepeatMode, Song } from '../types';
import { artistLine } from '../services/musicApi';
import type { FetchLyricsResult, SyncedLyricLine } from '../services/lyricsApi';
import { TRANSLATE_LANGS, speechLangFor, translateText, type TranslateLangCode } from '../services/translateApi';
import { extractPalette, glowBackground, miniTintBackground, NEUTRAL_PALETTE, type Palette } from '../services/palette';
import { formatDuration } from './SongRow';

export type FullTab = 'player' | 'lyrics' | 'queue';

interface PlayerProps {
  current: Song | null;
  isPlaying: boolean;
  loadingAudio: boolean;
  playError: string | null;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  queue: Song[];
  queueIndex: number;
  isLiked: boolean;
  showFull: boolean;
  fullTab: FullTab;
  lyrics: FetchLyricsResult | null;
  lyricsLoading: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (volume: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onOpenFull: () => void;
  onCloseFull: () => void;
  onSetFullTab: (tab: FullTab) => void;
  onPlayAt: (index: number) => void;
  onMenu: (song: Song) => void;
}

function RepeatIcon({ repeat }: { repeat: RepeatMode }) {
  if (repeat === 'one') return <Repeat1 size={26} />;
  return <Repeat size={26} />;
}

export function Player(props: PlayerProps) {
  const { current } = props;

  // --- Lyrics translation + listen-to-lyrics state ---
  // (Hooks stay above the `!current` early return so hook order is stable.)
  const [translateLang, setTranslateLang] = useState<'original' | TranslateLangCode>('original');
  const [translatedLines, setTranslatedLines] = useState<SyncedLyricLine[] | null>(null);
  const [translating, setTranslating] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const translateToken = useRef(0);
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // --- Colour shift: palette drawn from the current track's artwork ---
  // Extracted once per artwork URL (cached in the service). A failed
  // extraction just keeps the neutral warm palette — playback is never
  // touched by this.
  const [palette, setPalette] = useState<Palette>(NEUTRAL_PALETTE);
  const [glowLayers, setGlowLayers] = useState<{ key: number; palette: Palette }[]>([]);
  const glowKey = useRef(0);

  useEffect(() => {
    let alive = true;
    const url = current?.artwork;
    if (!url) {
      setPalette({ ...NEUTRAL_PALETTE, key: '' });
      return;
    }
    void extractPalette(url).then((p) => {
      if (alive) setPalette(p);
    });
    return () => {
      alive = false;
    };
  }, [current?.artwork]);

  // Cross-fade: the previous palette layer stays underneath while the
  // new one fades in over ~600ms, then the old layer is dropped.
  useEffect(() => {
    const key = ++glowKey.current;
    setGlowLayers((prev) => [...prev.slice(-1), { key, palette }]);
    const timer = window.setTimeout(() => {
      setGlowLayers((prev) => prev.filter((l) => l.key === key));
    }, 750);
    return () => window.clearTimeout(timer);
  }, [palette]);

  // New track: reset translation and stop any speech.
  useEffect(() => {
    setTranslateLang('original');
    setTranslatedLines(null);
    setTranslating(false);
    if (speechSupported) window.speechSynthesis.cancel();
    setSpeaking(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  // Player closed: stop any speech.
  useEffect(() => {
    if (!props.showFull && speechSupported) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.showFull]);

  // Unmount: never leave speech running.
  useEffect(() => {
    return () => {
      if (speechSupported) window.speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Translate the displayed lyrics when a language is picked.
  // Failure is silent — the original lyrics stay on screen.
  useEffect(() => {
    if (translateLang === 'original' || !props.lyrics || props.lyrics.lines.length === 0) {
      setTranslatedLines(null);
      setTranslating(false);
      return;
    }
    const token = ++translateToken.current;
    const originalLines = props.lyrics.lines;
    setTranslating(true);
    const plain = originalLines.map((l) => l.text).join('\n');
    translateText(plain, translateLang, `${props.current?.id ?? 'unknown'}:${translateLang}`)
      .then((translated) => {
        if (token !== translateToken.current) return;
        const parts = translated.split('\n').map((t) => t.trim()).filter(Boolean);
        // Keep synced timestamps only when the translation preserved the
        // line count; otherwise show plain translated lines.
        const lines: SyncedLyricLine[] = parts.map((text, i) => ({
          text,
          time: parts.length === originalLines.length ? originalLines[i].time : undefined,
        }));
        setTranslatedLines(lines.length > 0 ? lines : null);
      })
      .catch(() => {
        if (token === translateToken.current) setTranslatedLines(null);
      })
      .finally(() => {
        if (token === translateToken.current) setTranslating(false);
      });
  }, [translateLang, props.lyrics, props.current?.id]);

  if (!current) return null;

  const progress = props.duration > 0 ? Math.min(1, props.currentTime / props.duration) : 0;
  const displayedLines = translatedLines ?? props.lyrics?.lines ?? [];
  const displayedIsSynced = translatedLines
    ? translatedLines.some((l) => l.time !== undefined)
    : Boolean(props.lyrics?.isLrcSynced);
  const activeLyricIndex = (() => {
    if (!displayedIsSynced) return -1;
    let idx = -1;
    displayedLines.forEach((line, i) => {
      if (line.time !== undefined && line.time <= props.currentTime) idx = i;
    });
    return idx;
  })();
  const displayedText = displayedLines.map((l) => l.text).join('\n');

  // "Listen to lyrics" — browser speechSynthesis only (the bot's
  // edge-tts is Node-only and is NOT called from the browser).
  // Completely independent of the <audio> element: music keeps playing.
  const toggleListen = () => {
    if (!speechSupported) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    if (!displayedText.trim()) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(displayedText);
    if (translateLang !== 'original') utterance.lang = speechLangFor(translateLang);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    try {
      window.speechSynthesis.speak(utterance);
      setSpeaking(true);
    } catch {
      setSpeaking(false);
    }
  };

  return (
    <>
      {/* Mini player — subtle tint of the current artwork's dominant colour */}
      <div className="mini-player">
        <span
          key={palette.key || 'neutral'}
          className="mini-tint"
          aria-hidden="true"
          style={{ background: miniTintBackground(palette) }}
        />
        <button
          type="button"
          className="mini-meta"
          aria-label="Open full player"
          onClick={props.onOpenFull}
          style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, textAlign: 'left' }}
        >
          {current.artwork ? (
            <img src={current.artwork} alt="" />
          ) : (
            <span style={{ width: 44, height: 44, borderRadius: 6, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)', flex: 'none' }}>
              <Music2 size={20} />
            </span>
          )}
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="mini-title" style={{ display: 'block' }}>{current.name}</span>
            <span className="mini-sub" style={{ display: 'block' }}>{artistLine(current)}</span>
            <span className="mini-progress" style={{ display: 'block' }}>
              <span style={{ display: 'block', width: `${progress * 100}%` }} />
            </span>
          </span>
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={props.isPlaying ? 'Pause' : 'Play'}
          onClick={props.onTogglePlay}
          disabled={props.loadingAudio}
        >
          {props.loadingAudio ? <span className="spin" /> : props.isPlaying ? <Pause size={24} /> : <Play size={24} />}
        </button>
        <button type="button" className="icon-btn" aria-label="Next track" onClick={props.onNext}>
          <SkipForward size={24} />
        </button>
      </div>

      {/* Full player — background shifts with the artwork, every song */}
      {props.showFull ? (
        <div className="full-player" role="dialog" aria-label="Now playing">
          {glowLayers.map((layer, i) => (
            <div
              key={layer.key}
              aria-hidden="true"
              className={`fp-glow-layer${i === glowLayers.length - 1 ? ' in' : ''}`}
              style={{ background: glowBackground(layer.palette) }}
            />
          ))}
          <div className="fp-top">
            <button type="button" className="icon-btn" aria-label="Close player" onClick={props.onCloseFull}>
              <ChevronDown size={26} />
            </button>
            <div className="fp-tabs">
              <button type="button" className={`fp-tab${props.fullTab === 'player' ? ' active' : ''}`} onClick={() => props.onSetFullTab('player')}>
                Now playing
              </button>
              <button type="button" className={`fp-tab${props.fullTab === 'lyrics' ? ' active' : ''}`} onClick={() => props.onSetFullTab('lyrics')}>
                Lyrics
              </button>
              <button type="button" className={`fp-tab${props.fullTab === 'queue' ? ' active' : ''}`} onClick={() => props.onSetFullTab('queue')}>
                Up next
              </button>
            </div>
          </div>

          {props.fullTab === 'player' ? (
            <div className="fp-body">
              {current.artwork ? (
                <img
                  className="fp-art"
                  src={current.artwork}
                  alt={current.name}
                  style={{ boxShadow: `0 16px 48px ${palette.vivid}40, 0 4px 16px rgba(0,0,0,0.5)` }}
                />
              ) : (
                <div className="fp-art-fallback"><Music2 size={64} /></div>
              )}
              <div className="fp-title">{current.name}</div>
              <div className="fp-artist">
                {artistLine(current)}
                {current.source === 'youtube' ? <span className="badge-yt">YouTube</span> : null}
              </div>

              <div className="fp-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={props.isLiked ? 'Unlike' : 'Like'}
                  onClick={props.onToggleLike}
                  style={{ color: props.isLiked ? 'var(--accent)' : undefined }}
                >
                  <Heart size={23} fill={props.isLiked ? 'currentColor' : 'none'} />
                </button>
                <button type="button" className="icon-btn" aria-label="More options" onClick={() => props.onMenu(current)}>
                  <MoreVertical size={23} />
                </button>
              </div>

              <div className="seek-row">
                <time>{formatDuration(props.currentTime)}</time>
                <input
                  type="range"
                  className="seek"
                  min={0}
                  max={props.duration > 0 ? Math.floor(props.duration) : 0}
                  step={1}
                  value={Math.floor(props.currentTime)}
                  aria-label="Seek"
                  onChange={(e) => props.onSeek(Number(e.target.value))}
                />
                <time>{formatDuration(props.duration)}</time>
              </div>

              <div className="fp-controls">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={props.shuffle ? 'Shuffle on' : 'Shuffle off'}
                  onClick={props.onToggleShuffle}
                  style={{ color: props.shuffle ? 'var(--accent)' : undefined }}
                >
                  <Shuffle size={26} />
                </button>
                <button type="button" className="icon-btn" aria-label="Previous track" onClick={props.onPrev}>
                  <SkipBack size={26} />
                </button>
                <button
                  type="button"
                  className="play-btn"
                  aria-label={props.isPlaying ? 'Pause' : 'Play'}
                  onClick={props.onTogglePlay}
                  disabled={props.loadingAudio}
                >
                  {props.loadingAudio ? <span className="spin" /> : props.isPlaying ? <Pause size={30} /> : <Play size={30} />}
                </button>
                <button type="button" className="icon-btn" aria-label="Next track" onClick={props.onNext}>
                  <SkipForward size={26} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Repeat ${props.repeat}`}
                  onClick={props.onCycleRepeat}
                  style={{ color: props.repeat !== 'off' ? 'var(--accent)' : undefined }}
                >
                  <RepeatIcon repeat={props.repeat} />
                </button>
              </div>

              <div className="volume-row">
                <button
                  type="button"
                  aria-label={props.volume === 0 ? 'Unmute' : 'Mute'}
                  onClick={() => props.onVolume(props.volume === 0 ? 0.8 : 0)}
                >
                  {props.volume === 0 ? <VolumeX /> : <Volume2 />}
                </button>
                <input
                  type="range"
                  className="vol"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(props.volume * 100)}
                  aria-label="Volume"
                  onChange={(e) => props.onVolume(Number(e.target.value) / 100)}
                />
              </div>

              {props.loadingAudio ? (
                <div className="fp-loading"><span className="spin" /> Resolving YouTube audio…</div>
              ) : null}
              {props.playError ? <div className="fp-error">{props.playError}</div> : null}
            </div>
          ) : null}

          {props.fullTab === 'lyrics' ? (
            <div className="fp-body">
              <div className="lyrics-box">
                {props.lyricsLoading ? (
                  <div className="spinner"><span className="spin" />&nbsp;Loading lyrics…</div>
                ) : props.lyrics && props.lyrics.lines.length > 0 ? (
                  <>
                    <div className="lyrics-meta">
                      {current.name} — {artistLine(current)}
                      {props.lyrics.provider ? ` · via ${props.lyrics.provider}` : ''}
                      {props.lyrics.isLrcSynced && !translatedLines ? ' · synced' : ''}
                      {translatedLines ? ` · translated (${TRANSLATE_LANGS.find((l) => l.code === translateLang)?.label ?? translateLang})` : ''}
                    </div>
                    <div className="lyrics-tools">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-2)', fontSize: 13 }}>
                        <Languages size={15} /> Translate:
                      </span>
                      <button
                        type="button"
                        className={`lang-chip${translateLang === 'original' ? ' active' : ''}`}
                        onClick={() => setTranslateLang('original')}
                      >
                        Original
                      </button>
                      {TRANSLATE_LANGS.map((lang) => (
                        <button
                          key={lang.code}
                          type="button"
                          className={`lang-chip${translateLang === lang.code ? ' active' : ''}`}
                          onClick={() => setTranslateLang(lang.code)}
                        >
                          {lang.label}
                        </button>
                      ))}
                      {speechSupported ? (
                        <button
                          type="button"
                          className={`listen-btn${speaking ? ' active' : ''}`}
                          aria-label={speaking ? 'Stop listening to lyrics' : 'Listen to lyrics'}
                          onClick={toggleListen}
                        >
                          {speaking ? <Square size={15} /> : <Volume2 size={15} />}
                          {speaking ? 'Stop' : 'Listen'}
                        </button>
                      ) : null}
                    </div>
                    {translating ? (
                      <div className="lyrics-meta"><span className="spin" style={{ display: 'inline-block', verticalAlign: -4 }} />&nbsp; Translating…</div>
                    ) : null}
                    {displayedLines.map((line, i) => (
                      <div key={i} className={`lyric-line${i === activeLyricIndex ? ' active' : ''}`}>
                        {line.text}
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="empty">
                    <div className="big">No lyrics found</div>
                    <p>We couldn&apos;t find lyrics for “{current.name}” right now. Try another track.</p>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {props.fullTab === 'queue' ? (
            <div className="fp-body" style={{ paddingLeft: 8, paddingRight: 8 }}>
              <div className="section-head" style={{ padding: '0 8px' }}>
                <h2>Up next</h2>
                <span className="sub">{props.queue.length} in queue</span>
              </div>
              {props.queue.length === 0 ? (
                <div className="empty">
                  <div className="big">Queue is empty</div>
                  <p>Play any song and it will show up here.</p>
                </div>
              ) : (
                props.queue.map((song, i) => (
                  <button
                    key={`${song.id}-${i}`}
                    type="button"
                    className={`song-row${i === props.queueIndex ? ' playing' : ''}`}
                    onClick={() => props.onPlayAt(i)}
                  >
                    {song.artwork ? (
                      <img className="thumb" src={song.artwork} alt="" loading="lazy" />
                    ) : (
                      <span className="thumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)' }}>
                        <ListMusic size={20} />
                      </span>
                    )}
                    <span className="song-meta">
                      <span className="song-title" style={{ display: 'block' }}>
                        {i === props.queueIndex ? '▶ ' : ''}
                        {song.name}
                      </span>
                      <span className="song-sub" style={{ display: 'block' }}>{artistLine(song)}</span>
                    </span>
                    <span className="duration">{formatDuration(song.duration)}</span>
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
