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

export const BUILTIN_SUBTITLE_PRESETS: SubtitlePreset[] = [
  {
    id: 'preset-anime',
    name: 'Аниме-фансаб',
    builtIn: true,
    style: {
      fontFamily: "'Montserrat', sans-serif",
      fontSize: 28,
      fontWeight: 700,
      letterSpacing: 0.2,
      lineHeight: 1.28,
      textColor: '#FFFFFF',
      textColorFromActor: true,
      textAlign: 'center',
      bottomOffset: 8,
      maxWidthPercent: 82,
      showSpeakerName: true,
      speakerColorFromTrack: true,
      showSecondaryLang: false,
      outlineEnabled: true,
      outlineWidth: 2.5,
      outlineColor: '#0A0C10',
      shadowEnabled: true,
      shadowColor: '#000000',
      shadowOpacity: 0.9,
      shadowOffsetX: 0,
      shadowOffsetY: 3,
      shadowBlur: 6,
      bgMode: 'none',
      bgColor: '#0B0D12',
      bgOpacity: 0.65,
      bgPaddingX: 14,
      bgPaddingY: 6,
      bgRadius: 6,
      bgBlur: 0,
    },
  },
  {
    id: 'preset-cinema',
    name: 'Кинотеатр',
    builtIn: true,
    style: {
      fontFamily: "'Manrope', sans-serif",
      fontSize: 26,
      fontWeight: 600,
      letterSpacing: 0.3,
      lineHeight: 1.35,
      textColor: '#FEF3C7',
      textColorFromActor: true,
      textAlign: 'center',
      bottomOffset: 9,
      maxWidthPercent: 78,
      showSpeakerName: false,
      speakerColorFromTrack: false,
      showSecondaryLang: false,
      outlineEnabled: true,
      outlineWidth: 1.5,
      outlineColor: '#0D0F13',
      shadowEnabled: true,
      shadowColor: '#000000',
      shadowOpacity: 0.95,
      shadowOffsetX: 1,
      shadowOffsetY: 2,
      shadowBlur: 8,
      bgMode: 'none',
      bgColor: '#000000',
      bgOpacity: 0.5,
      bgPaddingX: 12,
      bgPaddingY: 6,
      bgRadius: 4,
      bgBlur: 0,
    },
  },
  {
    id: 'preset-streaming',
    name: 'Стриминг (подложка)',
    builtIn: true,
    style: {
      fontFamily: "'Rubik', sans-serif",
      fontSize: 24,
      fontWeight: 500,
      letterSpacing: 0.1,
      lineHeight: 1.38,
      textColor: '#F8FAFC',
      textColorFromActor: true,
      textAlign: 'center',
      bottomOffset: 7,
      maxWidthPercent: 80,
      showSpeakerName: true,
      speakerColorFromTrack: true,
      showSecondaryLang: false,
      outlineEnabled: false,
      outlineWidth: 0,
      outlineColor: '#000000',
      shadowEnabled: true,
      shadowColor: '#000000',
      shadowOpacity: 0.5,
      shadowOffsetX: 0,
      shadowOffsetY: 1,
      shadowBlur: 3,
      bgMode: 'per-line',
      bgColor: '#090B0E',
      bgOpacity: 0.78,
      bgPaddingX: 12,
      bgPaddingY: 4,
      bgRadius: 4,
      bgBlur: 4,
    },
  },
  {
    id: 'preset-teleprompter',
    name: 'Суфлёр актёра',
    builtIn: true,
    style: {
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      fontSize: 32,
      fontWeight: 700,
      letterSpacing: 0.3,
      lineHeight: 1.32,
      textColor: '#FFFFFF',
      textColorFromActor: true,
      textAlign: 'center',
      bottomOffset: 10,
      maxWidthPercent: 88,
      showSpeakerName: true,
      speakerColorFromTrack: true,
      showSecondaryLang: true,
      outlineEnabled: false,
      outlineWidth: 0,
      outlineColor: '#000000',
      shadowEnabled: false,
      shadowColor: '#000000',
      shadowOpacity: 0.4,
      shadowOffsetX: 0,
      shadowOffsetY: 2,
      shadowBlur: 4,
      bgMode: 'box',
      bgColor: '#0D0F13',
      bgOpacity: 0.86,
      bgPaddingX: 20,
      bgPaddingY: 10,
      bgRadius: 8,
      bgBlur: 8,
    },
  },
];

