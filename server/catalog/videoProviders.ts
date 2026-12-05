/**
 * Barrel re-exporting online video classifiers and providers under ./providers/.
 * Preserves public contracts for ./mediaDiscovery.ts and ./subtitles.ts.
 */

export {
  NSFW_BLOCK_RE,
  NON_EPISODE_CLIP_RE,
  SOFTSUB_GROUP_RE,
  OTHER_LANG_HARDSUB_RE,
  hasForeignDubMarker,
  hasWrongSeasonMarker,
  scoreEpisodeFilename,
  probeMediaStreams,
  classifyAudioForAnime,
  classifyVideoSubtitles,
} from "./providers/mediaClassifier.ts";

export { searchRutubeOriginalSubbedEpisodes } from "./providers/rutube.ts";

export {
  searchYummyKodikEpisodes,
  searchYummyAnimeTvEpisodes,
  parseYummyAnimeTvSearchHtml,
} from "./providers/yummyAnime.ts";

export { searchJoySiteEpisodes } from "./providers/joySites.ts";

export { searchInternetArchiveEpisodes } from "./providers/internetArchive.ts";
export type { RankedVideoSource } from "./providers/internetArchive.ts";

export type {
  AnisubTvSubtitleTrack,
  AnisubTvEpisodeResult,
} from "./providers/anisubTv.ts";
export { searchAnisubTvEpisode } from "./providers/anisubTv.ts";
