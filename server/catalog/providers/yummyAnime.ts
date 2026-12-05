import {
  BROWSER_USER_AGENT,
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  getCached,
  setCached,
} from "../shared.ts";
import { NSFW_BLOCK_RE, hasWrongSeasonMarker } from "./mediaClassifier.ts";
import {
  isAllowedKodikIframe,
  isAllowedKodikTranslation,
  isCleanOriginalKodikLabel,
  rankKodikTranslation,
  resolveKodikDirectHls,
} from "./kodikCore.ts";

// --- YummyAnime (old.yummyani.me / api.yani.tv + yummyanime.tv) Kodik Providers ---

export interface YummyKodikEpisodeResult {
  id: string;
  url: string;
  quality: string;
  dubLabel: string;
  subtitleMode: 'none' | 'ru' | 'en';
  tierRank: number;
}

export async function searchYummyKodikEpisodes(params: {
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  malId?: number;
  season: number;
  episode: number;
  isAnime: boolean;
}): Promise<YummyKodikEpisodeResult[]> {
  if (!params.isAnime) return [];

  const queries = Array.from(
    new Set(
      [params.titleRomaji, params.titleEn, params.titleRu]
        .map((s) => (s || '').trim())
        .filter((s) => s.length >= 3)
    )
  ).slice(0, 2);
  if (queries.length === 0) return [];

  const animeCacheKey = `yani:anime:v2:${params.malId || queries[0].toLowerCase()}:s${params.season}`;
  let animeId = getCached<number | null>(animeCacheKey);

  if (animeId === null) {
    const compareTerms = [params.titleRu, params.titleEn, params.titleRomaji].filter(
      (s): s is string => Boolean(s && s.length >= 3)
    );
    let matchedId: number | null = null;

    for (const q of queries) {
      const res = await fetchJsonWithTimeout<{
        response?: Array<{
          anime_id?: number;
          title?: string;
          remote_ids?: { myanimelist_id?: number | null };
        }>;
      }>(`https://api.yani.tv/search?q=${encodeURIComponent(q)}`, {}, 5500);

      const list = res?.response || [];
      let matched = params.malId
        ? list.find((a) => Number(a.remote_ids?.myanimelist_id) === params.malId)
        : undefined;

      if (!matched && list.length > 0) {
        matched = list.find((a) => {
          if (!a.title) return false;
          if (hasWrongSeasonMarker(a.title, params.season)) return false;
          return compareTerms.some((t) => computeTitleSimilarity(t, a.title!) >= 0.45);
        });
      }

      if (matched?.anime_id) {
        matchedId = matched.anime_id;
        break;
      }
    }

    animeId = matchedId;
    setCached(animeCacheKey, animeId, 20 * 60 * 1000);
  }

  if (!animeId) return [];

  const videosCacheKey = `yani:videos:${animeId}`;
  let videos = getCached<
    Array<{
      number?: string;
      iframe_url?: string;
      data?: { player?: string; dubbing?: string };
    }>
  >(videosCacheKey);

  if (!videos) {
    const vRes = await fetchJsonWithTimeout<{
      response?: Array<{
        number?: string;
        iframe_url?: string;
        data?: { player?: string; dubbing?: string };
      }>;
    }>(`https://api.yani.tv/anime/${animeId}/videos`, {}, 6000);
    videos = vRes?.response || [];
    setCached(videosCacheKey, videos, 15 * 60 * 1000);
  }

  const epMatches = videos
    .filter((v) => {
      if (!v.iframe_url || !v.iframe_url.includes('kodik')) return false;
      const num = Number(v.number);
      if (!Number.isFinite(num) || num !== params.episode) return false;
      return isAllowedKodikTranslation(v.data?.dubbing || '');
    })
    .sort((a, b) => rankKodikTranslation(a.data?.dubbing || '') - rankKodikTranslation(b.data?.dubbing || ''))
    .slice(0, 2);

  const resolved = await Promise.all(
    epMatches.map(async (entry, idx) => {
      const hls = await resolveKodikDirectHls(entry.iframe_url!, 'https://old.yummyani.me/');
      if (!hls) return null;
      const dub = (entry.data?.dubbing || 'Субтитры').trim();
      const isCleanOrig = isCleanOriginalKodikLabel(dub);
      return {
        id: `old-yummy-kodik-${animeId}-e${params.episode}-${idx}`,
        url: hls.url,
        quality: hls.quality,
        dubLabel: dub,
        subtitleMode: (isCleanOrig ? 'none' : 'ru') as 'none' | 'ru' | 'en',
        tierRank: isCleanOrig ? 24 + idx : 108 + idx * 4,
      };
    })
  );

  return resolved.filter((x): x is YummyKodikEpisodeResult => Boolean(x));
}

