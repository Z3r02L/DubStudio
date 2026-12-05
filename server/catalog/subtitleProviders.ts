import {
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  getCached,
  setCached,
} from "./shared.ts";

// --- Subtitle Language Normalization & Provider Fetchers (Anime365, SubtitleCat) ---

export interface SubtitleProviderTrack {
  id: string;
  lang: 'ru' | 'en' | 'ja';
  langLabel: string;
  url: string;
  filename: string;
  source: string;
  format: string;
  priority: number;
  qualityScore: number;
}

export function normalizeSubtitleLang(raw: string): {
  code: string;
  label: string;
  priority: number;
} {
  const lower = (raw || '').toLowerCase();
  if (lower === 'ru' || lower === 'rus' || lower.startsWith('ru-') || lower.includes('russian')) {
    return { code: 'ru', label: 'Русский (RU)', priority: 0 };
  }
  if (lower === 'en' || lower === 'eng' || lower.startsWith('en-') || lower.includes('english')) {
    return { code: 'en', label: 'English (EN)', priority: 1 };
  }
  if (lower === 'uk' || lower === 'ukr') {
    return { code: 'uk', label: 'Українська (UK)', priority: 2 };
  }
  if (lower === 'ja' || lower === 'jpn') {
    return { code: 'ja', label: '日本語 (JA)', priority: 3 };
  }
  return { code: lower || 'other', label: (raw || 'Other').toUpperCase(), priority: 9 };
}

interface Anime365SeriesData {
  id: number;
  titles?: { ru?: string; romaji?: string; en?: string; ja?: string };
  episodes?: Array<{
    id: number;
    episodeInt?: number;
    episodeFull?: string;
    episodeType?: string;
    isActive?: number;
  }>;
}

interface Anime365Translation {
  id: number;
  type?: string;
  typeKind?: string;
  typeLang?: string;
  isActive?: number;
  qualityType?: string;
  height?: number;
  authorsSummary?: string;
}

export async function fetchAnime365Subtitles(
  malId: number,
  episode: number
): Promise<SubtitleProviderTrack[]> {
  const seriesCacheKey = `a365:series:${malId}`;
  let series = getCached<Anime365SeriesData | null>(seriesCacheKey);
  if (series === null) {
    const res = await fetchJsonWithTimeout<{ data?: Anime365SeriesData[] }>(
      `https://smotret-anime.com/api/series?myAnimeListId=${malId}`,
      { 'User-Agent': 'DubDeskStudio/1.0' },
      6000
    );
    series = res?.data?.[0] || null;
    setCached(seriesCacheKey, series, 20 * 60 * 1000);
  }
  if (!series?.episodes?.length) return [];

  const targetEp =
    series.episodes.find(
      (e) =>
        Number(e.episodeInt) === episode &&
        (e.episodeType === 'tv' || e.episodeType === 'ona' || e.episodeType === 'ova' || e.episodeType === 'movie')
    ) || series.episodes.find((e) => Number(e.episodeInt) === episode);

  if (!targetEp?.id) return [];

  const epCacheKey = `a365:ep:${targetEp.id}`;
  let translations = getCached<Anime365Translation[]>(epCacheKey);
  if (!translations) {
    const epRes = await fetchJsonWithTimeout<{ data?: { translations?: Anime365Translation[] } }>(
      `https://smotret-anime.com/api/episodes/${targetEp.id}`,
      { 'User-Agent': 'DubDeskStudio/1.0' },
      6000
    );
    translations = epRes?.data?.translations || [];
    setCached(epCacheKey, translations, 15 * 60 * 1000);
  }

  const out: SubtitleProviderTrack[] = [];
  const paddedEp = String(episode).padStart(2, '0');
  const baseName = series.titles?.en || series.titles?.romaji || `MAL${malId}`;

  for (const tr of translations) {
    if (tr.isActive === 0) continue;
    if (tr.typeKind !== 'sub' && tr.type !== 'subRu' && tr.type !== 'subEn' && tr.type !== 'subJa') {
      continue;
    }
    const lang: 'ru' | 'en' | 'ja' | null =
      tr.type === 'subRu' || tr.typeLang === 'ru'
        ? 'ru'
        : tr.type === 'subEn' || tr.typeLang === 'en'
          ? 'en'
          : tr.type === 'subJa' || tr.typeLang === 'ja'
            ? 'ja'
            : null;
    if (!lang) continue;

    const author = (tr.authorsSummary || 'Fansub').trim();
    const isOfficial = /crunchyroll|subsplease|erai|wakanim|netflix|hidive/i.test(author);
    const qualityScore = (isOfficial ? 90 : 72) + (tr.height && tr.height >= 1080 ? 8 : 0);
    const langInfo = normalizeSubtitleLang(lang);

    out.push({
      id: `a365-${tr.id}`,
      lang,
      langLabel: langInfo.label,
      url: `https://smotret-anime.co/episodeTranslations/${tr.id}.ass?willcache`,
      filename: `${baseName} - E${paddedEp} [${author}] (${lang.toUpperCase()}).ass`,
      source: `Anime365 · ASS · ${author}`,
      format: 'ASS',
      priority: langInfo.priority,
      qualityScore,
    });
  }

  return out;
}