export function createInitialFallbackProject(): DubProject {
  const actors: VoiceActor[] = [
    { id: 'actor-1', name: 'Алексей В.', voiceType: 'Баритон · главные роли', gender: 'male', color: '#3B82F6' },
    { id: 'actor-2', name: 'Мария К.', voiceType: 'Меццо-сопрано · женские роли', gender: 'female', color: '#EC4899' },
    { id: 'actor-3', name: 'Дмитрий Р.', voiceType: 'Характерный · вторые планы', gender: 'male', color: '#F59E0B' },
  ];

  const characters: Character[] = [
    { id: 'char-1', name: 'Spike Spiegel', role: 'Main', gender: 'male', note: 'Спокойный, ироничный тон', color: STUDIO_TRACK_COLORS[0], actorId: 'actor-1', muted: false, solo: false },
    { id: 'char-2', name: 'Jet Black', role: 'Main', gender: 'male', note: 'Низкий хрипловатый голос', color: STUDIO_TRACK_COLORS[2], actorId: 'actor-3', muted: false, solo: false },
    { id: 'char-3', name: 'Faye Valentine', role: 'Main', gender: 'female', note: 'Дерзкая, быстрая подача', color: STUDIO_TRACK_COLORS[3], actorId: 'actor-2', muted: false, solo: false },
    { id: 'char-4', name: 'Asimov Solensan', role: 'Supporting', gender: 'male', note: 'Напряжённый, на взводе', color: STUDIO_TRACK_COLORS[6], actorId: 'actor-1', muted: false, solo: false },
    { id: 'char-5', name: 'Katerina Solensan', role: 'Supporting', gender: 'female', note: 'Тихий, тревожный голос', color: STUDIO_TRACK_COLORS[1], actorId: 'actor-2', muted: false, solo: false },
    { id: 'char-6', name: 'Диктор эфира', role: 'Supporting', gender: 'neutral', note: 'Радио-фильтр, дикторская подача', color: STUDIO_TRACK_COLORS[4], actorId: null, muted: false, solo: false },
  ];

  const cues: CueLine[] = [
    { id: 'cue-1', characterId: 'char-6', startTime: 2.0, endTime: 6.4, text: 'Добро пожаловать в эфир «Большого Выстрела» — шоу для охотников за головами!', secondaryText: 'Welcome to Big Shot, the show for bounty hunters across the solar system!', status: 'pending', takes: [] },
    { id: 'cue-2', characterId: 'char-2', startTime: 7.1, endTime: 11.2, text: 'Опять перец с говядиной, только без говядины. Денег на счёте ноль.', secondaryText: 'Bell peppers and beef again, except there is no beef. We are broke.', status: 'pending', takes: [] },
    { id: 'cue-3', characterId: 'char-1', startTime: 11.5, endTime: 15.6, text: 'Тогда не называй это перцем с говядиной, Джет. Просто скажи «перец».', secondaryText: 'Then do not call it bell peppers and beef, Jet. Just call it peppers.', status: 'pending', takes: [] },
    { id: 'cue-4', characterId: 'char-2', startTime: 16.0, endTime: 20.8, text: 'Тихо. Цель на Тихуане — Асимов Соленсан. За него дают два с половиной миллиона.', secondaryText: 'Quiet. Target on Tijuana — Asimov Solensan. Bounty is two and a half million.', status: 'pending', takes: [] },
    { id: 'cue-5', characterId: 'char-1', startTime: 21.4, endTime: 24.9, text: 'Два с половиной? Ладно, ради такого я даже поднимусь с дивана.', secondaryText: 'Two and a half? Alright, for that I might actually get off the couch.', status: 'pending', takes: [] },
    { id: 'cue-6', characterId: 'char-4', startTime: 25.1, endTime: 29.5, text: 'Катерина, корабль ждёт на седьмом доке. Не оглядывайся, просто иди за мной!', secondaryText: 'Katerina, the ship is waiting at Dock 7. Do not look back, just follow me!', status: 'pending', takes: [] },
    { id: 'cue-7', characterId: 'char-5', startTime: 29.8, endTime: 34.0, text: 'Асимов, они уже перекрыли терминал... Мы не успеем до старта.', secondaryText: 'Asimov, they already locked down the terminal... We will not make it in time.', status: 'pending', takes: [] },
    { id: 'cue-8', characterId: 'char-3', startTime: 35.2, endTime: 39.8, text: 'Какие драматичные проводы! Жаль портить вечер, но награда моя.', secondaryText: 'Such a dramatic farewell! Hate to ruin the evening, but that bounty is mine.', status: 'pending', takes: [] },
    { id: 'cue-9', characterId: 'char-1', startTime: 40.3, endTime: 44.5, text: 'Эй, очередь занимать не учили? Мы нашли его на двадцать минут раньше.', secondaryText: 'Hey, did nobody teach you to wait in line? We found him twenty minutes ago.', status: 'pending', takes: [] },
    { id: 'cue-10', characterId: 'char-4', startTime: 44.2, endTime: 48.0, text: 'Никто из вас не получит ни вулонга! Убирайтесь с дороги!', secondaryText: 'None of you are getting a single woolong! Get out of my way!', status: 'pending', takes: [] },
    { id: 'cue-11', characterId: 'char-2', startTime: 49.0, endTime: 53.6, text: 'Спайк, он пошёл к орбитальным вратам! Запускаю перехватчик по третьему вектору.', secondaryText: 'Spike, he is heading for the orbital gate! Launching intercept along vector three.', status: 'pending', takes: [] },
    { id: 'cue-12', characterId: 'char-5', startTime: 54.5, endTime: 58.8, text: 'Пожалуйста, остановись... Это уже не та жизнь, о которой мы мечтали на Марсе.', secondaryText: 'Please stop... This is not the life we dreamed of back on Mars.', status: 'pending', takes: [] },
    { id: 'cue-13', characterId: 'char-3', startTime: 59.1, endTime: 63.4, text: 'Слишком поздно для разговоров. Джет, прикрой левый фланг!', secondaryText: 'Too late for speeches. Jet, cover the left flank!', status: 'pending', takes: [] },
    { id: 'cue-14', characterId: 'char-1', startTime: 64.5, endTime: 69.2, text: 'Как вода, приятель... Нужно просто двигаться в такт и не ловить пули лицом.', secondaryText: 'Be like water, pal... Just move with the rhythm and do not catch bullets.', status: 'pending', takes: [] },
  ];

  return {
    id: 'project-default',
    meta: {
      titleRu: 'Ковбой Бибоп',
      titleEn: 'Cowboy Bebop',
      malId: 1,
      imdbId: 'tt0213338',
      season: 1,
      episode: 1,
      episodeTitle: 'Asteroid Blues',
      sourceLabel: 'Онлайн-каталог (Jikan / OpenSubtitles)',
      activeSubLang: 'ru',
      secondarySubLang: 'en',
    },
    durationSec: 75,
    videoUrl: null,
    videoSourceKind: null,
    onlineVideos: [],
    characters,
    actors,
    cues,
    audioTracks: [],
    subtitleStyle: BUILTIN_SUBTITLE_PRESETS[0].style,
    presets: BUILTIN_SUBTITLE_PRESETS,
  };
}
