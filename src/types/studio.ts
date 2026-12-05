export const STUDIO_TRACK_COLORS = [
  '#3B82F6', // Cobalt
  '#14B8A6', // Teal
  '#F59E0B', // Amber
  '#EC4899', // Rose
  '#8B5CF6', // Violet
  '#10B981', // Emerald
  '#F97316', // Terracotta
  '#06B6D4', // Cyan
  '#EAB308', // Ochre
  '#6366F1', // Indigo
  '#84CC16', // Sage Lime
  '#EF4444', // Crimson
] as const;

export const FALLBACK_STORYBOARD_FRAMES = [
  '/src/assets/images/anime_scene_noir_station_1796198124503.jpg',
  '/src/assets/images/anime_scene_bridge_cockpit_1796198122881.jpg',
  '/src/assets/images/anime_scene_neon_alley_1796198126228.jpg',
] as const;

export const SUBTITLE_FONT_OPTIONS = [
  { label: 'Manrope (Современный гротеск)', value: "'Manrope', sans-serif", assName: 'Manrope' },
  { label: 'Plus Jakarta Sans (Чистый санс)', value: "'Plus Jakarta Sans', sans-serif", assName: 'Plus Jakarta Sans' },
  { label: 'Montserrat (Аниме-фансаб)', value: "'Montserrat', sans-serif", assName: 'Montserrat' },
  { label: 'Rubik (Мягкий экранный)', value: "'Rubik', sans-serif", assName: 'Rubik' },
  { label: 'Oswald (Кино-узкий)', value: "'Oswald', sans-serif", assName: 'Oswald' },
  { label: 'PT Serif (Классическая антиква)', value: "'PT Serif', serif", assName: 'PT Serif' },
  { label: 'JetBrains Mono (Таймкод / суфлёр)', value: "'JetBrains Mono', monospace", assName: 'JetBrains Mono' },
] as const;

export type SubtitleBgMode = 'none' | 'box' | 'per-line';

export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number; // px at 1080p-like preview scale (16..56)
  fontWeight: 400 | 500 | 600 | 700 | 800;
  letterSpacing: number; // px (-1..6)
  lineHeight: number; // 1.0..1.8
  textColor: string;
  textColorFromActor?: boolean;
  textAlign: 'left' | 'center' | 'right';
  bottomOffset: number; // % from bottom (2..35)
  maxWidthPercent: number; // 45..96
  showSpeakerName: boolean;
  speakerColorFromTrack: boolean;
  showSecondaryLang: boolean;
  // Outline
  outlineEnabled: boolean;
  outlineWidth: number; // 0..6 px
  outlineColor: string;
  // Shadow
  shadowEnabled: boolean;
  shadowColor: string;
  shadowColorFromActor?: boolean;
  shadowOpacity: number; // 0..1
  shadowOffsetX: number; // -12..12
  shadowOffsetY: number; // -12..12
  shadowBlur: number; // 0..24
  // Background
  bgMode: SubtitleBgMode;
  bgColor: string;
  bgOpacity: number; // 0..1
  bgPaddingX: number; // 4..32
  bgPaddingY: number; // 2..20
  bgRadius: number; // 0..20
  bgBlur: number; // 0..16
}

export interface SubtitlePreset {
  id: string;
  name: string;
  builtIn?: boolean;
  style: SubtitleStyle;
}

export type VoiceGender = 'male' | 'female' | 'neutral';

export interface Character {
  id: string;
  name: string;
  role: 'Main' | 'Supporting';
  gender?: VoiceGender;
  aliases?: string[];
  note?: string;
  avatar?: string;
  color: string;
  actorId: string | null;
  muted: boolean;
  solo: boolean;
}

export interface VoiceActor {
  id: string;
  name: string;
  voiceType: string;
  gender?: VoiceGender;
  color: string;
  discordUserId?: string;
}

export interface CueTake {
  id: string;
  createdAt: number;
  durationSec: number;
  label: string;
}

