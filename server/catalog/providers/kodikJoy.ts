import {
  BROWSER_USER_AGENT,
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  getCached,
  setCached,
} from "../shared.ts";
import {
  NSFW_BLOCK_RE,
  hasForeignDubMarker,
  hasWrongSeasonMarker,
  parsePlayerJsQualityUrls,
} from "./mediaClassifier.ts";

// --- Kodik Direct HLS Extractor (YummyAnime, OtakuJoy & AnimeJoy) ---

function decodeKodikLink(encodedSrc: string): string {
  if (!encodedSrc) return '';
  if (encodedSrc.startsWith('https://')) return encodedSrc;
  if (encodedSrc.startsWith('//')) return `https:${encodedSrc}`;

  for (let shift = 0; shift < 26; shift++) {
    const rotated = encodedSrc.replace(/[a-zA-Z]/g, (c) => {
      const base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode(((c.charCodeAt(0) - base + shift) % 26) + base);
    });
    try {
      const padded =
        rotated.length % 4 ? rotated + '='.repeat(4 - (rotated.length % 4)) : rotated;
      const decoded = Buffer.from(padded, 'base64').toString('utf8');
      if (/^(?:https?:)?\/\/[a-z0-9.-]+\//i.test(decoded)) {
        const normalized = decoded.startsWith('//')
          ? `https:${decoded}`
          : decoded.replace(/^http:\/\//i, 'https://');
        if (normalized.startsWith('https://')) return normalized;
      }
    } catch {
      // try next shift
    }
  }
  return '';
}

async function resolveKodikDirectHls(
  rawIframeUrl: string,
  referer = 'https://yummyani.me/'
): Promise<{ url: string; quality: string } | null> {
  const fullUrl = rawIframeUrl.startsWith('//') ? `https:${rawIframeUrl}` : rawIframeUrl;
  let parsed: URL;
  try {
    parsed = new URL(fullUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    parsed.protocol !== 'https:' ||
    !(
      host === 'kodikplayer.com' ||
      host.endsWith('.kodikplayer.com') ||
      host === 'kodik.info' ||
      host === 'aniqit.com'
    )
  ) {
    return null;
  }

  const cacheKey = `kodik:hls:${fullUrl}`;
  const cached = getCached<{ url: string; quality: string } | null>(cacheKey);
  if (cached !== null) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const pageRes = await fetch(fullUrl, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, Referer: referer },
      signal: controller.signal,
    });
    if (!pageRes.ok) {
      setCached(cacheKey, null, 3 * 60 * 1000);
      return null;
    }
    const html = await pageRes.text();
    const upMatch = html.match(/urlParams\s*=\s*'([^']+)'/);
    const vType =
      html.match(/vInfo\.type\s*=\s*["']([^"']+)["']/)?.[1] ||
      html.match(/var\s+type\s*=\s*["']([^"']+)["']/)?.[1];
    const vId =
      html.match(/vInfo\.id\s*=\s*["']([^"']+)["']/)?.[1] ||
      html.match(/var\s+videoId\s*=\s*["']([^"']+)["']/)?.[1];
    const vHash = html.match(/vInfo\.hash\s*=\s*["']([^"']+)["']/)?.[1];

    if (!upMatch || !vType || !vId || !vHash) {
      setCached(cacheKey, null, 3 * 60 * 1000);
      return null;
    }

    const p = JSON.parse(upMatch[1]) as {
      d?: string;
      d_sign?: string;
      pd?: string;
      pd_sign?: string;
      ref?: string;
      ref_sign?: string;
    };

    const formBody = new URLSearchParams({
      d: p.d || '',
      d_sign: p.d_sign || '',
      pd: p.pd || '',
      pd_sign: p.pd_sign || '',
      ref: decodeURIComponent(p.ref || ''),
      ref_sign: p.ref_sign || '',
      bad_user: 'true',
      cdn_is_working: 'true',
      type: vType,
      hash: vHash,
      id: vId,
      info: '{}',
    });

    const ftorRes = await fetch(`${parsed.origin}/ftor`, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Referer: fullUrl,
        Origin: parsed.origin,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: formBody.toString(),
      signal: controller.signal,
    });
    if (!ftorRes.ok) {
      setCached(cacheKey, null, 3 * 60 * 1000);
      return null;
    }
    const data = (await ftorRes.json()) as {
      links?: Record<string, Array<{ src?: string }>>;
    };
    const qualityOrder = ['1080', '720', '480', '360'];
    for (const q of qualityOrder) {
      const encoded = data.links?.[q]?.[0]?.src;
      if (!encoded) continue;
      const decoded = decodeKodikLink(encoded);
      if (decoded.startsWith('https://')) {
        const result = { url: decoded, quality: `${q}p` };
        setCached(cacheKey, result, 12 * 60 * 1000);
        return result;
      }
    }
    setCached(cacheKey, null, 3 * 60 * 1000);
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchYummyKodikEpisodes(params: {
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  malId?: number;
  season: number;
  episode: number;
  isAnime: boolean;
}): Promise<
  Array<{
    id: string;
    url: string;
    quality: string;
    dubLabel: string;
    subtitleMode: 'none' | 'ru' | 'en';
    tierRank: number;
  }>
