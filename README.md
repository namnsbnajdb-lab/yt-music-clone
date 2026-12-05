# YT Music Clone — v1 (staged locally, NOT pushed / NOT deployed)

A YouTube Music-style web player. **No sign-in, no sign-up, no account.**
Playlists, Liked songs, Library, History, Queue and recent searches are
stored only in the browser's `localStorage` — nothing leaves the device.

## Stack

Vite + React 19 + TypeScript, plain CSS (no Tailwind, no external fonts,
no CDN) so the app shell works offline. Same proven service pattern as
Music Vault X Advanced (`musicApi` / `lyricsApi` / `storage`), with a
fresh YouTube-Music look (near-black `#030303`, `#212121` surfaces, red
accent) — NOT the cozy-ash Music Vault design.

## APIs

1. **Primary playback/search — JioSaavn**
   `https://jiosavanapiryden.vercel.app/api`
   - `GET /search/songs?query=&page=&limit=` — search, 320kbps streams
   - `GET /songs/:id` — details / stream refresh
   - Proven to stream in the browser. This is what plays first, always.
2. **YouTube discovery / fallback — Xrahat** (CORS open, no key)
   `https://xrahat-dev.vercel.app`
   - `GET /api/search?q=&type=video` — 10 results/page, `pagination.nextPageToken`
     as `continuation`. Results: `videoId`, `title`, `thumbnail` (i.ytimg.com),
     `channel_name`, `duration {text, seconds}`, `viewCount`. Search results
     always arrive with `formats: []`.
   - `GET /api/video?id=VIDEO_ID` — full metadata + formats. **Flaky**
     (worked for `dQw4w9WgXcQ`, failed twice for `W6yQ88FpMOs`) — handled
     as "details unavailable", never fatal.
   - `GET /api/formats?url=YOUTUBE_URL` — 3–6s, exactly 2 links: 360p MP4
     (video+audio) + audio-only (M4A/Opus ~46–49kbps). Loaded **lazily on
     play only**, never up front, never blocking the UI.
   - ⚠️ The audio short-link redirects via snapyt and curl got 403 —
     **in-browser `<audio>` playback is NOT proven.** Implemented as
     fallback only: JioSaavn stream first, Xrahat audio second, clear
     error if both fail.
3. **Lyrics** — LRCLib first (synced LRC when available), lyrics.ovh
   backup. Same dual-provider approach as the bot's `.lyrics` command
   (`plugins/lyrics.js`). Synced lines highlight the current line in
   the full player as the song plays.
4. **Lyrics translation** — bot `plugins/translate.js`, no key:
   `GET https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=<lang>&dt=t&q=<text>`
   (verified live: `data[0]` rows joined = translated text). Lyrics view
   has a picker — Original / English / বাংলা / हिन्दी / اردو / Español —
   translating the displayed lyrics, cached per song+lang, chunked on
   line boundaries. Failure is silent: original lyrics stay on screen.
5. **Listen to lyrics (TTS)** — the bot's `plugins/tts.js` uses
   server-side edge-tts (Node only, NOT browser-callable) and is NOT
   wired. Instead the player offers a lightweight "Listen" button using
   the browser's built-in `speechSynthesis`, with matching lang voices
   (bn-BD, hi-IN, ur-PK, es-ES, en-US). Independent of the `<audio>`
   element — music keeps playing. Hidden when speechSynthesis is
   unavailable; stops on track change, player close, and unmount.

**Checked and NOT usable from the browser — not wired:** `.play` /
`.funk` / `.yts` use server-side yt-search; `.song` uses local yt-dlp
+ Cobalt/DixLat chain. JioSaavn + Xrahat remain the only
search/playback sources.

## Features (v1)

- Home: mood chips, Jump back in (history), Quick picks, Charts,
  Trending on YouTube
- Search: Songs (JioSaavn) + YouTube tabs, recent searches, load more
  (JioSaavn pages / YouTube continuation tokens)
- Library: Liked songs, create/rename/delete playlists, add/remove
  songs, history with clear
- Player: mini-player → full player (Now playing / Lyrics / Up next),
  seek, shuffle, repeat (off/all/one), volume, queue list, synced
  lyrics highlight, lyrics translation (en/bn/hi/ur/es) + listen-to-
  lyrics via browser speechSynthesis, add-to-playlist sheet,
  play-next / add-to-queue
- Persistence: queue, last song, volume, liked, playlists, history,
  recent searches all survive reload via localStorage

## Phone rendering

No `backdrop-filter` and no `content-visibility` anywhere — both caused
empty rows on Rezvi's phone in Music Vault. Rows are plain flat lists.

## Not in v1 (owed)

- Real-phone check (Rezvi's Android): layout, mini/full player, GPU
- Xrahat `<audio>` playback proof — needs a live browser test on a
  YouTube result; if it fails, YouTube results stay search-only and
  playback stays JioSaavn-only
- Downloads / offline audio, share links, artist/album pages

## Run

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # typecheck + production build into dist/
```

## Deploy (NOT done yet — needs Rezvi's go-ahead)

Push to a new GitHub repo, then import into Vercel (same flow as
Music Vault X Advanced). No secrets or env vars needed.