export interface CueLine {
  id: string;
  characterId: string;
  startTime: number; // seconds
  endTime: number; // seconds
  text: string;
  secondaryText?: string;
  status: 'pending' | 'recorded' | 'approved';
  activeTakeId?: string;
  takes: CueTake[];
  reviewNote?: string;
}

export interface SessionAudioTrack {
  id: string;
  source: 'discord' | 'import' | 'mic' | 'online' | 'video-extract';
  speakerName: string;
  discordUserId?: string;
  actorId: string | null;
  startTime: number; // video timestamp when track begins
  offsetMs: number; // fine sync adjustment (-2000..+2000)
  volume: number; // 0..1.5
  muted: boolean;
  solo: boolean;
  color: string;
  durationSec: number;
  waveformPeaks: number[]; // normalized 0..1
  createdAt: number;
}

export interface EpisodeMeta {
  titleRu: string;
  titleEn: string;
  malId?: number;
  anidbId?: number;
  imdbId?: string;
  season: number;
  episode: number;
  episodeTitle: string;
  poster?: string;
  sourceLabel: string;
  activeSubLang: 'ru' | 'en';
  secondarySubLang?: 'ru' | 'en';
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

export interface DubProject {
  id: string;
  meta: EpisodeMeta;
  durationSec: number;
  videoUrl: string | null; // online hls/mp4/webm/youtube embed URL or local blob URL
  videoSourceKind?: 'hls' | 'mp4' | 'youtube' | 'local' | null;
  videoLabel?: string;
  onlineVideos?: OnlineVideoSource[];
  onlineAudioTracks?: OnlineAudioTrack[];
  characters: Character[];
  actors: VoiceActor[];
  cues: CueLine[];
  audioTracks: SessionAudioTrack[];
  subtitleStyle: SubtitleStyle;
  presets: SubtitlePreset[];
}

export interface ActorConflict {
  id: string;
  actorId: string;
  actorName: string;
  cueA: CueLine;
  cueB: CueLine;
  charAName: string;
  charBName: string;
  gapSec: number; // negative = overlap, positive < 0.8 = tight switch
  timeSec: number;
}

export interface ActorWorkload {
  actor: VoiceActor;
  characterCount: number;
  characters: Character[];
  cueCount: number;
  recordedCount: number;
  totalDurationSec: number;
  sharePercent: number;
  conflicts: ActorConflict[];
  loadStatus: 'free' | 'balanced' | 'heavy';
}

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

export interface CatalogEpisode {
  number: number;
  title: string;
  aired?: string;
  durationSec?: number;
}

export interface CatalogCharacter {
  id: string;
  name: string;
  role: 'Main' | 'Supporting';
  gender?: VoiceGender;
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

export interface OnlineSubtitleTrack {
  id: string;
  lang: string;
  langLabel: string;
  url: string;
  filename: string;
  source: string;
  downloads?: number;
  format?: string;
}

export interface DiscordParticipant {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  isSpeaking: boolean;
  isBot: boolean;
}

export interface DiscordVoiceChannelInfo {
  id: string;
  name: string;
  memberCount: number;
  members: DiscordParticipant[];
}

export interface DiscordGuildInfo {
  id: string;
  name: string;
  iconUrl?: string;
  voiceChannels: DiscordVoiceChannelInfo[];
}

export interface RecordedTrackMeta {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  durationSec: number;
  byteLength: number;
  downloadUrl: string;
}

export interface RecordedDiscordSession {
  sessionId: string;
  channelName: string;
  startedAt: number;
  videoStartTime: number;
  durationSec: number;
  tracks: RecordedTrackMeta[];
}

export interface DiscordStatus {
  configured: boolean;
  botReady: boolean;
  botTag: string | null;
  botError: string | null;
  inviteUrl: string | null;
  connectedGuildId: string | null;
  connectedChannelId: string | null;
  connectedChannelName: string | null;
  recording: boolean;
  recordingSessionId: string | null;
  recordingStartedAt: number | null;
  videoStartTime: number;
  participants: DiscordParticipant[];
  sessions: RecordedDiscordSession[];
  appUrl?: string;
}

export { BUILTIN_SUBTITLE_PRESETS, createInitialFallbackProject } from './studioDefaults';
