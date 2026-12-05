/**
 * Online anime, series, movie catalog and RU/EN subtitle & video proxy barrel.
 * Implementation is decomposed by domain under ./catalog/.
 */

export type {
  CatalogItem,
  CatalogCharacter,
  CharacterSearchResult,
  CatalogEpisode,
  OnlineSubtitleTrack,
  OnlineVideoSource,
  OnlineAudioTrack,
} from './catalog/types.ts';

export {
  searchOnlineCatalog,
  resolveImdbIdByTitle,
} from './catalog/catalogSearch.ts';

export {
  getAnimeDetails,
  getAnilibriaDetails,
  getImdbDetails,
} from './catalog/catalogDetails.ts';

export { searchOnlineCharacters } from './catalog/anidbCharacters.ts';

export { searchOnlineSubtitles } from './catalog/subtitles.ts';

export {
  looksLikeValidSubtitleText,
  downloadOnlineSubtitle,
  fetchBestOnlineSubtitles,
} from './catalog/subtitleDownload.ts';

export { searchOnlineVideos } from './catalog/mediaDiscovery.ts';
export { searchOnlineAudioTracks } from './catalog/audioDiscovery.ts';
