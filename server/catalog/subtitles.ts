import type { OnlineSubtitleTrack } from "./types.ts";
import {
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  getCached,
  setCached,
} from "./shared.ts";
import { searchAnisubTvEpisode } from "./videoProviders.ts";

// --- Multi-Source RU/EN Subtitles (Anime365 ASS + AniSub.tv VTT + OpenSubtitles REST/v3 + SubtitleCat) ---

function normalizeLang(raw: string): { code: string; label: string; priority: number } {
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

interface OpenSubtitlesRestRow {
  IDSubtitleFile?: string;
  SubFileName?: string;
  SubFormat?: string;
  SubDownloadsCnt?: string;
  SubDownloadLink?: string;
  ISO639?: string;
  SubLanguageID?: string;
  SeriesSeason?: string;
  SeriesEpisode?: string;
  MovieName?: string;
}

async function queryOpenSubtitlesRest(pathSuffix: string): Promise<OpenSubtitlesRestRow[]> {
  const url = `https://rest.opensubtitles.org/search/${pathSuffix}`;
  const data = await fetchJsonWithTimeout<OpenSubtitlesRestRow[]>(
    url,
    { 'User-Agent': 'TemporaryUserAgent' },
    7500
  );
  return Array.isArray(data) ? data : [];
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
  type?: string; // 'subRu' | 'subEn' | 'subJa' | 'raw' | 'voiceRu'
  typeKind?: string; // 'sub' | 'raw' | 'voice'
  typeLang?: string; // 'ru' | 'en' | 'ja'
  isActive?: number;
  qualityType?: string;
  height?: number;
  authorsSummary?: string;
}

async function fetchAnime365Subtitles(malId: number, episode: number): Promise<
  Array<{
    id: string;
    lang: 'ru' | 'en' | 'ja';
    langLabel: string;
    url: string;
    filename: string;
    source: string;
    format: string;
    priority: number;
    qualityScore: number;
  }>
> {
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

  const out: Array<{
    id: string;
    lang: 'ru' | 'en' | 'ja';
    langLabel: string;
    url: string;
    filename: string;
    source: string;
    format: string;
    priority: number;
    qualityScore: number;
  }> = [];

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
    const langInfo = normalizeLang(lang);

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

async function fetchSubtitleCatFallback(
  title: string,
  season: number,
  episode: number
): Promise<
  Array<{
    id: string;
    lang: 'ru' | 'en';
    langLabel: string;
    url: string;
    filename: string;
    source: string;
    format: string;
    priority: number;
    qualityScore: number;
  }>
> {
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

    const results: Array<{
      id: string;
      lang: 'ru' | 'en';
      langLabel: string;
      url: string;
      filename: string;
      source: string;
      format: string;
      priority: number;
      qualityScore: number;
    }> = [];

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
        const isEn = /[-_]en\.srt$/i.test(rel) || (!isRu && !/[-_][a-z]{2}(?:-[a-z]{2})?\.srt$/i.test(rel));
        if (!isRu && !isEn) continue;
        const lang: 'ru' | 'en' = isRu ? 'ru' : 'en';
        const langInfo = normalizeLang(lang);
        const fullUrl = `https://www.subtitlecat.com${rel}`;
        results.push({
          id: `subcat-${lang}-${results.length}`,
          lang,
          langLabel: langInfo.label,
          url: fullUrl,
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

function detectSeasonFromTitle(title: string, fallbackSeason: number): number {
  if (fallbackSeason > 1) return fallbackSeason;
  const m =
    title.match(/\bseason\s*(\d+)\b/i) ||
    title.match(/\b(\d+)(?:nd|rd|th)\s+season\b/i) ||
    title.match(/\b(\d+)\s*сезон\b/i);
  if (m) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 2 && n <= 20) return n;
  }
  return fallbackSeason;
}

export async function searchOnlineSubtitles(params: {
  imdbId?: string;
  malId?: number;
  season?: number;
  episode?: number;
  type?: 'series' | 'movie';
  title?: string;
  titleRomaji?: string;
  titleRu?: string;
  titleJa?: string;
}): Promise<OnlineSubtitleTrack[]> {
  const {
    imdbId = '',
    malId,
    season: rawSeason = 1,
    episode = 1,
    type = 'series',
    title = '',
    titleRomaji = '',
    titleRu = '',
    titleJa = '',
  } = params;
  const season = detectSeasonFromTitle(`${title} ${titleRu}`, rawSeason);
  const hasValidImdb = /^tt\d{5,12}$/.test(imdbId);
  const cleanTitle = title.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanRomaji = titleRomaji.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!hasValidImdb && !cleanTitle && !malId) return [];

  const targetId = type === 'movie' ? imdbId : `${imdbId}:${season}:${episode}`;
  const cacheKey = `subs:v4:${type}:${malId || ''}:${targetId}:${cleanTitle.toLowerCase()}:s${season}e${episode}`;
  const cached = getCached<OnlineSubtitleTrack[]>(cacheKey);
  if (cached) return cached;

  const imdbNum = imdbId.replace(/^tt/i, '').replace(/^0+/, '') || imdbId.replace(/^tt/i, '');

  type RankedSub = OnlineSubtitleTrack & { _priority: number; _qualityScore: number };
  const collected: RankedSub[] = [];
  const seenUrls = new Set<string>();
  const seenFileKeys = new Set<string>();

  const pushRestRows = (rows: OpenSubtitlesRestRow[], expectedLang: 'ru' | 'en', strictTitleCheck = false) => {
    for (const row of rows) {
      const dlUrl = (row.SubDownloadLink || '').replace(/^http:\/\//i, 'https://');
      if (!dlUrl.startsWith('https://')) continue;
      if (seenUrls.has(dlUrl)) continue;

      // Verify episode accuracy on series results so we never show wrong episode subtitles
      if (type !== 'movie') {
        const rowEp = Number(row.SeriesEpisode || 0);
        const rowSeason = Number(row.SeriesSeason || 0);
        if (rowEp > 0 && rowEp !== episode) continue;
        if (rowSeason > 0 && rowSeason !== season) continue;
      }

      if (strictTitleCheck && cleanTitle) {
        const refText = `${row.MovieName || ''} ${row.SubFileName || ''}`;
        const simEn = computeTitleSimilarity(cleanTitle, refText);
        const simRom = cleanRomaji ? computeTitleSimilarity(cleanRomaji, refText) : 0;
        if (Math.max(simEn, simRom) < 0.35) continue;
      }

      const fmt = (row.SubFormat || '').toLowerCase();
      if (fmt && !['srt', 'ass', 'ssa', 'vtt', 'sub'].includes(fmt)) continue;

      const filename =
        row.SubFileName?.trim() ||
        `${imdbId || 'sub'}_S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}_${expectedLang}.${fmt || 'srt'}`;

      const fileKey = `${expectedLang}:${filename.toLowerCase()}`;
      if (seenFileKeys.has(fileKey)) continue;
      seenFileKeys.add(fileKey);
      seenUrls.add(dlUrl);

      const downloads = Number(row.SubDownloadsCnt || 0) || 0;
      const langInfo = normalizeLang(row.ISO639 || row.SubLanguageID || expectedLang);
      const isAss = fmt === 'ass' || fmt === 'ssa' || /\.(ass|ssa)$/i.test(filename);
      const isAnilibriaOrFansub =
        /anilibria|crunchyroll|subsplease|erai|horrible|animedia|studioband|wakanim|netflix|kazoku|anirise|medusa|sovetromantica/i.test(
          filename
        );
      const exactEpToken = new RegExp(
        `(?:s0?${season}[._\\-\\s]*e0?${episode}(?!\\d)|(?<![a-z0-9])e0?${episode}(?!\\d)|\\b0?${episode}\\b)`,
        'i'
      ).test(filename);
      const isSuspiciousPack = /\b(batch|complete|pack|trailer|pv|promo|preview)\b/i.test(filename);
      if (isSuspiciousPack) continue;
      const qualityScore =
        (isAss ? 32 : 12) +
        (isAnilibriaOrFansub ? 24 : 0) +
        (exactEpToken ? 14 : 0) +
        Math.min(45, Math.round(Math.log10(downloads + 1) * 16));

      collected.push({
        id: `osrest-${row.IDSubtitleFile || collected.length}`,
        lang: langInfo.code,
        langLabel: langInfo.label,
        url: dlUrl,
        filename,
        source: `OpenSubtitles · ${(fmt || 'SRT').toUpperCase()}${downloads > 0 ? ` · ↓${downloads}` : ''}`,
        downloads,
        format: (fmt || 'srt').toUpperCase(),
        _priority: langInfo.priority,
        _qualityScore: qualityScore,
      });
    }
  };

  // Run Anime365 (.ass RU/EN), AniSub.tv (synced VTT for AniSub video!), OpenSubtitles REST & v3 in parallel
  const tasks: Promise<void>[] = [];

  if (malId && Number.isInteger(malId) && malId > 0) {
    tasks.push(
      fetchAnime365Subtitles(malId, episode).then((a365Tracks) => {
        for (const t of a365Tracks) {
          if (seenUrls.has(t.url)) continue;
          seenUrls.add(t.url);
          collected.push({
            id: t.id,
            lang: t.lang,
            langLabel: t.langLabel,
            url: t.url,
            filename: t.filename,
            source: t.source,
            format: t.format,
            _priority: t.priority,
            _qualityScore: t.qualityScore,
          });
        }
      })
    );
  }

  if (cleanTitle || titleRu) {
    tasks.push(
      searchAnisubTvEpisode({
        titleEn: cleanTitle || titleRu,
        titleRomaji: cleanRomaji || undefined,
        titleRu: titleRu || undefined,
        titleJa: titleJa || undefined,
        season,
        episode,
        isAnime: Boolean(malId) || type !== 'movie',
        isMovie: type === 'movie',
      }).then((anisub) => {
        if (!anisub || anisub.subtitles.length === 0) return;
        const epPad = String(episode).padStart(2, '0');
        for (const sub of anisub.subtitles) {
          if (seenUrls.has(sub.url)) continue;
          seenUrls.add(sub.url);
          const langInfo = normalizeLang(sub.lang);
          collected.push({
            id: `anisubtv-sub-${anisub.slug}-e${episode}-${sub.lang}`,
            lang: langInfo.code,
            langLabel: langInfo.label,
            url: sub.url,
            filename: `${anisub.title} - E${epPad} [AniSub.tv Sync] (${sub.lang.toUpperCase()}).vtt`,
            source: 'AniSub.tv · VTT (Синхронно с видео)',
            format: 'VTT',
            _priority: langInfo.priority,
            _qualityScore: sub.lang === 'ru' ? 96 : sub.lang === 'en' ? 86 : 40,
          });
        }
      })
    );
  }

  if (hasValidImdb) {
    // Path segments MUST stay strictly alphabetical for rest.opensubtitles.org
    const ruPath =
      type === 'movie'
        ? `imdbid-${imdbNum}/sublanguageid-rus`
        : `episode-${episode}/imdbid-${imdbNum}/season-${season}/sublanguageid-rus`;
    const enPath =
      type === 'movie'
        ? `imdbid-${imdbNum}/sublanguageid-eng`
        : `episode-${episode}/imdbid-${imdbNum}/season-${season}/sublanguageid-eng`;

    tasks.push(
      queryOpenSubtitlesRest(ruPath).then((rows) => pushRestRows(rows, 'ru', false)),
      queryOpenSubtitlesRest(enPath).then((rows) => pushRestRows(rows, 'en', false)),
      (async () => {
        const stremUrl = `https://opensubtitles-v3.strem.io/subtitles/${type}/${encodeURIComponent(targetId)}.json`;
        const data = await fetchJsonWithTimeout<{
          subtitles?: Array<{ id?: string; url?: string; lang?: string; SubFileName?: string; file_name?: string }>;
        }>(stremUrl, {}, 7000);

        for (const [idx, s] of (data?.subtitles || []).entries()) {
          if (typeof s.url !== 'string' || !s.url.startsWith('https://')) continue;
          if (seenUrls.has(s.url)) continue;
          seenUrls.add(s.url);
          const langInfo = normalizeLang(s.lang || '');
          const filename =
            s.SubFileName ||
            s.file_name ||
            `${imdbId}_S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}_${langInfo.code}_${idx + 1}.srt`;
          collected.push({
            id: s.id || `osv3-${idx}`,
            lang: langInfo.code,
            langLabel: langInfo.label,
            url: s.url,
            filename,
            source: 'OpenSubtitles v3',
            _priority: langInfo.priority,
            _qualityScore: 5,
          });
        }
      })()
    );
  }

  await Promise.all(tasks);

  // Fallback text-query searches on OpenSubtitles REST (BOTH RU & EN!) + SubtitleCat when RU or EN count is low
  const currentRuCount = collected.filter((c) => c.lang === 'ru').length;
  const currentEnCount = collected.filter((c) => c.lang === 'en').length;
  if ((currentRuCount < 2 || currentEnCount < 2) && cleanTitle) {
    const shortTitle = cleanTitle.includes(':') ? cleanTitle.split(':')[0].trim() : cleanTitle;
    const fallbackTasks: Promise<void>[] = [];

    if (currentRuCount < 2) {
      const queryRuPath =
        type === 'movie'
          ? `query-${encodeURIComponent(shortTitle.toLowerCase())}/sublanguageid-rus`
          : `episode-${episode}/query-${encodeURIComponent(shortTitle.toLowerCase())}/season-${season}/sublanguageid-rus`;
      fallbackTasks.push(queryOpenSubtitlesRest(queryRuPath).then((rows) => pushRestRows(rows, 'ru', true)));
    }
    if (currentEnCount < 2) {
      const queryEnPath =
        type === 'movie'
          ? `query-${encodeURIComponent(shortTitle.toLowerCase())}/sublanguageid-eng`
          : `episode-${episode}/query-${encodeURIComponent(shortTitle.toLowerCase())}/season-${season}/sublanguageid-eng`;
      fallbackTasks.push(queryOpenSubtitlesRest(queryEnPath).then((rows) => pushRestRows(rows, 'en', true)));
    }
    if (type !== 'movie') {
      fallbackTasks.push(
        fetchSubtitleCatFallback(shortTitle, season, episode).then((scTracks) => {
          for (const t of scTracks) {
            if (seenUrls.has(t.url)) continue;
            seenUrls.add(t.url);
            collected.push({
              id: t.id,
              lang: t.lang,
              langLabel: t.langLabel,
              url: t.url,
              filename: t.filename,
              source: t.source,
              format: t.format,
              _priority: t.priority,
              _qualityScore: t.qualityScore,
            });
          }
        })
      );
    }

    await Promise.all(fallbackTasks);
  }

  collected.sort((a, b) => {
    if (a._priority !== b._priority) return a._priority - b._priority;
    return b._qualityScore - a._qualityScore;
  });

  const ruTracks = collected.filter((m) => m.lang === 'ru').slice(0, 15);
  const enTracks = collected.filter((m) => m.lang === 'en').slice(0, 10);
  const otherTracks = collected.filter((m) => m.lang !== 'ru' && m.lang !== 'en').slice(0, 4);

  const result: OnlineSubtitleTrack[] = [...ruTracks, ...enTracks, ...otherTracks].map(
    ({ _priority: _p, _qualityScore: _q, ...rest }) => rest
  );
  setCached(cacheKey, result, 10 * 60 * 1000);
  return result;
}