> {
  if (!params.isAnime) return [];

  const searchQuery = (params.titleRomaji || params.titleEn || params.titleRu || '').trim();
  if (searchQuery.length < 3) return [];

  const animeCacheKey = `yani:anime:${params.malId || searchQuery.toLowerCase()}:s${params.season}`;
  let animeId = getCached<number | null>(animeCacheKey);

  if (animeId === null) {
    const res = await fetchJsonWithTimeout<{
      response?: Array<{
        anime_id?: number;
        title?: string;
        remote_ids?: { myanimelist_id?: number | null };
      }>;
    }>(`https://api.yani.tv/search?q=${encodeURIComponent(searchQuery)}`, {}, 5500);

    const list = res?.response || [];
    let matched = params.malId
      ? list.find((a) => Number(a.remote_ids?.myanimelist_id) === params.malId)
      : undefined;

    if (!matched && list.length > 0) {
      const compareTerms = [params.titleRu, params.titleEn, params.titleRomaji].filter(
        (s): s is string => Boolean(s && s.length >= 3)
      );
      matched = list.find((a) => {
        if (!a.title) return false;
        if (hasWrongSeasonMarker(a.title, params.season)) return false;
        return compareTerms.some((t) => computeTitleSimilarity(t, a.title!) >= 0.45);
      });
    }

    animeId = matched?.anime_id || null;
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
      const dub = (v.data?.dubbing || '').toLowerCase();
      if (!/(субтитр|оригинал|raw|японск)/i.test(dub)) return false;
      if (hasForeignDubMarker(dub) && !/субтитр/i.test(dub)) return false;
      return true;
    })
    .sort((a, b) => {
      const dubA = (a.data?.dubbing || '').toLowerCase();
      const dubB = (b.data?.dubbing || '').toLowerCase();
      const score = (d: string) =>
        /оригинал|raw|без\s*субтитр/.test(d)
          ? 0
          : /crunchyroll/.test(d)
            ? 10
            : /anirise|kazoku|medusa|sanae/.test(d)
              ? 20
              : 30;
      return score(dubA) - score(dubB);
    })
    .slice(0, 2);

  const resolved = await Promise.all(
    epMatches.map(async (entry, idx) => {
      const hls = await resolveKodikDirectHls(entry.iframe_url!, 'https://yummyani.me/');
      if (!hls) return null;
      const dub = (entry.data?.dubbing || 'Субтитры').trim();
      const isCleanOrig = /оригинал|raw|без\s*субтитр/i.test(dub) && !/субтитр/i.test(dub);
      const subtitleMode: 'none' | 'ru' | 'en' = isCleanOrig ? 'none' : 'ru';
      const tierRank = isCleanOrig ? 24 + idx : 108 + idx * 4;
      return {
        id: `kodik-yani-${animeId}-e${params.episode}-${idx}`,
        url: hls.url,
        quality: hls.quality,
        dubLabel: dub,
        subtitleMode,
        tierRank,
      };
    })
  );

  return resolved.filter((x): x is NonNullable<typeof x> => Boolean(x));
}

const CYR_HOMOGLYPH_MAP: Record<string, string> = {
  a: 'а', A: 'А',
  c: 'с', C: 'С',
  e: 'е', E: 'Е',
  o: 'о', O: 'О',
  p: 'р', P: 'Р',
  x: 'х', X: 'Х',
  y: 'у', Y: 'У',
  k: 'к', K: 'К',
  m: 'м', M: 'М',
  t: 'т', T: 'Т',
  h: 'н', H: 'Н',
  b: 'в', B: 'В',
};

function normalizeCyrillicHomoglyphs(text: string): string {
  // OtakuJoy/AnimeJoy occasionally substitutes Latin lookalikes inside Cyrillic titles
  if (!/[а-яё]/i.test(text)) return text;
  return text.replace(/[а-яёa-z]+/gi, (word) => {
    if (!/[а-яё]/i.test(word)) return word;
    return word.replace(/[aceopxykmthb]/gi, (ch) => CYR_HOMOGLYPH_MAP[ch] || ch);
  });
}

async function resolveFsstDirectMp4s(
  embedUrl: string,
  referer = 'https://otakujoy.fun/'
): Promise<Array<{ quality: string; url: string }>> {
  if (!embedUrl.startsWith('https://fsst.online/')) return [];
  const html = await fetchTextWithTimeout(embedUrl, { Referer: referer }, 5000);
  return html ? parsePlayerJsQualityUrls(html) : [];
}

