// Unified track model. JioSaavn tracks carry downloadOptions (320kbps).
// YouTube tracks (from Xrahat search) carry youtubeId only — their audio
// URL is resolved lazily via /api/formats at play time, never up front.
export type ImageVariant = { quality?: string; url?: string };
export type Artist = { id?: string; name: string; role?: string; image?: ImageVariant[] };
export type DownloadOption = { quality: string; url: string };

export type TrackSource = 'jiosaavn' | 'youtube';

export type Song = {
  id: string;
  name: string;
  artists: Artist[];
  featuredArtists: Artist[];
  album?: { id?: string; name?: string; url?: string };
  duration?: number; // seconds
  year?: string;
  language?: string;
  explicitContent?: boolean;
  playCount?: number;
  artwork?: string;
  artworkVariants: ImageVariant[];
  url?: string;
  copyright?: string;
  downloadOptions: DownloadOption[];
  source: TrackSource;
  /** YouTube video id (11 chars) when source === 'youtube'. */
  youtubeId?: string;
  /** Human view count text from YouTube search, e.g. "1.2M views". */
  viewCountText?: string;
};

export type SearchResponse = { results: Song[]; total: number };

/** Artist row from /search/artists — avatar + name, tap to play their songs. */
export type ArtistResult = {
  id?: string;
  name: string;
  role?: string;
  image?: ImageVariant[];
  artwork?: string;
};

/** Album row from /search/albums — cover + name + artist + year. */
export type AlbumResult = {
  id?: string;
  name: string;
  artist?: string;
  year?: string;
  language?: string;
  image?: ImageVariant[];
  artwork?: string;
};

export type PlayedHistoryItem = { song: Song; playedAt: number };

export type Playlist = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  songs: Song[];
};

export type RepeatMode = 'off' | 'all' | 'one';
