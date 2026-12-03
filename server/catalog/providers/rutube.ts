import { computeTitleSimilarity, fetchJsonWithTimeout } from "../shared.ts";
import {
  ENG_SUB_RE,
  NSFW_BLOCK_RE,
  OTHER_LANG_HARDSUB_RE,
  RAW_NO_SUB_RE,
  RUS_SUB_RE,
  hasWrongSeasonMarker,
  scoreEpisodeFilename,
} from "./mediaClassifier.ts";

const RUTUBE_DUB_OR_NON_EP_RE =
  /\b(anilibria|anidub|animaunt|sameband|dream\s*cast|dreamcast|jam\s*club|shiza|studioband|anistar|kansai|shibuya|recap|react|coloring|mmv|amv|fight\s*scenes?|demo)\b|дубляж|озвучк|анилибри|анимаунт|студийная\s*банда|анистар|главы|глава|манга|манхва|ранобэ|слушать|аудиокнига|пересказ|реакци|обзор|за\s*\d+\s*минут|трейлер|тизер|опенинг|эндинг|стрим|запись\s*встречи/i;

export async function searchRutubeOriginalSubbedEpisodes(params: {
  titleRu?: string;
  titleEn: string;
  episode: number;
  season: number;
  isAnime: boolean;
}): Promise<
  Array<{
    id: string;
    m3u8Url: string;
    title: string;
    durationSec: number;
    subtitleMode: 'none' | 'ru' | 'en';
    tierRank: number;
    labelTag: string;
  }>
> {
  const baseTitle = (params.titleRu || params.titleEn || '').trim();
  if (baseTitle.length < 3) return [];

  // Query both clean RAW/original (Tier 1) and RU-subbed (Tier 2) on Rutube in parallel
  const queries = params.isAnime
    ? [
        `${baseTitle} ${params.episode} серия без субтитров`,
        `${baseTitle} ${params.episode} серия субтитры`,
      ]
    : [`${baseTitle} ${params.episode} серия субтитры`];

  const responses = await Promise.all(
    queries.map((q) =>
      fetchJsonWithTimeout<{
        results?: Array<{ id?: string; title?: string; duration?: number }>;
      }>(
        `https://rutube.ru/api/search/video/?query=${encodeURIComponent(q)}&format=json`,
        { 'User-Agent': 'DubDeskStudio/1.0' },
        5500
      )
    )
  );

  const seenIds = new Set<string>();
  const rawItems: Array<{ id: string; title: string; duration: number }> = [];
  for (const res of responses) {
    for (const v of res?.results || []) {
      if (!v.id || !v.title || seenIds.has(v.id)) continue;
      seenIds.add(v.id);
      rawItems.push({ id: v.id, title: v.title, duration: Number(v.duration || 0) });
    }
  }

  const candidates = rawItems
    .filter((v) => {
      if (v.duration < 1000 || v.duration > 2600) return false; // Full anime episode length only (16–43 min)
      if (NSFW_BLOCK_RE.test(v.title) || RUTUBE_DUB_OR_NON_EP_RE.test(v.title)) return false;
      if (hasWrongSeasonMarker(v.title, params.season)) return false;
      if (OTHER_LANG_HARDSUB_RE.test(v.title)) return false;

      // Require explicit original / subtitle / RAW tag on Rutube so unlabeled Russian dubs are excluded
      const hasOrigOrSubTag =
        /(?:субтитр|без\s*субтитр|оригинал|японск|\bсуб\b|\brus\s*sub\b|\bru\s*sub\b|\beng\s*sub\b|\bsub\b|\braw\b)/i.test(
          v.title
        );
      if (params.isAnime && !hasOrigOrSubTag) return false;

      const sim = Math.max(
        params.titleRu ? computeTitleSimilarity(params.titleRu, v.title) : 0,
        computeTitleSimilarity(params.titleEn, v.title)
      );
      if (sim < 0.42) return false;

      if (scoreEpisodeFilename(v.title, params.episode) < 70) return false;
      return true;
    })
    .slice(0, 4);

  const resolved = await Promise.all(
    candidates.map(async (c) => {
      const opt = await fetchJsonWithTimeout<{
        video_balancer?: { m3u8?: string; default?: string };
      }>(
        `https://rutube.ru/api/play/options/${encodeURIComponent(c.id)}/?format=json`,
        { 'User-Agent': 'DubDeskStudio/1.0' },
        5000
      );
      const m3u8Url = opt?.video_balancer?.m3u8 || opt?.video_balancer?.default || '';
      if (!m3u8Url.startsWith('https://')) return null;

      const isRaw =
        (RAW_NO_SUB_RE.test(c.title) || /оригинал/i.test(c.title)) &&
        !RUS_SUB_RE.test(c.title) &&
        !/(?<!без\s)субтитр/i.test(c.title);
      const isEn =
        ENG_SUB_RE.test(c.title) && !/(?<!без\s)субтитр|rus\s*sub|ru\s*sub/i.test(c.title);
      const subtitleMode: 'none' | 'ru' | 'en' = isRaw ? 'none' : isEn ? 'en' : 'ru';
      const tierRank = subtitleMode === 'none' ? 28 : subtitleMode === 'ru' ? 115 : 215;
      const labelTag =
        subtitleMode === 'none'
          ? 'Без субтитров (RAW)'
          : subtitleMode === 'ru'
            ? 'RU субтитры'
            : 'EN субтитры';

      return {
        id: c.id,
        m3u8Url,
        title: c.title,
        durationSec: Math.round(c.duration),
        subtitleMode,
        tierRank,
        labelTag,
      };
    })
  );

  return resolved.filter((x): x is NonNullable<typeof x> => Boolean(x));
}
