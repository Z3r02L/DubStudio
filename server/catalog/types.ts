/** Shared data contracts for online catalog, subtitle, video, and audio discovery. */

export interface CatalogItem {
  id: string;
  malId?: number;
  anidbId?: number;
  anilibriaId?: number;
  imdbId?: string;
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  titleJa?: string;
  type: 'anime' | 'series' | 'movie';
  year?: number;
  episodesCount?: number;
  poster?: string;
  score?: string;
  synopsis?: string;
}

export interface CatalogCharacter {
  id: string;
  name: string;
  role: 'Main' | 'Supporting';
  gender?: 'male' | 'female' | 'neutral';
  aliases?: string[];
  avatar?: string;
}

export interface CharacterSearchResult extends CatalogCharacter {
  animeTitle?: string;
  note?: string;
  source: string;
  anidbId?: number;
  anidbUrl?: string;
}

export interface CatalogEpisode {
  number: number;
  title: string;
  aired?: string;
  durationSec?: number;
}

export interface OnlineSubtitleTrack {
  id: string;
  lang: 'ru' | 'en' | string;
  langLabel: string;
  url: string;
  filename: string;
  source: string;
  downloads?: number;
  format?: string;
}

export interface OnlineVideoSource {
  id: string;
  kind: 'hls' | 'mp4' | 'youtube';
  url: string;
  youtubeId?: string;
  label: string;
  source: string;
  durationSec?: number;
  exactMatch?: boolean;
  quality?: string;
  audioLang?: 'jp' | 'en' | 'dual' | 'original' | 'unknown';
  subtitleMode?: 'none' | 'ru' | 'en';
  codec?: string;
}

export interface OnlineAudioTrack {
  id: string;
  url: string;
  label: string;
  source: string;
  lang: 'ru' | 'en' | 'jp' | 'unknown';
  format: string;
  durationSec?: number;
  kind: 'audio' | 'video-audio';
}

