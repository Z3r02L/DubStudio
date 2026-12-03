import {
  computeTitleSimilarity,
  fetchTextWithTimeout,
  getCached,
  setCached,
} from "../shared.ts";
import {
  NSFW_BLOCK_RE,
  hasWrongSeasonMarker,
  parsePlayerJsQualityUrls,
} from "./mediaClassifier.ts";

// --- AniSub.tv Clean RAW Video (No Hardcoded Subtitles) + Synced VTT Subtitles Provider ---

export interface AnisubTvSubtitleTrack {
  lang: 'ru' | 'en' | 'ja';
  url: string;
  rawTag: string;
}

export interface AnisubTvEpisodeResult {
  slug: string;
  category: 'anime' | 'movie' | 'dorama';
  title: string;
  episodeTitle: string;
  videoUrl: string;
  kind: 'mp4' | 'hls';
  quality: string;
  subtitles: AnisubTvSubtitleTrack[];
}

function isAllowedAnisubMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'anisub.watchflix.tech' ||
      host.endsWith('.watchflix.tech') ||
      host === 'anisub.tv' ||
      host.endsWith('.anisub.tv')
    );
  } catch {
    return false;
  }
}

function decodeHtmlEntitiesBasic(str: string): string {
  return (str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function searchAnisubTvEpisode(params: {
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  titleJa?: string;
  season: number;
  episode: number;
  isAnime: boolean;
  isMovie?: boolean;
}): Promise<AnisubTvEpisodeResult | null> {
  if (!params.isAnime && !params.isMovie) return null;

  const clean = (s?: string) =>
    (s || '').replace(/["'«»「」『』:!?()]/g, ' ').replace(/\s+/g, ' ').trim();
  const shortEn = params.titleEn.includes(':')
    ? clean(params.titleEn.split(':')[0])
    : clean(params.titleEn);

  const rawQueries = [
    clean(params.titleEn),
    shortEn,
    clean(params.titleRu),
    clean(params.titleRomaji),
  ].filter((q) => q.length >= 3);
  const queries = Array.from(new Set(rawQueries)).slice(0, 3);
  if (queries.length === 0) return null;

  const cacheKey = `anisubtv:v1:${queries[0].toLowerCase()}:s${params.season}e${params.episode}:m${params.isMovie ? 1 : 0}`;
  const cached = getCached<AnisubTvEpisodeResult | null>(cacheKey);
  if (cached !== null) return cached;

  const htmlHeaders = { Accept: 'text/html,application/xhtml+xml,*/*' };

  // 1. Search catalog cards on anisub.tv
  const searchCacheKey = `anisubtv:match:${queries[0].toLowerCase()}:s${params.season}:m${params.isMovie ? 1 : 0}`;
  let matchedCard = getCached<{
    path: string;
    category: 'anime' | 'movie' | 'dorama';
    slug: string;
    title: string;
  } | null>(searchCacheKey);

  if (matchedCard === null) {
    const compareTerms = Array.from(
      new Set(
        [params.titleEn, shortEn, params.titleRomaji, params.titleRu, params.titleJa].filter(
          (s): s is string => Boolean(s && s.length >= 2)
        )
      )
    );

    const candidates: Array<{
      path: string;
      category: 'anime' | 'movie' | 'dorama';
      slug: string;
      title: string;
      score: number;
    }> = [];
    const seenPaths = new Set<string>();

    const cardRe = /<div[^>]*class="[^"]*img-portfolio[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;

    // Query sequentially (primary EN first, fallback only if no strong match) to avoid rate throttling
    for (const q of queries.slice(0, 2)) {
      const html = await fetchTextWithTimeout(
        `https://anisub.tv/search?s=${encodeURIComponent(q)}`,
        htmlHeaders,
        8000
      );
      if (!html) continue;
      for (const m of html.matchAll(cardRe)) {
        const block = m[1];
        const hrefMatch = block.match(/href="(\/(anime|movie|dorama)\/([a-z0-9_-]+))"/i);
        if (!hrefMatch) continue;
        const path = hrefMatch[1];
        const category = hrefMatch[2].toLowerCase() as 'anime' | 'movie' | 'dorama';
        const slug = hrefMatch[3];
        if (seenPaths.has(path)) continue;
        seenPaths.add(path);

        if (params.isAnime && !params.isMovie && category === 'dorama') continue;

        const altMatch = block.match(/<img[^>]*alt="([^"]*)"/i);
        const h3Match = block.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
        const altTitle = decodeHtmlEntitiesBasic(altMatch?.[1] || '');
        const h3Title = decodeHtmlEntitiesBasic((h3Match?.[1] || '').replace(/<[^>]+>/g, ''));
        const slugWords = slug.replace(/[-_]+/g, ' ');
        const combined = `${altTitle} ${h3Title} ${slugWords}`;

        if (NSFW_BLOCK_RE.test(combined)) continue;
        if (hasWrongSeasonMarker(combined, params.season)) continue;

        let sim = 0;
        for (const term of compareTerms) {
          if (params.titleJa && h3Title && h3Title.includes(params.titleJa)) {
            sim = Math.max(sim, 0.96);
          }
          sim = Math.max(
            sim,
            computeTitleSimilarity(term, altTitle),
            computeTitleSimilarity(term, h3Title),
            computeTitleSimilarity(term, slugWords)
          );
        }

        if (sim < 0.38) continue;

        let score = sim * 100;
        if (params.isMovie) {
          if (category === 'movie') score += 14;
        } else {
          if (category === 'anime') score += 16;
          if (category === 'movie') score -= 18;
        }
        if (
          params.season > 1 &&
          new RegExp(`(?:season|s|part|сезон)?[\\s_-]*${params.season}$`, 'i').test(slug)
        ) {
          score += 18;
        }

        candidates.push({
          path,
          category,
          slug,
          title: altTitle || h3Title || slugWords,
          score,
        });
      }
      if (candidates.some((c) => c.score >= 85)) break;
    }

    candidates.sort((a, b) => b.score - a.score);
    matchedCard = candidates[0]
      ? {
          path: candidates[0].path,
          category: candidates[0].category,
          slug: candidates[0].slug,
          title: candidates[0].title,
        }
      : null;
    setCached(searchCacheKey, matchedCard, 25 * 60 * 1000);
  }

  if (!matchedCard) {
    setCached(cacheKey, null, 6 * 60 * 1000);
    return null;
  }

  // 2. Fetch target episode page
  const epUrl =
    matchedCard.category === 'movie'
      ? `https://anisub.tv${matchedCard.path}`
      : `https://anisub.tv${matchedCard.path}/${params.episode}`;
  let epHtml = await fetchTextWithTimeout(epUrl, htmlHeaders, 8500);
  if (!epHtml && matchedCard.category !== 'movie' && params.episode === 1) {
    epHtml = await fetchTextWithTimeout(`https://anisub.tv${matchedCard.path}`, htmlHeaders, 8500);
  }
  if (!epHtml) {
    setCached(cacheKey, null, 5 * 60 * 1000);
    return null;
  }

  // Verify the episode page actually corresponds to the requested episode
  if (matchedCard.category !== 'movie') {
    const activeEpMatch = epHtml.match(
      /data-episode="(\d+)"[^>]*class="[^"]*active[^"]*"|class="[^"]*active[^"]*"[^>]*data-episode="(\d+)"/i
    );
    const activeEpNum = Number(activeEpMatch?.[1] || activeEpMatch?.[2] || 0);
    if (activeEpNum > 0 && activeEpNum !== params.episode) {
      setCached(cacheKey, null, 5 * 60 * 1000);
      return null;
    }
  }

  // 3. Extract clean RAW Playerjs video URL (no burned-in subtitles)
  const fileMatch = epHtml.match(/file\s*:\s*["']([^"']+)["']/i);
  const rawFileSpec = decodeHtmlEntitiesBasic(fileMatch?.[1] || '');
  let videoUrl = '';
  let quality = '720p';
  let kind: 'mp4' | 'hls' = 'mp4';

  if (rawFileSpec) {
    const multiQualities = parsePlayerJsQualityUrls(rawFileSpec).filter((q) =>
      isAllowedAnisubMediaUrl(q.url)
    );
    if (multiQualities.length > 0) {
      multiQualities.sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
      videoUrl = multiQualities[0].url;
      quality = multiQualities[0].quality;
    } else if (isAllowedAnisubMediaUrl(rawFileSpec)) {
      videoUrl = rawFileSpec;
      kind = /\.m3u8(\?|$)/i.test(rawFileSpec) ? 'hls' : 'mp4';
      quality = /1080/.test(rawFileSpec) ? '1080p' : /480/.test(rawFileSpec) ? '480p' : 'HD';
    }
  }

  if (!videoUrl) {
    setCached(cacheKey, null, 5 * 60 * 1000);
    return null;
  }

  // 4. Extract synced VTT/SRT subtitle tracks embedded on the page
  const subtitles: AnisubTvSubtitleTrack[] = [];
  const seenSubUrls = new Set<string>();
  const subRe = /subs\.push\(\s*["']\[([a-z0-9_-]+)\](https:\/\/[^"']+)["']\s*\)/gi;
  for (const sm of epHtml.matchAll(subRe)) {
    const rawTag = sm[1].toLowerCase();
    const subUrl = decodeHtmlEntitiesBasic(sm[2]);
    if (!isAllowedAnisubMediaUrl(subUrl) || seenSubUrls.has(subUrl)) continue;
    if (rawTag.includes('-')) continue;
    const lang: 'ru' | 'en' | 'ja' | null =
      rawTag === 'ru' || rawTag === 'rus'
        ? 'ru'
        : rawTag === 'en' || rawTag === 'eng'
          ? 'en'
          : rawTag === 'jp' || rawTag === 'ja' || rawTag === 'jpn'
            ? 'ja'
            : null;
    if (!lang) continue;
    seenSubUrls.add(subUrl);
    subtitles.push({ lang, url: subUrl, rawTag });
  }

  const epTitleMatch = epHtml.match(/<h2[^>]*id="episode_title"[^>]*>([\s\S]*?)<\/h2>/i);
  const episodeTitle = decodeHtmlEntitiesBasic((epTitleMatch?.[1] || '').replace(/<[^>]+>/g, ''));

  const result: AnisubTvEpisodeResult = {
    slug: matchedCard.slug,
    category: matchedCard.category,
    title: matchedCard.title,
    episodeTitle,
    videoUrl,
    kind,
    quality,
    subtitles,
  };

  // Cache for 8 min so signed watchflix URLs stay well inside expires window
  setCached(cacheKey, result, 8 * 60 * 1000);
  return result;
}