/** Parse fast-search HTML from https://yummyanime.tv/engine/ajax/controller.php?mod=search */
export function parseYummyAnimeTvSearchHtml(
  html: string
): Array<{ id: string; path: string; title: string; year?: number }> {
  const results: Array<{ id: string; path: string; title: string; year?: number }> = [];
  const seen = new Set<string>();
  const cardRe =
    /<a[^>]*href="(\/(\d+)-[^"]+\.html)"[^>]*class="[^"]*fast-search-result-item[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(cardRe)) {
    const path = m[1];
    const id = m[2];
    const body = m[3];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const titleRaw = body.match(/<b>([\s\S]*?)<\/b>/i)?.[1] || '';
    const title = titleRaw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!title) continue;
    const yearMatch = body.match(/\b(19\d{2}|20\d{2})\b/);
    results.push({
      id,
      path,
      title,
      year: yearMatch ? Number(yearMatch[1]) : undefined,
    });
  }
  return results;
}

export async function searchYummyAnimeTvEpisodes(params: {
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  season: number;
  episode: number;
  isAnime: boolean;
  isMovie?: boolean;
}): Promise<YummyKodikEpisodeResult[]> {
  if (!params.isAnime && !params.isMovie) return [];

  const queries = Array.from(
    new Set(
      [params.titleRu, params.titleEn, params.titleRomaji]
        .map((s) => (s || '').replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim())
        .filter((s) => s.length >= 3)
    )
  ).slice(0, 2);
  if (queries.length === 0) return [];

  const matchCacheKey = `yummytv:match:${queries[0].toLowerCase()}:s${params.season}:m${params.isMovie ? 1 : 0}`;
  let matchedItem = getCached<{ id: string; path: string; title: string } | null>(matchCacheKey);

  if (matchedItem === null) {
    const compareTerms = Array.from(
      new Set(
        [params.titleRu, params.titleEn, params.titleRomaji].filter((s): s is string =>
          Boolean(s && s.length >= 3)
        )
      )
    );
    let best: { id: string; path: string; title: string; score: number } | null = null;

    for (const q of queries) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      let html = '';
      try {
        const res = await fetch('https://yummyanime.tv/engine/ajax/controller.php?mod=search', {
          method: 'POST',
          headers: {
            'User-Agent': BROWSER_USER_AGENT,
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            Referer: 'https://yummyanime.tv/',
          },
          body: new URLSearchParams({ query: q }).toString(),
          signal: controller.signal,
        });
        if (res.ok) html = await res.text();
      } catch {
        // ignore and try fallback query
      } finally {
        clearTimeout(timer);
      }

      if (!html) continue;
      for (const item of parseYummyAnimeTvSearchHtml(html)) {
        if (NSFW_BLOCK_RE.test(item.title)) continue;
        if (hasWrongSeasonMarker(item.title, params.season)) continue;
        const slugText = item.path.replace(/^\/\d+-|\.html$/g, '').replace(/-/g, ' ');
        let sim = 0;
        for (const term of compareTerms) {
          sim = Math.max(
            sim,
            computeTitleSimilarity(term, item.title),
            computeTitleSimilarity(term, slugText)
          );
        }
        if (sim < 0.36) continue;
        let score = sim * 100;
        if (params.season > 1 && new RegExp(`\\b${params.season}\\b`).test(item.title)) {
          score += 15;
        }
        if (!best || score > best.score) {
          best = { id: item.id, path: item.path, title: item.title, score };
        }
      }
      if (best && best.score >= 78) break;
    }

    matchedItem = best ? { id: best.id, path: best.path, title: best.title } : null;
    setCached(matchCacheKey, matchedItem, 20 * 60 * 1000);
  }

  if (!matchedItem) return [];

  const slotCacheKey = `yummytv:kodik-src:${matchedItem.id}`;
  let kodikIframeUrl = getCached<string | null>(slotCacheKey);
  if (kodikIframeUrl === null) {
    let foundSrc: string | null = null;
    for (const slot of [1, 0]) {
      const slotRes = await fetchJsonWithTimeout<{
        status?: boolean;
        data?: { name?: string; src?: string };
      }>(
        `https://yummyanime.tv/engine/ajax/controller.php?mod=player&id=${encodeURIComponent(matchedItem.id)}&slot=${slot}`,
        {
          'User-Agent': BROWSER_USER_AGENT,
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `https://yummyanime.tv${matchedItem.path}`,
        },
        5500
      );
      const validKodik = slotRes?.data?.src ? isAllowedKodikIframe(slotRes.data.src) : null;
      if (validKodik) {
        foundSrc = validKodik;
        break;
      }
    }
    kodikIframeUrl = foundSrc;
    setCached(slotCacheKey, kodikIframeUrl, 15 * 60 * 1000);
  }

  if (!kodikIframeUrl) return [];

  const kodikHtml = await fetchTextWithTimeout(
    kodikIframeUrl,
    { Referer: 'https://yummyanime.tv/' },
    6000
  );
  if (!kodikHtml) return [];

  const parsedKodik = new URL(kodikIframeUrl);
  const isVideoMovie = parsedKodik.pathname.startsWith('/video/');
  const trMatches = [
    ...kodikHtml.matchAll(
      /<option[^>]*data-media-id="(\d+)"[^>]*data-media-hash="([a-z0-9]+)"[^>]*>([^<]+)<\/option>/gi
    ),
  ]
    .map((m) => ({
      mediaId: m[1],
      mediaHash: m[2],
      label: m[3].replace(/\(\d+\s*эп\.?\)/i, '').trim(),
    }))
    .filter((t) => isAllowedKodikTranslation(t.label))
    .sort((a, b) => rankKodikTranslation(a.label) - rankKodikTranslation(b.label))
    .slice(0, 2);

  if (trMatches.length === 0) return [];

  const resolved = await Promise.all(
    trMatches.map(async (tr, idx) => {
      let targetIframe = '';
      if (isVideoMovie) {
        targetIframe = `${parsedKodik.origin}/video/${tr.mediaId}/${tr.mediaHash}/720p`;
      } else {
        const serialUrl = `${parsedKodik.origin}/serial/${tr.mediaId}/${tr.mediaHash}/720p`;
        const serialHtml = await fetchTextWithTimeout(
          serialUrl,
          { Referer: 'https://yummyanime.tv/' },
          6000
        );
        if (!serialHtml) return null;
        const epMatch = serialHtml.match(
          new RegExp(
            `<option[^>]*value="${params.episode}"[^>]*data-id="(\\d+)"[^>]*data-hash="([a-z0-9]+)"`,
            'i'
          )
        );
        if (!epMatch) return null;
        targetIframe = `${parsedKodik.origin}/seria/${epMatch[1]}/${epMatch[2]}/720p`;
      }

      const hls = await resolveKodikDirectHls(targetIframe, 'https://yummyanime.tv/');
      if (!hls) return null;
      const isCleanOrig = isCleanOriginalKodikLabel(tr.label);
      return {
        id: `yummytv-kodik-${matchedItem!.id}-e${params.episode}-${idx}`,
        url: hls.url,
        quality: hls.quality,
        dubLabel: tr.label || 'Субтитры',
        subtitleMode: (isCleanOrig ? 'none' : 'ru') as 'none' | 'ru' | 'en',
        tierRank: isCleanOrig ? 26 + idx : 110 + idx * 4,
      };
    })
  );

  return resolved.filter((x): x is YummyKodikEpisodeResult => Boolean(x));
}
