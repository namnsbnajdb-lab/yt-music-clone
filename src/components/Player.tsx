import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  GripVertical,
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
  X,
} from 'lucide-react';
import type { RepeatMode, Song } from '../types';
import { artistLine } from '../services/musicApi';
import type { FetchLyricsResult, SyncedLyricLine } from '../services/lyricsApi';
import { TRANSLATE_LANGS, speechLangFor, translateText, type TranslateLangCode } from '../services/translateApi';
import { extractPalette, glowBackground, miniTintBackground, NEUTRAL_PALETTE, type Palette } from '../services/palette';
import { formatDuration } from './SongRow';

export type FullTab = 'player' | 'lyrics' | 'queue';
export type AutoplayFilter = 'all' | 'popular' | 'discover';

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
  /** e.g. "Quick picks" — shown as "Playing from …" in the full player. */
  playingFrom: string | null;
  autoplayOn: boolean;
  autoplaySongs: Song[];
  autoplayLoading: boolean;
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
  onToggleAutoplay: () => void;
  /** Play a generated (autoplay) song — the app merges it into the queue. */
  onPlayGenerated: (song: Song) => void;
  /** Move a queue row from one absolute index to another. */
  onMoveQueue: (from: number, to: number) => void;
  /** Remove the queue row at an absolute index. */
  onRemoveQueue: (index: number) => void;
}

function RepeatIcon({ repeat }: { repeat: RepeatMode }) {
  if (repeat === 'one') return <Repeat1 size={26} />;
  return <Repeat size={26} />;
}