export async function searchJoySiteEpisodes(params: {
  siteHost: 'otakujoy.fun' | 'animejoy.ru';
  siteName: 'OtakuJoy' | 'AnimeJoy';
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  season: number;
  episode: number;
  isAnime: boolean;
}): Promise<
  Array<{
    id: string;
    kind: 'mp4' | 'hls';
    url: string;
    quality: string;
    playerLabel: string;
    animeTitle: string;
    tierRank: number;
  }>
> {
  if (!params.isAnime) return [];
  const origin = `https://${params.siteHost}`;
  const escapedHost = params.siteHost.replace(/\./g, '\\.');

  const rawQueries = [params.titleRomaji, params.titleRu, params.titleEn]
    .map((s) => (s || '').replace(/["':!?()]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 3);
  const queries = Array.from(new Set(rawQueries)).slice(0, 2);
  if (queries.length === 0) return [];

  const newsCacheKey = `${params.siteHost}:news:${queries[0].toLowerCase()}:s${params.season}`;
  let matchedNews = getCached<{ newsId: string; title: string; url: string } | null>(newsCacheKey);

  if (matchedNews === null) {
    const searchCandidates: Array<{ newsId: string; title: string; url: string; score: number }> = [];
    const seenNewsIds = new Set<string>();

    const searchPages = await Promise.all(
      queries.map((q) =>
        fetchTextWithTimeout(
          `${origin}/index.php?do=search&subaction=search&story=${encodeURIComponent(q)}`,
          {},
          5500
        )
      )
    );

    const compareTerms = Array.from(
      new Set(
        [params.titleRu, params.titleEn, params.titleRomaji].filter((s): s is string =>
          Boolean(s && s.length >= 3)
        )
      )
    );

    const cardRe = new RegExp(
      `<h2[^>]*class="[^"]*ntitle[^"]*"[^>]*>[\\s\\S]*?<a[^>]*href="(https://${escapedHost}/[^"]+/(\\d+)-[^"]+\\.html)"[^>]*>([\\s\\S]*?)<\\/a>`,
      'gi'
    );

    for (const html of searchPages) {
      if (!html) continue;
      const matches = [...html.matchAll(cardRe)];
      for (const m of matches) {
        const pageUrl = m[1];
        const newsId = m[2];
        if (seenNewsIds.has(newsId)) continue;
        seenNewsIds.add(newsId);

        const rawTitle = m[3].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        const normTitle = normalizeCyrillicHomoglyphs(rawTitle);
        const slugText =
          pageUrl.split('/').pop()?.replace(/^\d+-|\.html$/g, '').replace(/-/g, ' ') || '';

        if (NSFW_BLOCK_RE.test(normTitle)) continue;

        const seasonMatch = normTitle.match(/(\d+)\s*сезон/i) || slugText.match(/(\d+)\s*sezon/i);
        const pageSeason = seasonMatch ? Number(seasonMatch[1]) : 1;
        if (pageSeason !== params.season) continue;

        const cleanDisplayTitle = normTitle
          .replace(/\[[^\]]*\]/g, '')
          .replace(/\(\d+\s*сезон\)/gi, '')
          .trim();
        let bestSim = 0;
        for (const term of compareTerms) {
          bestSim = Math.max(
            bestSim,
            computeTitleSimilarity(term, cleanDisplayTitle),
            computeTitleSimilarity(term, slugText)
          );
        }
        const score = bestSim > 0 ? bestSim : matches.length === 1 ? 0.55 : 0;
        if (score >= 0.32) {
          searchCandidates.push({ newsId, title: cleanDisplayTitle, url: pageUrl, score });
        }
      }
    }

    searchCandidates.sort((a, b) => b.score - a.score);
    matchedNews = searchCandidates[0]
      ? {
          newsId: searchCandidates[0].newsId,
          title: searchCandidates[0].title,
          url: searchCandidates[0].url,
        }
      : null;
    setCached(newsCacheKey, matchedNews, 20 * 60 * 1000);
  }

  if (!matchedNews) return [];

  const plCacheKey = `${params.siteHost}:pl:${matchedNews.newsId}`;
  let playlistHtml = getCached<string>(plCacheKey);
  if (playlistHtml === null) {
    const plJson = await fetchJsonWithTimeout<{ success?: boolean; response?: string }>(
      `${origin}/engine/ajax/playlists.php?news_id=${encodeURIComponent(matchedNews.newsId)}&xfield=playlist&time=${Date.now()}`,
      {
        'User-Agent': BROWSER_USER_AGENT,
        Referer: matchedNews.url,
        'X-Requested-With': 'XMLHttpRequest',
      },
      6000
    );
    playlistHtml = plJson?.success && typeof plJson.response === 'string' ? plJson.response : '';
    setCached(plCacheKey, playlistHtml, 15 * 60 * 1000);
  }
  if (!playlistHtml) return [];

  const tabNameById = new Map<string, string>();
  for (const m of playlistHtml.matchAll(/<li\s+([^>]*data-id="([^"]+)"[^>]*)>([\s\S]*?)<\/li>/gi)) {
    const attrs = m[1];
    const id = m[2];
    const label = m[3].replace(/<[^>]+>/g, '').trim();
    if (!attrs.includes('data-file=')) {
      tabNameById.set(id, label);
    }
  }

  const epEntries: Array<{ tabId: string; playerName: string; file: string; label: string }> = [];
  for (const m of playlistHtml.matchAll(/<li\s+([^>]*data-file="([^"]+)"[^>]*)>([\s\S]*?)<\/li>/gi)) {
    const attrs = m[1];
    const file = m[2];
    const label = m[3].replace(/<[^>]+>/g, '').trim();
    const tabId = attrs.match(/data-id="([^"]+)"/i)?.[1] || '';
    const playerName = tabNameById.get(tabId) || params.siteName;

    if (/\b(ova|special|спэшл|ова|трейлер|pv)\b/i.test(label)) continue;
    const epNumMatch =
      label.match(/(?:^|\s)0?(\d{1,3})\s*сери/i) || label.match(/^0?(\d{1,3})$/);
    if (!epNumMatch || Number(epNumMatch[1]) !== params.episode) continue;

    epEntries.push({ tabId, playerName, file, label });
  }

  if (epEntries.length === 0) return [];

  const out: Array<{
    id: string;
    kind: 'mp4' | 'hls';
    url: string;
    quality: string;
    playerLabel: string;
    animeTitle: string;
    tierRank: number;
  }> = [];
  const seenUrls = new Set<string>();
  const rankOffset = params.siteName === 'OtakuJoy' ? 0 : 2;

  // 1) Direct 1080p/720p MP4s from "Наш плеер"
  for (const entry of epEntries) {
    if (!entry.file.includes('.mp4')) continue;
    const qualities = parsePlayerJsQualityUrls(entry.file);
    qualities.sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
    for (const q of qualities.slice(0, 2)) {
      if (seenUrls.has(q.url)) continue;
      seenUrls.add(q.url);
      const qNum = parseInt(q.quality, 10) || 720;
      out.push({
        id: `${params.siteName.toLowerCase()}-${matchedNews.newsId}-e${params.episode}-${q.quality}`,
        kind: 'mp4',
        url: q.url,
        quality: q.quality,
        playerLabel: `${params.siteName} · ${entry.playerName} (${q.quality})`,
        animeTitle: matchedNews.title,
        tierRank: (qNum >= 1080 ? 96 : 104) + rankOffset,
      });
    }
  }

  // 2) Direct MP4s from AllVideo (fsst.online)
  if (out.length === 0) {
    const fsstEntry = epEntries.find((e) => e.file.includes('fsst.online/embed/'));
    if (fsstEntry) {
      const fullEmbed = fsstEntry.file.startsWith('//')
        ? `https:${fsstEntry.file}`
        : fsstEntry.file;
      const qualities = await resolveFsstDirectMp4s(fullEmbed, `${origin}/`);
      qualities.sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
      for (const q of qualities.slice(0, 2)) {
        if (seenUrls.has(q.url)) continue;
        seenUrls.add(q.url);
        const qNum = parseInt(q.quality, 10) || 720;
        out.push({
          id: `${params.siteName.toLowerCase()}-allvideo-${matchedNews.newsId}-e${params.episode}-${q.quality}`,
          kind: 'mp4',
          url: q.url,
          quality: q.quality,
          playerLabel: `${params.siteName} · AllVideo (${q.quality})`,
          animeTitle: matchedNews.title,
          tierRank: (qNum >= 1080 ? 98 : 106) + rankOffset,
        });
      }
    }
  }

  // 3) Direct HLS from Kodik tab if neither MP4 player had this episode
  if (out.length === 0) {
    const kodikEntry = epEntries.find((e) => e.file.includes('kodik'));
    if (kodikEntry) {
      const hls = await resolveKodikDirectHls(kodikEntry.file, `${origin}/`);
      if (hls && !seenUrls.has(hls.url)) {
        seenUrls.add(hls.url);
        out.push({
          id: `${params.siteName.toLowerCase()}-kodik-${matchedNews.newsId}-e${params.episode}`,
          kind: 'hls',
          url: hls.url,
          quality: hls.quality,
          playerLabel: `${params.siteName} · Kodik (${hls.quality} HLS)`,
          animeTitle: matchedNews.title,
          tierRank: 112 + rankOffset,
        });
      }
    }
  }

  return out;
}
