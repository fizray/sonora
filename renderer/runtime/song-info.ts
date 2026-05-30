// Song-info pipeline (renderer-native port). In Electron this round-trips the
// raw GetPlayerResponse to the backend and back; in Tauri the renderer has
// direct page access, so we extract + process here and push the finished
// SongInfo to Rust (for Discord/scrobbler) while also exposing getSongInfo()
// locally (for synced-lyrics). NativeImage handling is dropped — consumers use
// the image URL. Mirrors src/providers/song-info.ts handleData + song-info-front.

import type { MusicPlayer } from './plugin';

export enum MediaType {
  Audio = 'AUDIO',
  OriginalMusicVideo = 'ORIGINAL_MUSIC_VIDEO',
  UserGeneratedContent = 'USER_GENERATED_CONTENT',
  PodcastEpisode = 'PODCAST_EPISODE',
  OtherVideo = 'OTHER_VIDEO',
}

export interface SongInfo {
  title: string;
  alternativeTitle?: string;
  artist: string;
  artistUrl?: string;
  views: number;
  uploadDate?: string;
  imageSrc?: string | null;
  isPaused?: boolean;
  songDuration: number;
  elapsedSeconds?: number;
  url?: string;
  album?: string | null;
  videoId: string;
  playlistId?: string;
  mediaType: MediaType;
  tags?: string[];
}

export enum SongInfoEvent {
  VideoSrcChanged = 'peard:video-src-changed',
  PlayOrPaused = 'peard:play-or-paused',
  TimeChanged = 'peard:time-changed',
}

const suffixesToRemove = [
  /\s*(- topic)$/i,
  /\s*vevo$/i,
  /\s*[(|[]official(.*?)[)|\]]/i,
  /\s*[(|[]((lyrics?|visualizer|audio)\s*(video)?)[)|\]]/i,
  /\s*[(|[](performance video)[)|\]]/i,
  /\s*[(|[](clip official)[)|\]]/i,
  /\s*[(|[](video version)[)|\]]/i,
  /\s*[(|[](HD|HQ)\s*?(?:audio)?[)|\]]$/i,
  /\s*[(|[](live)[)|\]]$/i,
  /\s*[(|[]4K\s*?(?:upgrade)?[)|\]]$/i,
];

function cleanupName(name: string): string {
  if (!name) return name;
  for (const suffix of suffixesToRemove) name = name.replace(suffix, '');
  return name;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PlayerResponse = any;
type SongInfoPlayer = MusicPlayer & {
  getPlayerResponse: () => PlayerResponse;
  getVideoData: () => {
    title: string;
    author: string;
    video_id: string;
    list?: string;
  };
  // YT's player API overloads addEventListener with a custom (name, data) form.
  addEventListener: (
    type: 'videodatachange',
    listener: (name: string, data: unknown) => void,
  ) => void;
};

let songInfo: SongInfo = {} as SongInfo;
export const getSongInfo = () => songInfo;

const listeners = new Set<(info: SongInfo, event: SongInfoEvent) => void>();
export const onSongInfo = (cb: (info: SongInfo, event: SongInfoEvent) => void) =>
  listeners.add(cb);

function emit(event: SongInfoEvent) {
  for (const cb of listeners) {
    try {
      cb(songInfo, event);
    } catch (err) {
      console.error('[pear] song-info listener failed:', err);
    }
  }
  // Push to Rust for native consumers (Discord/scrobbler) + renderer plugins.
  window.ipcRenderer?.send('peard:update-song-info', songInfo, event);
}

function processPlayerResponse(data: PlayerResponse): SongInfo | null {
  if (!data) return null;

  const info: SongInfo = {
    title: '',
    alternativeTitle: '',
    artist: '',
    artistUrl: '',
    views: 0,
    uploadDate: '',
    imageSrc: '',
    isPaused: undefined,
    songDuration: 0,
    elapsedSeconds: 0,
    url: '',
    album: undefined,
    videoId: '',
    playlistId: '',
    mediaType: MediaType.Audio,
    tags: [],
  };

  const microformat = data.microformat?.microformatDataRenderer;
  if (microformat) {
    info.uploadDate = microformat.uploadDate;
    info.url = microformat.urlCanonical?.split('&')[0];
    try {
      info.playlistId =
        new URL(microformat.urlCanonical).searchParams.get('list') ?? '';
    } catch {
      info.playlistId = '';
    }
    if (microformat.pageOwnerDetails?.externalChannelId) {
      info.artistUrl = `https://music.youtube.com/channel/${microformat.pageOwnerDetails.externalChannelId}`;
    }
    info.alternativeTitle = microformat.linkAlternates?.find(
      (link: { title?: string }) => link.title,
    )?.title;
    info.tags = Array.isArray(microformat.tags) ? microformat.tags : [];
  }

  const videoDetails = data.videoDetails;
  if (!videoDetails) return null;

  info.title = cleanupName(videoDetails.title);
  info.artist = cleanupName(videoDetails.author);
  info.views = Number(videoDetails.viewCount);
  info.songDuration = Number(videoDetails.lengthSeconds);
  info.elapsedSeconds = videoDetails.elapsedSeconds ?? 0;
  info.isPaused = videoDetails.isPaused;
  info.videoId = videoDetails.videoId;
  info.album = videoDetails.album;

  switch (videoDetails.musicVideoType) {
    case 'MUSIC_VIDEO_TYPE_ATV':
      info.mediaType = MediaType.Audio;
      break;
    case 'MUSIC_VIDEO_TYPE_OMV':
      info.mediaType = MediaType.OriginalMusicVideo;
      break;
    case 'MUSIC_VIDEO_TYPE_UGC':
      info.mediaType = MediaType.UserGeneratedContent;
      break;
    case 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE':
      info.mediaType = MediaType.PodcastEpisode;
      break;
    default:
      info.mediaType = MediaType.OtherVideo;
      break;
  }

  const thumbnails = videoDetails.thumbnail?.thumbnails;
  info.imageSrc = thumbnails?.at(-1)?.url?.split('?')?.at(0);

  return info;
}

/** Wire the song-info pipeline to the player API. Call once from the loader. */
export function setupSongInfo(api: MusicPlayer): void {
  const player = api as SongInfoPlayer;

  const refresh = (event: SongInfoEvent) => {
    const processed = processPlayerResponse(player.getPlayerResponse());
    if (processed) {
      songInfo = processed;
      emit(event);
    }
  };

  // Initial + on every track change.
  player.addEventListener('videodatachange', (name: string) => {
    if (name === 'dataloaded' || name === 'dataupdated') {
      refresh(SongInfoEvent.VideoSrcChanged);
    }
  });

  const video = document.querySelector('video');
  if (video) {
    const onPlayPause = (paused: boolean) => {
      songInfo.isPaused = paused;
      songInfo.elapsedSeconds = Math.floor(video.currentTime);
      emit(SongInfoEvent.PlayOrPaused);
    };
    video.addEventListener('playing', () => onPlayPause(false));
    video.addEventListener('pause', () => onPlayPause(true));
    // timeupdate fires ~4x/s; throttle the cross-process push to ~1x/s.
    let lastTimePush = 0;
    video.addEventListener('timeupdate', () => {
      songInfo.elapsedSeconds = Math.floor(video.currentTime);
      const now = Date.now();
      if (now - lastTimePush >= 1000) {
        lastTimePush = now;
        emit(SongInfoEvent.TimeChanged);
      }
    });
  }

  // Seed immediately if a song is already loaded.
  refresh(SongInfoEvent.VideoSrcChanged);
}