/** Swipe-up threshold (px) to open the full player from the mini-player. */
const SWIPE_THRESHOLD = 60;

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
  const [palette, setPalette] = useState<Palette>(NEUTRAL_PALETTE);
  const [glowLayers, setGlowLayers] = useState<{ key: number; palette: Palette }[]>([]);
  const glowKey = useRef(0);

  // --- Full player slide open / close ---
  // The player stays mounted through the 300ms slide-down so it can
  // animate out instead of vanishing.
  const [fpMounted, setFpMounted] = useState(false);
  const [fpEntering, setFpEntering] = useState(false);
  const [fpClosing, setFpClosing] = useState(false);

  // --- Up Next: autoplay filter + drag reorder state ---
  const [apFilter, setApFilter] = useState<AutoplayFilter>('all');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const queueListRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{ from: number; pointerId: number } | null>(null);

  // --- Swipe tracking ---
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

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

  // Slide open / close lifecycle.
  useEffect(() => {
    if (props.showFull) {
      setFpMounted(true);
      setFpClosing(false);
      setFpEntering(true);
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setFpEntering(false));
      });
      return () => window.cancelAnimationFrame(raf);
    }
    if (fpMounted) {
      setFpClosing(true);
      const timer = window.setTimeout(() => {
        setFpMounted(false);
        setFpClosing(false);
      }, 300);
      return () => window.clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.showFull]);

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

  // --- Drag reorder (pointer-based, mouse + touch) -----------------------
  // The handle is the only drag start point; vertical swipes on the
  // lyrics/queue scroll areas still scroll normally.
  useEffect(() => {
    if (dragIndex === null) return;
    const onMove = (e: PointerEvent) => {
      const list = queueListRef.current;
      if (!list) return;
      const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-queue-index]'));
      let target: number | null = null;
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (e.clientY < rect.top + rect.height / 2) {
          target = Number(row.dataset.queueIndex);
          break;
        }
      }
      // Below every row = drop at the end (one past the last index).
      if (target === null) target = props.queue.length;
      // Don't show an indicator on the dragged row itself.
      if (target === dragIndex || target === dragIndex + 1) target = null;
      setDropIndex(target);
    };
    const onUp = () => {
      const from = dragState.current?.from;
      const to = dropIndex;
      dragState.current = null;
      setDragIndex(null);
      setDropIndex(null);
      if (from !== undefined && to !== null && to !== from && to !== from + 1) {
        // `to` is an insertion point in the list with the row still in
        // place; after removal the index shifts by one when moving down.
        props.onMoveQueue(from, to > from ? to - 1 : to);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragIndex, dropIndex, props.queue.length]);

  const startDrag = (e: React.PointerEvent, index: number) => {
    e.preventDefault();
    dragState.current = { from: index, pointerId: e.pointerId };
    setDragIndex(index);
    setDropIndex(null);
  };

  // --- Autoplay generated list, filtered (generated list only) -----------
  const displayedGenerated = useMemo(() => {
    const list = props.autoplaySongs;
    if (apFilter === 'popular') return [...list].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0));
    if (apFilter === 'discover') return [...list].sort(() => Math.random() - 0.5);
    return list;
  }, [props.autoplaySongs, apFilter]);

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

  // --- Swipe: up on the mini-player opens, down on the header closes ----
  const onMiniTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    swipeStart.current = { x: t.clientX, y: t.clientY };
  };
  const onMiniTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dy = t.clientY - start.y;
    const dx = t.clientX - start.x;
    if (dy < -SWIPE_THRESHOLD && Math.abs(dy) > Math.abs(dx)) props.onOpenFull();
  };
  const onHeaderTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    swipeStart.current = { x: t.clientX, y: t.clientY };
  };
  const onHeaderTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dy = t.clientY - start.y;
    const dx = t.clientX - start.x;
    if (dy > SWIPE_THRESHOLD && Math.abs(dy) > Math.abs(dx)) props.onCloseFull();
  };

  // Up Next shows the current track first, then what follows.
  const visibleQueue = props.queue.slice(props.queueIndex);

  return (
    <>
      {/* Mini player — subtle tint of the current artwork's dominant colour.
          Swipe up opens the full player; tap on the meta does the same. */}
      <div className="mini-player" onTouchStart={onMiniTouchStart} onTouchEnd={onMiniTouchEnd}>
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

      {/* Full player — background shifts with the artwork, every song.
          Slides up on open, slides down on close; swipe down on the
          header (or tap the chevron) closes it. */}
      {fpMounted ? (
        <div
          className={`full-player${fpEntering ? ' entering' : ''}${fpClosing ? ' closing' : ''}`}
          role="dialog"
          aria-label="Now playing"
        >
          {glowLayers.map((layer, i) => (
            <div
              key={layer.key}
              aria-hidden="true"
              className={`fp-glow-layer${i === glowLayers.length - 1 ? ' in' : ''}`}
              style={{ background: glowBackground(layer.palette) }}
            />
          ))}
          <div className="fp-grab" aria-hidden="true" />
          <div className="fp-top" onTouchStart={onHeaderTouchStart} onTouchEnd={onHeaderTouchEnd}>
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
              {props.playingFrom ? (
                <div className="playing-from">Playing from <b>{props.playingFrom}</b></div>
              ) : null}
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

              {/* Autoplay */}
              <div className="autoplay-row">
                <div className="ap-meta">
                  <div className="ap-title">Autoplay</div>
                  <div className="ap-sub">Add similar content to the end of the queue</div>
                </div>
                <button
                  type="button"
                  className={`switch${props.autoplayOn ? ' on' : ''}`}
                  role="switch"
                  aria-checked={props.autoplayOn}
                  aria-label="Autoplay"
                  onClick={props.onToggleAutoplay}
                />
              </div>

              {visibleQueue.length === 0 ? (
                <div className="empty">
                  <div className="big">Queue is empty</div>
                  <p>Play any song and it will show up here.</p>
                </div>
              ) : (
                <div ref={queueListRef}>
                  {visibleQueue.map((song, relIdx) => {
                    const i = props.queueIndex + relIdx;
                    const isCurrentRow = i === props.queueIndex;
                    const row = (
                      <div
                        key={`${song.id}-${i}`}
                        data-queue-index={i}
                        className={`queue-row${isCurrentRow ? ' playing' : ''}${dragIndex === i ? ' dragging' : ''}`}
                      >
                        <button
                          type="button"
                          className="drag-handle"
                          aria-label={`Drag to reorder ${song.name}`}
                          onPointerDown={(e) => startDrag(e, i)}
                        >
                          <GripVertical />
                        </button>
                        <button
                          type="button"
                          aria-label={isCurrentRow ? (props.isPlaying ? 'Pause' : 'Play') : `Play ${song.name}`}
                          onClick={() => (isCurrentRow ? props.onTogglePlay() : props.onPlayAt(i))}
                          style={{ display: 'flex', alignItems: 'center', flex: 'none' }}
                        >
                          {song.artwork ? (
                            <span className="thumb-wrap">
                              <img className="thumb" src={song.artwork} alt="" loading="lazy" />
                              {isCurrentRow ? (
                                <span className="thumb-play" style={{ opacity: 1, background: 'rgba(0,0,0,0.55)' }} aria-hidden="true">
                                  {props.isPlaying ? (
                                    <span className="speaker-bars" aria-hidden="true"><span /><span /><span /></span>
                                  ) : (
                                    <Play size={18} fill="currentColor" />
                                  )}
                                </span>
                              ) : (
                                <span className="thumb-play" aria-hidden="true">
                                  <Play size={18} fill="currentColor" />
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="thumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)' }}>
                              <ListMusic size={20} />
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onPlayAt(i)}
                          style={{ flex: 1, minWidth: 0, textAlign: 'left' }}
                        >
                          <span className="song-meta">
                            <span className="song-title" style={{ display: 'block' }}>{song.name}</span>
                            <span className="song-sub" style={{ display: 'block' }}>{artistLine(song)}</span>
                          </span>
                        </button>
                        <span className="duration">{formatDuration(song.duration)}</span>
                        <button
                          type="button"
                          className="queue-remove"
                          aria-label={`Remove ${song.name} from queue`}
                          onClick={() => props.onRemoveQueue(i)}
                        >
                          <X size={17} />
                        </button>
                      </div>
                    );
                    // Live drop indicator above the row the pointer is over.
                    return (
                      <div key={`wrap-${song.id}-${i}`}>
                        {dropIndex === i ? <div className="drop-indicator" aria-hidden="true" /> : null}
                        {row}
                      </div>
                    );
                  })}
                  {dropIndex === props.queue.length ? <div className="drop-indicator" aria-hidden="true" /> : null}
                </div>
              )}

              {/* Autoplay-generated section */}
              {props.autoplayOn ? (
                <>
                  <div className="autoplay-divider">Autoplay is on</div>
                  <div className="chip-row" style={{ padding: '4px 16px 8px' }}>
                    {(['all', 'popular', 'discover'] as AutoplayFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={`chip${apFilter === f ? ' active' : ''}`}
                        onClick={() => setApFilter(f)}
                      >
                        {f === 'all' ? 'All' : f === 'popular' ? 'Popular' : 'Discover'}
                      </button>
                    ))}
                  </div>
                  {props.autoplayLoading ? (
                    <div className="spinner"><span className="spin" />&nbsp;Finding similar songs…</div>
                  ) : displayedGenerated.length === 0 ? (
                    <div className="empty">
                      <div className="big">Nothing similar yet</div>
                      <p>Similar songs will appear here as the queue runs low.</p>
                    </div>
                  ) : (
                    displayedGenerated.map((song) => (
                      <button
                        key={`ap-${song.id}`}
                        type="button"
                        className="song-row"
                        onClick={() => props.onPlayGenerated(song)}
                      >
                        {song.artwork ? (
                          <img className="thumb" src={song.artwork} alt="" loading="lazy" />
                        ) : (
                          <span className="thumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)' }}>
                            <ListMusic size={20} />
                          </span>
                        )}
                        <span className="song-meta">
                          <span className="song-title" style={{ display: 'block' }}>{song.name}</span>
                          <span className="song-sub" style={{ display: 'block' }}>{artistLine(song)}</span>
                        </span>
                        <span className="duration">{formatDuration(song.duration)}</span>
                      </button>
                    ))
                  )}
                </>
              ) : (
                <div className="autoplay-divider">Autoplay is off</div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
