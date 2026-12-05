import type { OnlineVideoSource } from "./types.ts";
import { getCached, setCached } from "./shared.ts";
import {
  RankedVideoSource,
  searchAnisubTvEpisode,
  searchInternetArchiveEpisodes,
  searchJoySiteEpisodes,
  searchRutubeOriginalSubbedEpisodes,
  searchYummyAnimeTvEpisodes,
  searchYummyKodikEpisodes,
} from "./videoProviders.ts";

export async function searchOnlineVideos(params: {
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  titleJa?: string;
  malId?: number;
  anilibriaId?: number;
  season?: number;
  episode?: number;
  contentType?: 'anime' | 'series' | 'movie';
}): Promise<OnlineVideoSource[]> {
  const titleEn = params.titleEn.trim();
  const titleRomaji = (params.titleRomaji || '').trim();
  const titleRu = (params.titleRu || '').trim();
  const titleJa = (params.titleJa || '').trim();
  const season = Math.max(1, params.season || 1);
  const episode = Math.max(1, params.episode || 1);
  const isAnime = params.contentType === 'anime' || Boolean(params.malId) || Boolean(params.anilibriaId);

  const cacheKey = `videos:orig:v10-yummy:${params.malId || ''}:${titleEn.toLowerCase()}:${titleRomaji.toLowerCase()}:${titleJa}:s${season}e${episode}:${isAnime ? 'a' : 'w'}`;
  const cached = getCached<OnlineVideoSource[]>(cacheKey);
  if (cached) return cached;

  const sources: RankedVideoSource[] = [];
  const seenUrls = new Set<string>();
  const tasks: Promise<void>[] = [];

  const pushUnique = (item: RankedVideoSource) => {
    if (seenUrls.has(item.url)) return;
    seenUrls.add(item.url);
    sources.push(item);
  };

  const cleanEn = titleEn.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const shortEn = titleEn.includes(':')
    ? titleEn.split(':')[0].replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim()
    : cleanEn;
  const cleanRomaji = titleRomaji.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanJa = titleJa.replace(/["'「」『』:!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const romajiTail = /\bno\s+([a-z]{5,})$/i.exec(cleanRomaji || cleanEn)?.[1]?.trim() || '';
  const coreTerms = Array.from(
    new Set([shortEn, cleanEn, cleanRomaji, romajiTail].filter((s) => s.length >= 3))
  );

  // 0. AniSub.tv — Clean RAW H.264 MP4 without burned-in subtitles (original Japanese audio)
  if (isAnime || params.contentType === 'movie') {
    tasks.push(
      searchAnisubTvEpisode({
        titleEn,
        titleRomaji,
        titleRu,
        titleJa,
        season,
        episode,
        isAnime,
        isMovie: params.contentType === 'movie',
      }).then((anisub) => {
        if (!anisub) return;
        const epSuffix = anisub.episodeTitle ? ` · ${anisub.episodeTitle}` : '';
        pushUnique({
          id: `anisubtv-${anisub.slug}-e${episode}`,
          kind: anisub.kind,
          url: anisub.videoUrl,
          label: `Без субтитров (AniSub.tv) · Оригинал JP (${anisub.quality} ${anisub.kind.toUpperCase()}) · ${anisub.title}${epSuffix}`,
          source: 'AniSub.tv (Оригинал JP, без субт.)',
          exactMatch: true,
          quality: anisub.quality,
          audioLang: 'jp',
          subtitleMode: 'none',
          codec: anisub.kind === 'hls' ? 'HLS' : 'H.264',
          _rank: 6,
        });
      })
    );
  }

  // 1. Internet Archive — Clean RAW, Softsub-MKV, Japanese RAW & Clean MP4
  if (coreTerms.length > 0 || cleanJa.length >= 2) {
    tasks.push(
      searchInternetArchiveEpisodes({
        coreTerms,
        cleanJa,
        season,
        episode,
        isAnime,
      }).then((iaList) => {
        for (const item of iaList) pushUnique(item);
      })
    );
  }

  // 2 & 3. OtakuJoy (otakujoy.fun) & AnimeJoy (animejoy.ru) direct MP4 + AllVideo + Kodik
  if (isAnime && (titleRomaji || titleRu || titleEn)) {
    const joySites: Array<{ siteHost: 'otakujoy.fun' | 'animejoy.ru'; siteName: 'OtakuJoy' | 'AnimeJoy' }> = [
      { siteHost: 'otakujoy.fun', siteName: 'OtakuJoy' },
      { siteHost: 'animejoy.ru', siteName: 'AnimeJoy' },
    ];
    for (const site of joySites) {
      tasks.push(
        searchJoySiteEpisodes({
          ...site,
          titleEn,
          titleRomaji,
          titleRu,
          season,
          episode,
          isAnime,
        }).then((list) => {
          for (const item of list) {
            const fmtBadge =
              item.quality.toUpperCase() === item.kind.toUpperCase()
                ? item.kind.toUpperCase()
                : `${item.quality} ${item.kind.toUpperCase()}`;
            pushUnique({
              id: item.id,
              kind: item.kind,
              url: item.url,
              label: `RU субтитры · Оригинал JP (${fmtBadge}) · ${item.playerLabel}`,
              source: `${site.siteName} (Оригинал JP + RU субт.)`,
              exactMatch: true,
              quality: item.quality,
              audioLang: 'jp',
              subtitleMode: 'ru',
              codec: item.kind === 'hls' ? 'HLS' : 'H.264',
              _rank: item.tierRank,
            });
          }
        })
      );
    }
  }

  const pushYummyList = (
    list: Array<{
      id: string;
      url: string;
      quality: string;
      dubLabel: string;
      subtitleMode: 'none' | 'ru' | 'en';
      tierRank: number;
    }>,
    domainTag: string,
    sourceLabel: string
  ) => {
    for (const item of list) {
      const tag = item.subtitleMode === 'none' ? 'Без субтитров (Оригинал)' : 'RU субтитры';
      pushUnique({
        id: item.id,
        kind: 'hls',
        url: item.url,
        label: `${tag} · Оригинал JP (${item.quality} HLS) · ${domainTag} · ${item.dubLabel}`,
        source: sourceLabel,
        exactMatch: true,
        quality: item.quality,
        audioLang: 'jp',
        subtitleMode: item.subtitleMode,
        codec: 'HLS',
        _rank: item.tierRank,
      });
    }
  };

  // 4a. Old YummyAnime (old.yummyani.me / api.yani.tv) + Kodik Direct HLS
  if (isAnime && (titleRomaji || titleEn || titleRu)) {
    tasks.push(
      searchYummyKodikEpisodes({
        titleEn,
        titleRomaji,
        titleRu,
        malId: params.malId,
        season,
        episode,
        isAnime,
      }).then((list) =>
        pushYummyList(list, 'old.yummyani.me', 'Old YummyAnime (old.yummyani.me · Kodik HLS)')
      )
    );
  }

  // 4b. YummyAnime.tv (https://yummyanime.tv/) + Kodik Direct HLS
  if ((isAnime || params.contentType === 'movie') && (titleRu || titleEn || titleRomaji)) {
    tasks.push(
      searchYummyAnimeTvEpisodes({
        titleEn,
        titleRomaji,
        titleRu,
        season,
        episode,
        isAnime,
        isMovie: params.contentType === 'movie',
      }).then((list) => pushYummyList(list, 'yummyanime.tv', 'YummyAnime.tv (Kodik HLS)'))
    );
  }

  // 5. Rutube Direct HLS (Original RAW without subtitles + RU/EN subbed, zero dubs)
  if (titleRu || titleEn) {
    tasks.push(
      searchRutubeOriginalSubbedEpisodes({
        titleRu,
        titleEn,
        episode,
        season,
        isAnime,
      }).then((rtList) => {
        for (const rt of rtList) {
          pushUnique({
            id: `rutube-${rt.id}`,
            kind: 'hls',
            url: rt.m3u8Url,
            label: `${rt.labelTag} · Оригинал JP (HLS) · ${rt.title}`,
            source: 'Rutube HLS (Оригинал)',
            durationSec: rt.durationSec,
            exactMatch: true,
            audioLang: 'jp',
            subtitleMode: rt.subtitleMode,
            codec: 'HLS',
            _rank: rt.tierRank,
          });
        }
      })
    );
  }

  await Promise.all(tasks);

  // Strict 3-tier priority ordering: 1) Без субтитров (none) -> 2) RU субтитры (ru) -> 3) EN субтитры (en); zero YouTube
  sources.sort((a, b) => a._rank - b._rank);
  const cleaned: OnlineVideoSource[] = sources
    .filter((s) => s.kind !== 'youtube')
    .map(({ _rank: _r, ...rest }) => rest);
  setCached(cacheKey, cleaned, 15 * 60 * 1000);
  return cleaned;
}
