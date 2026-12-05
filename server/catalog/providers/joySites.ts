import {
  BROWSER_USER_AGENT,
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  getCached,
  setCached,
} from "../shared.ts";
import { NSFW_BLOCK_RE, parsePlayerJsQualityUrls } from "./mediaClassifier.ts";
import { resolveKodikDirectHls } from "./kodikCore.ts";

// --- OtakuJoy (otakujoy.fun) & AnimeJoy (animejoy.ru) Episode Provider ---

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

export interface JoySiteEpisodeResult {
  id: string;
  kind: 'mp4' | 'hls';
  url: string;
  quality: string;
  playerLabel: string;
  animeTitle: string;
  tierRank: number;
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
}): Promise<JoySiteEpisodeResult[]> {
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

  const out: JoySiteEpisodeResult[] = [];
  const seenUrls = new Set<string>();
  const rankOffset = params.siteName === 'OtakuJoy' ? 0 : 2;

  const pushQualityMp4s = (
    qualities: Array<{ quality: string; url: string }>,
    idPrefix: string,
    playerTitle: string,
    baseRank1080: number,
    baseRank720: number
  ) => {
    qualities.sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
    for (const q of qualities.slice(0, 2)) {
      if (seenUrls.has(q.url)) continue;
      seenUrls.add(q.url);
      const qNum = parseInt(q.quality, 10) || 720;
      out.push({
        id: `${idPrefix}-${q.quality}`,
        kind: 'mp4',
        url: q.url,
        quality: q.quality,
        playerLabel: `${params.siteName} · ${playerTitle} (${q.quality})`,
        animeTitle: matchedNews!.title,
        tierRank: (qNum >= 1080 ? baseRank1080 : baseRank720) + rankOffset,
      });
    }
  };

  // 1) Direct 1080p/720p MP4s from "Наш плеер"
  for (const entry of epEntries) {
    if (!entry.file.includes('.mp4')) continue;
    pushQualityMp4s(
      parsePlayerJsQualityUrls(entry.file),
      `${params.siteName.toLowerCase()}-${matchedNews.newsId}-e${params.episode}`,
      entry.playerName,
      96,
      104
    );
  }

  // 2) Direct MP4s from AllVideo (fsst.online)
  if (out.length === 0) {
    const fsstEntry = epEntries.find((e) => e.file.includes('fsst.online/embed/'));
    if (fsstEntry) {
      const fullEmbed = fsstEntry.file.startsWith('//')
        ? `https:${fsstEntry.file}`
        : fsstEntry.file;
      const qualities = await resolveFsstDirectMp4s(fullEmbed, `${origin}/`);
      pushQualityMp4s(
        qualities,
        `${params.siteName.toLowerCase()}-allvideo-${matchedNews.newsId}-e${params.episode}`,
        'AllVideo',
        98,
        106
      );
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
