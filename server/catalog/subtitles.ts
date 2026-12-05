import type { OnlineSubtitleTrack } from "./types.ts";
import {
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  getCached,
  setCached,
} from "./shared.ts";
import { searchAnisubTvEpisode } from "./videoProviders.ts";
import {
  fetchAnime365Subtitles,
  fetchSubtitleCatFallback,
  normalizeSubtitleLang,
} from "./subtitleProviders.ts";

// --- Multi-Source RU/EN Subtitles (Anime365 ASS + AniSub.tv VTT + OpenSubtitles REST/v3 + SubtitleCat) ---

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

  const pushRestRows = (
    rows: OpenSubtitlesRestRow[],
    expectedLang: 'ru' | 'en',
    strictTitleCheck = false
  ) => {
    for (const row of rows) {
      const dlUrl = (row.SubDownloadLink || '').replace(/^http:\/\//i, 'https://');
      if (!dlUrl.startsWith('https://') || seenUrls.has(dlUrl)) continue;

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
      if (/\b(batch|complete|pack|trailer|pv|promo|preview)\b/i.test(filename)) continue;
      seenFileKeys.add(fileKey);
      seenUrls.add(dlUrl);

      const downloads = Number(row.SubDownloadsCnt || 0) || 0;
      const langInfo = normalizeSubtitleLang(row.ISO639 || row.SubLanguageID || expectedLang);
      const isAss = fmt === 'ass' || fmt === 'ssa' || /\.(ass|ssa)$/i.test(filename);
      const isAnilibriaOrFansub =
        /anilibria|crunchyroll|subsplease|erai|horrible|animedia|studioband|wakanim|netflix|kazoku|anirise|medusa|sovetromantica/i.test(
          filename
        );
      const exactEpToken = new RegExp(
        `(?:s0?${season}[._\\-\\s]*e0?${episode}(?!\\d)|(?<![a-z0-9])e0?${episode}(?!\\d)|\\b0?${episode}\\b)`,
        'i'
      ).test(filename);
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

  const pushProviderTracks = (
    tracks: Array<{
      id: string;
      lang: string;
      langLabel: string;
      url: string;
      filename: string;
      source: string;
      format: string;
      priority: number;
      qualityScore: number;
    }>
  ) => {
    for (const t of tracks) {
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
  };

  const tasks: Promise<void>[] = [];

  if (malId && Number.isInteger(malId) && malId > 0) {
    tasks.push(fetchAnime365Subtitles(malId, episode).then(pushProviderTracks));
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
          const langInfo = normalizeSubtitleLang(sub.lang);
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
          if (typeof s.url !== 'string' || !s.url.startsWith('https://') || seenUrls.has(s.url)) {
            continue;
          }
          seenUrls.add(s.url);
          const langInfo = normalizeSubtitleLang(s.lang || '');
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
      fallbackTasks.push(fetchSubtitleCatFallback(shortTitle, season, episode).then(pushProviderTracks));
    }

    await Promise.all(fallbackTasks);
  }

  collected.sort((a, b) =>
    a._priority !== b._priority ? a._priority - b._priority : b._qualityScore - a._qualityScore
  );

  const ruTracks = collected.filter((m) => m.lang === 'ru').slice(0, 15);
  const enTracks = collected.filter((m) => m.lang === 'en').slice(0, 10);
  const otherTracks = collected.filter((m) => m.lang !== 'ru' && m.lang !== 'en').slice(0, 4);

  const result: OnlineSubtitleTrack[] = [...ruTracks, ...enTracks, ...otherTracks].map(
    ({ _priority: _p, _qualityScore: _q, ...rest }) => rest
  );
  setCached(cacheKey, result, 10 * 60 * 1000);
  return result;
}