export async function fetchSubtitleCatFallback(
  title: string,
  season: number,
  episode: number
): Promise<SubtitleProviderTrack[]> {
  const clean = title.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length < 3) return [];
  const sPad = String(season).padStart(2, '0');
  const ePad = String(episode).padStart(2, '0');
  const queries = Array.from(new Set([`${clean} S${sPad}E${ePad}`, `${clean} ${ePad}`]));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const htmlPages = await Promise.all(
      queries.map(async (query) => {
        try {
          const res = await fetch(
            `https://www.subtitlecat.com/index.php?search=${encodeURIComponent(query)}`,
            { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal }
          );
          return res.ok ? await res.text() : '';
        } catch {
          return '';
        }
      })
    );

    const seenHref = new Set<string>();
    const matches: Array<{ href: string; text: string }> = [];
    for (const html of htmlPages) {
      if (!html) continue;
      for (const m of html.matchAll(/href="(subs\/[^"]+\.html)"[^>]*>([^<]+)</g)) {
        const href = m[1];
        const text = m[2].trim();
        if (seenHref.has(href)) continue;
        const lower = text.toLowerCase();
        if (/\b(batch|complete|pack|trailer|pv|0?1\s*-\s*\d{2})\b/i.test(lower)) continue;
        const epMatch =
          lower.includes(`s${sPad}e${ePad}`) ||
          new RegExp(`\\bs0?${season}e0?${episode}(?!\\d)`, 'i').test(lower) ||
          new RegExp(`(?:^|[\\s._\\-\\[])(?:e|ep\\.?\\s*)?0?${episode}(?:[\\s._\\-\\]]|$)`, 'i').test(
            lower.replace(/\b(19\d{2}|20\d{2}|1080p|720p|480p|x264|x265|10bit)\b/g, ' ')
          );
        if (epMatch && computeTitleSimilarity(clean, text) >= 0.42) {
          seenHref.add(href);
          matches.push({ href, text });
          if (matches.length >= 2) break;
        }
      }
      if (matches.length >= 2) break;
    }

    const results: SubtitleProviderTrack[] = [];
    for (const match of matches) {
      const pageRes = await fetch(`https://www.subtitlecat.com/${match.href}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
      if (!pageRes.ok) continue;
      const pageHtml = await pageRes.text();
      const srtLinks = [...pageHtml.matchAll(/href="(\/subs\/[^"]+\.srt)"/g)].map((m) => m[1]);
      for (const rel of srtLinks) {
        const isRu = /[-_]ru\.srt$/i.test(rel);
        const isEn =
          /[-_]en\.srt$/i.test(rel) || (!isRu && !/[-_][a-z]{2}(?:-[a-z]{2})?\.srt$/i.test(rel));
        if (!isRu && !isEn) continue;
        const lang: 'ru' | 'en' = isRu ? 'ru' : 'en';
        const langInfo = normalizeSubtitleLang(lang);
        results.push({
          id: `subcat-${lang}-${results.length}`,
          lang,
          langLabel: langInfo.label,
          url: `https://www.subtitlecat.com${rel}`,
          filename: `${match.text} (${lang.toUpperCase()}).srt`,
          source: 'SubtitleCat · SRT',
          format: 'SRT',
          priority: langInfo.priority,
          qualityScore: isRu ? 34 : 28,
        });
      }
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
