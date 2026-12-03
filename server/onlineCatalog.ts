/**
 * Online anime, series, movie catalog and RU/EN subtitle & video proxy helpers.
 * Integrates AniLibria API v1 (exact RU episodes & HLS streams), Shikimori, Jikan v4,
 * Cinemeta, OpenSubtitles REST API (direct RU/EN search), OpenSubtitles v3, and Internet Archive.
 */

import { spawn } from 'child_process';

export interface CatalogItem {
  id: string;
  malId?: number;
  anilibriaId?: number;
  imdbId?: string;
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  titleJa?: string;
  type: 'anime' | 'series' | 'movie';
  year?: number;
  episodesCount?: number;
  poster?: string;
  score?: string;
  synopsis?: string;
}

export interface CatalogCharacter {
  id: string;
  name: string;
  role: 'Main' | 'Supporting';
  avatar?: string;
}

export interface CatalogEpisode {
  number: number;
  title: string;
  aired?: string;
  durationSec?: number;
}

export interface OnlineSubtitleTrack {
  id: string;
  lang: 'ru' | 'en' | string;
  langLabel: string;
  url: string;
  filename: string;
  source: string;
  downloads?: number;
  format?: string;
}

export interface OnlineVideoSource {
  id: string;
  kind: 'hls' | 'mp4' | 'youtube';
  url: string;
  youtubeId?: string;
  label: string;
  source: string;
  durationSec?: number;
  exactMatch?: boolean;
  quality?: string;
  audioLang?: 'jp' | 'en' | 'dual' | 'original' | 'unknown';
  subtitleMode?: 'none' | 'ru' | 'en';
  codec?: string;
}

export interface OnlineAudioTrack {
  id: string;
  url: string;
  label: string;
  source: string;
  lang: 'ru' | 'en' | 'jp' | 'unknown';
  format: string;
  durationSec?: number;
  kind: 'audio' | 'video-audio';
}

const KNOWN_MAL_TO_IMDB: Record<number, { imdbId: string; titleRu: string; titleEn: string }> = {
  1: { imdbId: 'tt0213338', titleRu: 'Ковбой Бибоп', titleEn: 'Cowboy Bebop' },
  16498: { imdbId: 'tt2560140', titleRu: 'Атака титанов', titleEn: 'Attack on Titan' },
  1535: { imdbId: 'tt0877057', titleRu: 'Тетрадь смерти', titleEn: 'Death Note' },
  52991: { imdbId: 'tt22248376', titleRu: 'Провожающая в последний путь Фрирен', titleEn: "Frieren: Beyond Journey's End" },
  40748: { imdbId: 'tt12343534', titleRu: 'Магическая битва', titleEn: 'Jujutsu Kaisen' },
  38000: { imdbId: 'tt9335498', titleRu: 'Клинок, рассекающий демонов', titleEn: 'Demon Slayer: Kimetsu no Yaiba' },
  44511: { imdbId: 'tt13616990', titleRu: 'Человек-бензопила', titleEn: 'Chainsaw Man' },
  42310: { imdbId: 'tt12590266', titleRu: 'Киберпанк: Бегущие по краю', titleEn: 'Cyberpunk: Edgerunners' },
  5114: { imdbId: 'tt1355642', titleRu: 'Стальной алхимик: Братство', titleEn: 'Fullmetal Alchemist: Brotherhood' },
  9253: { imdbId: 'tt1910272', titleRu: 'Врата Штейна', titleEn: 'Steins;Gate' },
  30: { imdbId: 'tt0112159', titleRu: 'Евангелион', titleEn: 'Neon Genesis Evangelion' },
  199: { imdbId: 'tt0245429', titleRu: 'Унесённые призраками', titleEn: 'Spirited Away' },
  20: { imdbId: 'tt0409591', titleRu: 'Наруто', titleEn: 'Naruto' },
  21: { imdbId: 'tt0388629', titleRu: 'Ван-Пис', titleEn: 'One Piece' },
  30276: { imdbId: 'tt4508902', titleRu: 'Ванпанчмен', titleEn: 'One Punch Man' },
  51009: { imdbId: 'tt12343534', titleRu: 'Магическая битва 2', titleEn: 'Jujutsu Kaisen Season 2' },
  55701: { imdbId: 'tt9335498', titleRu: 'Клинок, рассекающий демонов: Тренировка столпов', titleEn: 'Demon Slayer: Hashira Training Arc' },
  52299: { imdbId: 'tt21209876', titleRu: 'Поднятие уровня в одиночку', titleEn: 'Solo Leveling' },
  57334: { imdbId: 'tt30217403', titleRu: 'Дандадан', titleEn: 'Dandadan' },
  54492: { imdbId: 'tt26743760', titleRu: 'Монолог фармацевта', titleEn: 'The Apothecary Diaries' },
};

// Simple in-memory TTL cache to respect upstream rate limits
const responseCache = new Map<string, { expires: number; data: unknown }>();

function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expires) {
    responseCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached(key: string, data: unknown, ttlMs = 5 * 60 * 1000) {
  if (responseCache.size > 400) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  responseCache.set(key, { expires: Date.now() + ttlMs, data });
}

async function fetchJsonWithTimeout<T>(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 7000
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DubDeskStudio/1.0 (https://dubdesk.local)',
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// --- Title normalization & matching helpers ---

const TITLE_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'in',
  'to',
  'no',
  'wa',
  'ga',
  'wo',
  'and',
  'season',
  'tv',
  'в',
  'и',
  'на',
  'по',
  'с',
  'к',
  'сезон',
]);

function normalizeTitle(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`’':;!?.,()[\]{}\/\\|—–\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeTitle(raw: string): string[] {
  return normalizeTitle(raw)
    .split(' ')
    .filter((w) => w.length >= 2 && !TITLE_STOPWORDS.has(w));
}

function computeTitleSimilarity(a: string, b: string): number {
  const normA = normalizeTitle(a);
  const normB = normalizeTitle(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const tokensA = tokenizeTitle(a);
  const tokensB = tokenizeTitle(b);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const setB = new Set(tokensB);
  let overlap = 0;
  for (const t of tokensA) {
    if (setB.has(t)) {
      overlap += 1;
    } else if (t.length >= 4 && tokensB.some((tb) => tb.startsWith(t) || t.startsWith(tb))) {
      overlap += 0.75;
    }
  }

  const containment = overlap / Math.min(tokensA.length, tokensB.length);
  const jaccard = overlap / (tokensA.length + tokensB.length - overlap);
  return Number((containment * 0.65 + jaccard * 0.35).toFixed(3));
}

// --- AniLibria API v1 Integration (Russian anime metadata, full episodes & exact HLS streams) ---

interface AnilibriaEpisodeRaw {
  id: string;
  name?: string | null;
  ordinal: number;
  duration?: number | null;
  hls_480?: string | null;
  hls_720?: string | null;
  hls_1080?: string | null;
}

interface AnilibriaReleaseRaw {
  id: number;
  type?: { value?: string; description?: string } | null;
  year?: number | null;
  name?: { main?: string | null; english?: string | null; alternative?: string | null } | null;
  alias?: string;
  episodes_total?: number | null;
  poster?: {
    src?: string | null;
    preview?: string | null;
    optimized?: { src?: string | null; preview?: string | null } | null;
  } | null;
  description?: string | null;
  episodes?: AnilibriaEpisodeRaw[];
}

function resolveAnilibriaPoster(poster?: AnilibriaReleaseRaw['poster']): string | undefined {
  const path = poster?.optimized?.src || poster?.src || poster?.preview;
  if (!path) return undefined;
  return path.startsWith('http') ? path : `https://anilibria.top${path}`;
}

async function searchAnilibriaReleases(query: string): Promise<AnilibriaReleaseRaw[]> {
  const clean = query.trim();
  const cacheKey = `anilibria-search:${clean.toLowerCase()}`;
  const cached = getCached<AnilibriaReleaseRaw[]>(cacheKey);
  if (cached) return cached;

  let releases: AnilibriaReleaseRaw[] = [];
  if (clean) {
    const data = await fetchJsonWithTimeout<AnilibriaReleaseRaw[]>(
      `https://anilibria.top/api/v1/app/search/releases?query=${encodeURIComponent(clean)}`,
      {},
      6500
    );
    if (Array.isArray(data)) releases = data;
  } else {
    const data = await fetchJsonWithTimeout<{ data?: AnilibriaReleaseRaw[] }>(
      `https://anilibria.top/api/v1/anime/catalog/releases?limit=15`,
      {},
      6500
    );
    if (Array.isArray(data?.data)) releases = data.data;
  }

  setCached(cacheKey, releases, 15 * 60 * 1000);
  return releases;
}

async function getAnilibriaReleaseById(id: number): Promise<AnilibriaReleaseRaw | null> {
  const cacheKey = `anilibria-release:${id}`;
  const cached = getCached<AnilibriaReleaseRaw>(cacheKey);
  if (cached) return cached;

  const data = await fetchJsonWithTimeout<AnilibriaReleaseRaw>(
    `https://anilibria.top/api/v1/anime/releases/${id}`,
    {},
    7000
  );
  if (!data || !data.id) return null;
  setCached(cacheKey, data, 15 * 60 * 1000);
  return data;
}

async function findMatchingAnilibriaRelease(params: {
  titleEn?: string;
  titleRu?: string;
  year?: number;
  season?: number;
  isMovie?: boolean;
}): Promise<AnilibriaReleaseRaw | null> {
  const titleEn = (params.titleEn || '').trim();
  const titleRu = (params.titleRu || '').trim();
  const season = params.season || 1;
  if (!titleEn && !titleRu) return null;

  const cacheKey = `anilibria-match:${titleEn.toLowerCase()}|${titleRu.toLowerCase()}|s${season}|m${params.isMovie ? 1 : 0}`;
  const cached = getCached<AnilibriaReleaseRaw | null>(cacheKey);
  if (cached !== null) return cached;

  // Prepare compact search queries (e.g., Russian title, English title, and short prefix before `:`)
  const querySet = new Set<string>();
  if (titleRu) querySet.add(titleRu);
  if (titleEn) querySet.add(titleEn);
  if (titleEn.includes(':')) {
    const shortEn = titleEn.split(':')[0].trim();
    if (shortEn.length >= 4) querySet.add(shortEn);
  }
  if (titleRu.includes(':')) {
    const shortRu = titleRu.split(':')[0].trim();
    if (shortRu.length >= 4) querySet.add(shortRu);
  }

  const searches = await Promise.all(
    Array.from(querySet)
      .slice(0, 3)
      .map((q) => searchAnilibriaReleases(q))
  );

  const byId = new Map<number, AnilibriaReleaseRaw>();
  for (const list of searches) {
    for (const rel of list) {
      if (rel?.id && !byId.has(rel.id)) byId.set(rel.id, rel);
    }
  }

  let bestRelease: AnilibriaReleaseRaw | null = null;
  let bestScore = 0;

  for (const rel of byId.values()) {
    const candidates = [rel.name?.main || '', rel.name?.english || '', rel.name?.alternative || ''].filter(Boolean);
    let sim = 0;
    for (const c of candidates) {
      if (titleRu) sim = Math.max(sim, computeTitleSimilarity(titleRu, c));
      if (titleEn) sim = Math.max(sim, computeTitleSimilarity(titleEn, c));
    }

    if (sim < 0.45) continue;

    let score = sim * 100;
    const relType = (rel.type?.value || '').toUpperCase();
    const combinedNames = normalizeTitle(candidates.join(' '));

    // Match TV vs Movie cleanly
    if (params.isMovie) {
      if (relType === 'MOVIE') score += 15;
    } else {
      if (relType === 'TV' || relType === 'ONA') score += 12;
      if (relType === 'MOVIE' || relType === 'OVA' || relType === 'SPECIAL') score -= 22;
    }

    // Match season cleanly so Season 1 doesn't grab Season 2/3 or vice versa
    const hasSeasonNum =
      combinedNames.includes(`${season} сезон`) ||
      combinedNames.includes(`season ${season}`) ||
      combinedNames.includes(`part ${season}`);
    const hasOtherSeason =
      season === 1 &&
      (/\b([2-9])\s*сезон\b/.test(combinedNames) ||
        /\bseason\s*([2-9])\b/.test(combinedNames) ||
        /\b(2nd|3rd|4th)\s*season\b/.test(combinedNames) ||
        /\s([2-5])$/.test(normalizeTitle(rel.name?.main || '')));

    if (season > 1 && hasSeasonNum) score += 25;
    if (hasOtherSeason) score -= 35;

    if (params.year && rel.year && Math.abs(params.year - rel.year) <= 1) {
      score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      bestRelease = rel;
    }
  }

  if (!bestRelease) {
    setCached(cacheKey, null, 5 * 60 * 1000);
    return null;
  }

  const fullRelease = await getAnilibriaReleaseById(bestRelease.id);
  setCached(cacheKey, fullRelease, 15 * 60 * 1000);
  return fullRelease;
}

// --- Catalog Search ---

export async function searchOnlineCatalog(
  query: string,
  category: 'all' | 'anime' | 'series' | 'movie' = 'all'
): Promise<CatalogItem[]> {
  const q = query.trim();
  const cacheKey = `search:${category}:${q.toLowerCase()}`;
  const cached = getCached<CatalogItem[]>(cacheKey);
  if (cached) return cached;

  const items: CatalogItem[] = [];
  const seenKeys = new Set<string>();
  const promises: Promise<void>[] = [];

  if (category === 'all' || category === 'anime') {
    // 1. Shikimori (great for Russian queries, Russian titles, MAL IDs & ratings)
    promises.push(
      (async () => {
        const url = q
          ? `https://shikimori.io/api/animes?search=${encodeURIComponent(q)}&limit=12&order=popularity`
          : `https://shikimori.io/api/animes?limit=12&order=ranked`;
        const data = await fetchJsonWithTimeout<
          Array<{
            id: number;
            name: string;
            russian?: string;
            kind?: string;
            score?: string;
            episodes?: number;
            aired_on?: string;
            image?: { original?: string; preview?: string };
          }>
        >(url, { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' });

        if (!Array.isArray(data)) return;
        for (const a of data) {
          const key = `mal:${a.id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          const known = KNOWN_MAL_TO_IMDB[a.id];
          items.push({
            id: key,
            malId: a.id,
            imdbId: known?.imdbId,
            titleEn: a.name,
            titleRu: a.russian || known?.titleRu,
            type: a.kind === 'movie' ? 'movie' : 'anime',
            year: a.aired_on ? Number(a.aired_on.slice(0, 4)) || undefined : undefined,
            episodesCount: a.episodes || undefined,
            poster: a.image?.original ? `https://shikimori.io${a.image.original}` : undefined,
            score: a.score,
          });
        }
      })()
    );

    // 2. AniLibria v1 (Russian anime catalog with direct full-episode HLS streams!)
    promises.push(
      (async () => {
        const releases = await searchAnilibriaReleases(q);
        for (const rel of releases.slice(0, 12)) {
          const titleRu = rel.name?.main || undefined;
          const titleEn = rel.name?.english || rel.name?.main || '';
          if (!titleEn) continue;

          // Merge with already discovered Shikimori/Jikan entry if same title
          const matchExisting = items.find(
            (ex) =>
              (titleRu && ex.titleRu && computeTitleSimilarity(ex.titleRu, titleRu) >= 0.8) ||
              computeTitleSimilarity(ex.titleEn, titleEn) >= 0.8
          );
          if (matchExisting) {
            matchExisting.anilibriaId = rel.id;
            if (!matchExisting.titleRu && titleRu) matchExisting.titleRu = titleRu;
            if (!matchExisting.episodesCount && rel.episodes_total) {
              matchExisting.episodesCount = rel.episodes_total;
            }
            if (!matchExisting.poster) matchExisting.poster = resolveAnilibriaPoster(rel.poster);
            continue;
          }

          const key = `anilibria:${rel.id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          items.push({
            id: key,
            anilibriaId: rel.id,
            titleEn,
            titleRu,
            type: rel.type?.value === 'MOVIE' ? 'movie' : 'anime',
            year: rel.year || undefined,
            episodesCount: rel.episodes_total || undefined,
            poster: resolveAnilibriaPoster(rel.poster),
            synopsis: rel.description || undefined,
          });
        }
      })()
    );

    // 3. Jikan v4 (rich English metadata & posters)
    promises.push(
      (async () => {
        const url = q
          ? `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(q)}&limit=10&sfw=true`
          : `https://api.jikan.moe/v4/top/anime?limit=10&filter=bypopularity`;
        const res = await fetchJsonWithTimeout<{
          data?: Array<{
            mal_id: number;
            title: string;
            title_english?: string;
            type?: string;
            episodes?: number;
            year?: number;
            score?: number;
            synopsis?: string;
            images?: { jpg?: { large_image_url?: string; image_url?: string } };
          }>;
        }>(url);

        if (!res?.data) return;
        for (const a of res.data) {
          const key = `mal:${a.mal_id}`;
          const existing = items.find((i) => i.id === key);
          const poster = a.images?.jpg?.large_image_url || a.images?.jpg?.image_url;
          if (existing) {
            if (!existing.poster && poster) existing.poster = poster;
            if (!existing.synopsis && a.synopsis) existing.synopsis = a.synopsis;
            if (a.title_english) existing.titleEn = a.title_english;
            if (!existing.episodesCount && a.episodes) existing.episodesCount = a.episodes;
            continue;
          }

          // Check if AniLibria entry with same English title already exists -> attach malId to it!
          const enTitle = a.title_english || a.title;
          const known = KNOWN_MAL_TO_IMDB[a.mal_id];
          const anilibriaMatch = items.find(
            (i) =>
              i.anilibriaId &&
              !i.malId &&
              (computeTitleSimilarity(i.titleEn, enTitle) >= 0.78 ||
                (known?.titleRu && i.titleRu && computeTitleSimilarity(i.titleRu, known.titleRu) >= 0.78))
          );
          if (anilibriaMatch) {
            anilibriaMatch.malId = a.mal_id;
            anilibriaMatch.imdbId = anilibriaMatch.imdbId || known?.imdbId;
            anilibriaMatch.score = a.score ? a.score.toFixed(1) : anilibriaMatch.score;
            continue;
          }

          seenKeys.add(key);
          items.push({
            id: key,
            malId: a.mal_id,
            imdbId: known?.imdbId,
            titleEn: enTitle,
            titleRu: known?.titleRu,
            type: a.type === 'Movie' ? 'movie' : 'anime',
            year: a.year || undefined,
            episodesCount: a.episodes || undefined,
            poster,
            score: a.score ? a.score.toFixed(1) : undefined,
            synopsis: a.synopsis,
          });
        }
      })()
    );
  }

  // 4. Cinemeta (IMDb series & movies)
  if (q && (category === 'all' || category === 'series' || category === 'movie')) {
    const typesToQuery: Array<'series' | 'movie'> =
      category === 'series' ? ['series'] : category === 'movie' ? ['movie'] : ['series', 'movie'];
    for (const cType of typesToQuery) {
      promises.push(
        (async () => {
          const url = `https://v3-cinemeta.strem.io/catalog/${cType}/top/search=${encodeURIComponent(q)}.json`;
          const res = await fetchJsonWithTimeout<{
            metas?: Array<{
              id: string;
              name: string;
              poster?: string;
              releaseInfo?: string;
              imdbRating?: string;
              description?: string;
            }>;
          }>(url);
          if (!res?.metas) return;
          for (const m of res.metas.slice(0, 8)) {
            if (!m.id?.startsWith('tt')) continue;
            const key = `imdb:${m.id}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            items.push({
              id: key,
              imdbId: m.id,
              titleEn: m.name,
              type: cType,
              year: m.releaseInfo ? Number(m.releaseInfo.slice(0, 4)) || undefined : undefined,
              poster: m.poster,
              score: m.imdbRating,
              synopsis: m.description,
            });
          }
        })()
      );
    }
  }

  await Promise.all(promises);

  // Deduplicate near-identical entries where AniLibria finished before Shikimori
  const deduped: CatalogItem[] = [];
  for (const item of items) {
    const dup = deduped.find(
      (ex) =>
        (item.malId && ex.malId === item.malId) ||
        (item.anilibriaId && ex.anilibriaId === item.anilibriaId) ||
        (item.titleRu &&
          ex.titleRu &&
          computeTitleSimilarity(item.titleRu, ex.titleRu) >= 0.88 &&
          item.type === ex.type)
    );
    if (dup) {
      dup.malId = dup.malId || item.malId;
      dup.anilibriaId = dup.anilibriaId || item.anilibriaId;
      dup.imdbId = dup.imdbId || item.imdbId;
      dup.titleRu = dup.titleRu || item.titleRu;
      dup.poster = dup.poster || item.poster;
      dup.score = dup.score || item.score;
      dup.episodesCount = Math.max(dup.episodesCount || 0, item.episodesCount || 0) || undefined;
    } else {
      deduped.push(item);
    }
  }

  // Sort: prioritize relevance to query + AniLibria/IMDb/RU availability
  deduped.sort((a, b) => {
    const relA = q
      ? Math.max(computeTitleSimilarity(q, a.titleRu || ''), computeTitleSimilarity(q, a.titleEn)) * 10
      : 0;
    const relB = q
      ? Math.max(computeTitleSimilarity(q, b.titleRu || ''), computeTitleSimilarity(q, b.titleEn)) * 10
      : 0;
    const scoreA = relA + (a.anilibriaId ? 3 : 0) + (a.imdbId ? 2 : 0) + (a.titleRu ? 1.5 : 0);
    const scoreB = relB + (b.anilibriaId ? 3 : 0) + (b.imdbId ? 2 : 0) + (b.titleRu ? 1.5 : 0);
    return scoreB - scoreA;
  });

  setCached(cacheKey, deduped, 5 * 60 * 1000);
  return deduped;
}

export async function resolveImdbIdByTitle(
  title: string,
  preferredType: 'series' | 'movie' = 'series'
): Promise<string | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return null;
  const cacheKey = `imdb-resolve:${preferredType}:${cleanTitle.toLowerCase()}`;
  const cached = getCached<string>(cacheKey);
  if (cached) return cached;

  const order: Array<'series' | 'movie'> = preferredType === 'movie' ? ['movie', 'series'] : ['series', 'movie'];
  for (const t of order) {
    const url = `https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(cleanTitle)}.json`;
    const res = await fetchJsonWithTimeout<{ metas?: Array<{ id: string; name: string }> }>(url, {}, 5000);
    const hit = res?.metas?.find(
      (m) => m.id?.startsWith('tt') && computeTitleSimilarity(cleanTitle, m.name || '') >= 0.45
    );
    if (hit) {
      setCached(cacheKey, hit.id, 30 * 60 * 1000);
      return hit.id;
    }
  }
  return null;
}

// --- Full Details Endpoints (Anime MAL, AniLibria direct, IMDb) ---

function mergeEpisodes(params: {
  anilibriaEps?: AnilibriaEpisodeRaw[];
  jikanEps?: Array<{ mal_id: number; title?: string; aired?: string }>;
  expectedCount?: number;
}): CatalogEpisode[] {
  const byNum = new Map<number, CatalogEpisode>();

  // 1. Seed with Jikan episodes (English titles + air dates)
  for (const ep of params.jikanEps || []) {
    if (!Number.isInteger(ep.mal_id) || ep.mal_id <= 0) continue;
    byNum.set(ep.mal_id, {
      number: ep.mal_id,
      title: ep.title?.trim() || `Эпизод ${ep.mal_id}`,
      aired: ep.aired ? ep.aired.slice(0, 10) : undefined,
    });
  }

  // 2. Overlay AniLibria episodes (Russian episode titles + exact durations!)
  for (const ep of params.anilibriaEps || []) {
    const num = Math.round(ep.ordinal);
    if (!Number.isFinite(num) || num <= 0 || Math.abs(ep.ordinal - num) > 0.01) continue;
    const existing = byNum.get(num);
    const ruName = (ep.name || '').trim();
    const isMeaningfulName = Boolean(ruName && !/^\d+$/.test(ruName));
    byNum.set(num, {
      number: num,
      title: isMeaningfulName ? ruName : existing?.title || `Серия ${num}`,
      aired: existing?.aired,
      durationSec: ep.duration && ep.duration > 0 ? Math.round(ep.duration) : existing?.durationSec,
    });
  }

  // 3. Ensure full contiguous range up to expectedCount (capped cleanly at 200)
  const maxEp = Math.min(
    200,
    Math.max(
      params.expectedCount || 0,
      ...Array.from(byNum.keys()),
      byNum.size > 0 ? 0 : 12
    )
  );
  for (let i = 1; i <= maxEp; i++) {
    if (!byNum.has(i)) {
      byNum.set(i, { number: i, title: `Серия ${i}` });
    }
  }

  return Array.from(byNum.values()).sort((a, b) => a.number - b.number);
}

export async function getAnimeDetails(malId: number): Promise<{
  item: CatalogItem;
  episodes: CatalogEpisode[];
  characters: CatalogCharacter[];
} | null> {
  const cacheKey = `anime-details:${malId}`;
  const cached = getCached<{ item: CatalogItem; episodes: CatalogEpisode[]; characters: CatalogCharacter[] }>(cacheKey);
  if (cached) return cached;

  const [jikanInfo, jikanChars, jikanEps1, shikiInfo, shikiRoles, anizipInfo] = await Promise.all([
    fetchJsonWithTimeout<{
      data?: {
        mal_id: number;
        title: string;
        title_english?: string;
        title_japanese?: string;
        type?: string;
        episodes?: number;
        year?: number;
        score?: number;
        synopsis?: string;
        images?: { jpg?: { large_image_url?: string } };
      };
    }>(`https://api.jikan.moe/v4/anime/${malId}`),
    fetchJsonWithTimeout<{
      data?: Array<{
        role: string;
        character: { mal_id: number; name: string; images?: { jpg?: { image_url?: string } } };
      }>;
    }>(`https://api.jikan.moe/v4/anime/${malId}/characters`),
    fetchJsonWithTimeout<{
      data?: Array<{ mal_id: number; title: string; aired?: string }>;
      pagination?: { has_next_page?: boolean };
    }>(`https://api.jikan.moe/v4/anime/${malId}/episodes?page=1`),
    fetchJsonWithTimeout<{
      id: number;
      name: string;
      russian?: string;
      japanese?: string[];
      episodes?: number;
      episodes_aired?: number;
      score?: string;
      description?: string;
      aired_on?: string;
      image?: { original?: string };
    }>(`https://shikimori.io/api/animes/${malId}`, { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' }),
    fetchJsonWithTimeout<
      Array<{
        roles?: string[];
        character?: {
          id: number;
          name: string;
          russian?: string;
          image?: { preview?: string; original?: string };
        } | null;
      }>
    >(`https://shikimori.io/api/animes/${malId}/roles`, { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' }),
    fetchJsonWithTimeout<{
      titles?: Record<string, string>;
      mappings?: { imdb_id?: string | null; anidb_id?: number | null; themoviedb_id?: string | number | null };
      images?: Array<{ coverType?: string; url?: string }>;
      episodes?: Record<
        string,
        { episodeNumber?: number; airdate?: string; title?: Record<string, string> }
      >;
    }>(`https://api.ani.zip/mappings?mal_id=${malId}`, {}, 6000),
  ]);

  const known = KNOWN_MAL_TO_IMDB[malId];
  const titleRomaji =
    jikanInfo?.data?.title || shikiInfo?.name || anizipInfo?.titles?.['x-jat'] || undefined;
  const titleEn =
    jikanInfo?.data?.title_english ||
    anizipInfo?.titles?.en ||
    known?.titleEn ||
    jikanInfo?.data?.title ||
    shikiInfo?.name;
  if (!titleEn) return null;

  const titleRu = shikiInfo?.russian || anizipInfo?.titles?.ru || known?.titleRu;
  const isMovie = jikanInfo?.data?.type === 'Movie';
  const year =
    jikanInfo?.data?.year ||
    (shikiInfo?.aired_on ? Number(shikiInfo.aired_on.slice(0, 4)) || undefined : undefined);

  const directImdb =
    known?.imdbId ||
    (anizipInfo?.mappings?.imdb_id && /^tt\d{5,12}$/.test(anizipInfo.mappings.imdb_id)
      ? anizipInfo.mappings.imdb_id
      : undefined);

  // Fetch IMDb ID (using official English title!), matching AniLibria release, and optional Jikan page 2 in parallel
  const [resolvedImdb, anilibriaRel, jikanEps2] = await Promise.all([
    directImdb
      ? Promise.resolve(directImdb)
      : resolveImdbIdByTitle(titleEn, isMovie ? 'movie' : 'series'),
    findMatchingAnilibriaRelease({ titleEn, titleRu, year, season: 1, isMovie }),
    jikanEps1?.pagination?.has_next_page
      ? fetchJsonWithTimeout<{ data?: Array<{ mal_id: number; title: string; aired?: string }> }>(
          `https://api.jikan.moe/v4/anime/${malId}/episodes?page=2`
        )
      : Promise.resolve(null),
  ]);

  // Extract AniZip episode titles as fallback when Jikan has none
  const anizipEps: Array<{ mal_id: number; title?: string; aired?: string }> = [];
  if (anizipInfo?.episodes) {
    for (const [key, epObj] of Object.entries(anizipInfo.episodes)) {
      const epNum = epObj.episodeNumber || Number(key);
      if (!Number.isInteger(epNum) || epNum <= 0) continue;
      anizipEps.push({
        mal_id: epNum,
        title: epObj.title?.ru || epObj.title?.en || epObj.title?.ja || undefined,
        aired: epObj.airdate,
      });
    }
  }

  const allJikanEps =
    (jikanEps1?.data?.length || 0) > 0
      ? [...(jikanEps1?.data || []), ...(jikanEps2?.data || [])]
      : anizipEps;

  const episodesCount =
    Math.max(
      anilibriaRel?.episodes?.length || 0,
      anilibriaRel?.episodes_total || 0,
      jikanInfo?.data?.episodes || 0,
      shikiInfo?.episodes || 0,
      shikiInfo?.episodes_aired || 0,
      allJikanEps.length,
      anizipEps.length
    ) || 12;

  const shikiPoster =
    shikiInfo?.image?.original && !shikiInfo.image.original.includes('missing_')
      ? `https://shikimori.io${shikiInfo.image.original}`
      : undefined;
  const anizipPoster = anizipInfo?.images?.find((img) => img.coverType === 'Poster')?.url;

  const titleJa =
    jikanInfo?.data?.title_japanese ||
    shikiInfo?.japanese?.[0] ||
    anizipInfo?.titles?.ja ||
    undefined;

  const item: CatalogItem = {
    id: `mal:${malId}`,
    malId,
    anilibriaId: anilibriaRel?.id,
    imdbId: resolvedImdb || undefined,
    titleEn,
    titleRomaji: titleRomaji && titleRomaji !== titleEn ? titleRomaji : undefined,
    titleRu: titleRu || anilibriaRel?.name?.main || undefined,
    titleJa: titleJa || undefined,
    type: isMovie ? 'movie' : 'anime',
    year,
    episodesCount,
    poster:
      jikanInfo?.data?.images?.jpg?.large_image_url ||
      shikiPoster ||
      anizipPoster ||
      resolveAnilibriaPoster(anilibriaRel?.poster),
    score: jikanInfo?.data?.score ? jikanInfo.data.score.toFixed(1) : shikiInfo?.score,
    synopsis: anilibriaRel?.description || jikanInfo?.data?.synopsis,
  };

  // Prefer Shikimori characters (Russian names + reliable rate limit), fallback to Jikan
  let characters: CatalogCharacter[] = [];
  if (Array.isArray(shikiRoles)) {
    const charRoles = shikiRoles.filter((r) => r.character && r.character.id);
    charRoles.sort((a, b) => {
      const aMain = a.roles?.includes('Main') ? 0 : 1;
      const bMain = b.roles?.includes('Main') ? 0 : 1;
      return aMain - bMain;
    });
    const seenCharIds = new Set<number>();
    for (const r of charRoles) {
      if (!r.character || seenCharIds.has(r.character.id)) continue;
      seenCharIds.add(r.character.id);
      const imgPath = r.character.image?.preview || r.character.image?.original;
      characters.push({
        id: `char-mal-${r.character.id}`,
        name: r.character.russian || r.character.name,
        role: r.roles?.includes('Main') ? 'Main' : 'Supporting',
        avatar: imgPath ? `https://shikimori.io${imgPath}` : undefined,
      });
      if (characters.length >= 16) break;
    }
  }

  if (characters.length === 0 && jikanChars?.data) {
    const sortedChars = [...jikanChars.data].sort(
      (a, b) => (a.role === 'Main' ? -1 : 1) - (b.role === 'Main' ? -1 : 1)
    );
    characters = sortedChars.slice(0, 16).map((entry) => {
      const parts = entry.character.name.split(',').map((s) => s.trim());
      const cleanName = parts.length === 2 ? `${parts[1]} ${parts[0]}` : entry.character.name;
      return {
        id: `char-mal-${entry.character.mal_id}`,
        name: cleanName,
        role: entry.role === 'Main' ? 'Main' : 'Supporting',
        avatar: entry.character.images?.jpg?.image_url,
      };
    });
  }

  const episodes = mergeEpisodes({
    anilibriaEps: anilibriaRel?.episodes,
    jikanEps: allJikanEps,
    expectedCount: episodesCount,
  });

  const result = { item, episodes, characters };
  setCached(cacheKey, result, 15 * 60 * 1000);
  return result;
}

export async function getAnilibriaDetails(anilibriaId: number): Promise<{
  item: CatalogItem;
  episodes: CatalogEpisode[];
  characters: CatalogCharacter[];
} | null> {
  const cacheKey = `anilibria-details:${anilibriaId}`;
  const cached = getCached<{ item: CatalogItem; episodes: CatalogEpisode[]; characters: CatalogCharacter[] }>(cacheKey);
  if (cached) return cached;

  const rel = await getAnilibriaReleaseById(anilibriaId);
  if (!rel) return null;

  const titleRu = rel.name?.main || '';
  const titleEn = rel.name?.english || titleRu;
  const isMovie = rel.type?.value === 'MOVIE';

  // Try resolving Shikimori MAL ID & IMDb ID in parallel for characters + OpenSubtitles
  const [shikiMatches, resolvedImdb] = await Promise.all([
    fetchJsonWithTimeout<Array<{ id: number; name: string; russian?: string }>>(
      `https://shikimori.io/api/animes?search=${encodeURIComponent(titleEn || titleRu)}&limit=5`,
      { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' }
    ),
    resolveImdbIdByTitle(titleEn, isMovie ? 'movie' : 'series'),
  ]);

  const shikiHit = Array.isArray(shikiMatches)
    ? shikiMatches.find(
        (m) =>
          computeTitleSimilarity(titleEn, m.name) >= 0.6 ||
          (titleRu && m.russian && computeTitleSimilarity(titleRu, m.russian) >= 0.6)
      )
    : undefined;

  let characters: CatalogCharacter[] = [];
  if (shikiHit) {
    const roles = await fetchJsonWithTimeout<
      Array<{
        roles?: string[];
        character?: {
          id: number;
          name: string;
          russian?: string;
          image?: { preview?: string; original?: string };
        } | null;
      }>
    >(`https://shikimori.io/api/animes/${shikiHit.id}/roles`, {
      'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)',
    });
    if (Array.isArray(roles)) {
      const charRoles = roles.filter((r) => r.character && r.character.id);
      charRoles.sort((a, b) => (a.roles?.includes('Main') ? 0 : 1) - (b.roles?.includes('Main') ? 0 : 1));
      const seen = new Set<number>();
      for (const r of charRoles) {
        if (!r.character || seen.has(r.character.id)) continue;
        seen.add(r.character.id);
        const imgPath = r.character.image?.preview || r.character.image?.original;
        characters.push({
          id: `char-mal-${r.character.id}`,
          name: r.character.russian || r.character.name,
          role: r.roles?.includes('Main') ? 'Main' : 'Supporting',
          avatar: imgPath ? `https://shikimori.io${imgPath}` : undefined,
        });
        if (characters.length >= 16) break;
      }
    }
  }

  const known = shikiHit ? KNOWN_MAL_TO_IMDB[shikiHit.id] : undefined;
  const episodes = mergeEpisodes({
    anilibriaEps: rel.episodes,
    expectedCount: rel.episodes?.length || rel.episodes_total || 12,
  });

  const item: CatalogItem = {
    id: `anilibria:${rel.id}`,
    malId: shikiHit?.id,
    anilibriaId: rel.id,
    imdbId: known?.imdbId || resolvedImdb || undefined,
    titleEn,
    titleRu: titleRu || undefined,
    type: isMovie ? 'movie' : 'anime',
    year: rel.year || undefined,
    episodesCount: episodes.length,
    poster: resolveAnilibriaPoster(rel.poster),
    synopsis: rel.description || undefined,
  };

  const result = { item, episodes, characters };
  setCached(cacheKey, result, 15 * 60 * 1000);
  return result;
}

export async function getImdbDetails(
  imdbId: string,
  type: 'series' | 'movie' = 'series'
): Promise<{
  item: CatalogItem;
  episodes: CatalogEpisode[];
  characters: CatalogCharacter[];
} | null> {
  const cacheKey = `imdb-details:${type}:${imdbId}`;
  const cached = getCached<{ item: CatalogItem; episodes: CatalogEpisode[]; characters: CatalogCharacter[] }>(cacheKey);
  if (cached) return cached;

  const res = await fetchJsonWithTimeout<{
    meta?: {
      id: string;
      name: string;
      poster?: string;
      releaseInfo?: string;
      imdbRating?: string;
      description?: string;
      cast?: string[];
      videos?: Array<{ season: number; episode: number; title?: string; name?: string; released?: string }>;
    };
  }>(`https://v3-cinemeta.strem.io/meta/${type}/${encodeURIComponent(imdbId)}.json`);

  if (!res?.meta) return null;
  const meta = res.meta;

  const item: CatalogItem = {
    id: `imdb:${meta.id}`,
    imdbId: meta.id,
    titleEn: meta.name,
    type,
    year: meta.releaseInfo ? Number(meta.releaseInfo.slice(0, 4)) || undefined : undefined,
    poster: meta.poster,
    score: meta.imdbRating,
    synopsis: meta.description,
    episodesCount: meta.videos?.length || 1,
  };

  const season1Videos = (meta.videos || []).filter((v) => v.season === 1 || v.season === undefined);
  const episodes: CatalogEpisode[] =
    season1Videos.length > 0
      ? season1Videos.slice(0, 120).map((v, idx) => ({
          number: v.episode || idx + 1,
          title: v.title || v.name || `Episode ${v.episode || idx + 1}`,
          aired: v.released ? v.released.slice(0, 10) : undefined,
        }))
      : [{ number: 1, title: meta.name }];

  const characters: CatalogCharacter[] = (meta.cast || []).slice(0, 12).map((name, idx) => ({
    id: `char-cast-${idx}`,
    name,
    role: idx < 4 ? 'Main' : 'Supporting',
  }));

  const result = { item, episodes, characters };
  setCached(cacheKey, result, 15 * 60 * 1000);
  return result;
}

// --- Multi-Source RU/EN Subtitles (OpenSubtitles REST + OpenSubtitles v3) ---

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
  const query = `${clean} S${sPad}E${ePad}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(
      `https://www.subtitlecat.com/index.php?search=${encodeURIComponent(query)}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal }
    );
    if (!res.ok) return [];
    const html = await res.text();
    const matches = [...html.matchAll(/href="(subs\/[^"]+\.html)"[^>]*>([^<]+)</g)]
      .map((m) => ({ href: m[1], text: m[2].trim() }))
      .filter((m) => {
        const lower = m.text.toLowerCase();
        const epMatch =
          lower.includes(`s${sPad}e${ePad}`) ||
          new RegExp(`\\bs0?${season}e0?${episode}(?!\\d)`, 'i').test(lower);
        return epMatch && computeTitleSimilarity(clean, m.text) >= 0.4;
      })
      .slice(0, 2);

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
          qualityScore: isRu ? 30 : 25,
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

export async function searchOnlineSubtitles(params: {
  imdbId?: string;
  malId?: number;
  season?: number;
  episode?: number;
  type?: 'series' | 'movie';
  title?: string;
  titleRomaji?: string;
}): Promise<OnlineSubtitleTrack[]> {
  const { imdbId = '', malId, season = 1, episode = 1, type = 'series', title = '', titleRomaji = '' } = params;
  const hasValidImdb = /^tt\d{5,12}$/.test(imdbId);
  const cleanTitle = title.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanRomaji = titleRomaji.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!hasValidImdb && !cleanTitle && !malId) return [];

  const targetId = type === 'movie' ? imdbId : `${imdbId}:${season}:${episode}`;
  const cacheKey = `subs:v3:${type}:${malId || ''}:${targetId}:${cleanTitle.toLowerCase()}:s${season}e${episode}`;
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
      const isAnilibriaOrFansub = /anilibria|crunchyroll|subsplease|erai|horrible|animedia|studioband/i.test(filename);
      const qualityScore =
        (isAss ? 28 : 10) +
        (isAnilibriaOrFansub ? 22 : 0) +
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

  // Run Anime365 (.ass RU/EN for anime!), OpenSubtitles REST (direct RU + EN), and OpenSubtitles v3 in parallel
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

const ALLOWED_SUBTITLE_HOSTS = [
  'opensubtitles-v3.strem.io',
  'subs5.strem.io',
  'dl.opensubtitles.org',
  'dl.opensubtitles.com',
  'api.opensubtitles.com',
  'smotret-anime.co',
  'smotret-anime.com',
  'www.subtitlecat.com',
  'subtitlecat.com',
  'raw.githubusercontent.com',
  'archive.org',
];

function isAllowedSubtitleUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_SUBTITLE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

export function looksLikeValidSubtitleText(text: string): boolean {
  if (!text || text.length < 20) return false;
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes('<!doctype html') || head.includes('<html') || head.includes('<head>')) {
    return false;
  }
  const hasArrowTiming = /\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*/.test(text);
  const hasAssDialogue = /dialogue\s*:/i.test(text);
  const hasMicroDvd = /\{\d+\}\{\d+\}/.test(text);
  return hasArrowTiming || hasAssDialogue || hasMicroDvd;
}

export async function downloadOnlineSubtitle(url: string): Promise<string | null> {
  if (!isAllowedSubtitleUrl(url)) {
    throw new Error('URL субтитров не входит в разрешённый список источников.');
  }

  const parsedHost = new URL(url).hostname.toLowerCase();
  const ua = parsedHost.includes('opensubtitles.org') ? 'TemporaryUserAgent' : 'DubDeskStudio/1.0';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9500);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': ua,
        Accept: 'text/plain, application/x-subrip, text/vtt, application/gzip, */*',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > 5 * 1024 * 1024 || buffer.byteLength < 10) {
      return null;
    }

    let bytes = new Uint8Array(buffer);

    // Handle raw gzip payloads (magic header 1F 8B) returned by dl.opensubtitles.org & mirrors
    if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
      try {
        const { gunzipSync } = await import('zlib');
        const unzipped = gunzipSync(Buffer.from(bytes));
        bytes = new Uint8Array(unzipped);
      } catch {
        return null;
      }
    }

    let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);

    // Detect replacement characters common in legacy Cyrillic Windows-1251 SRT files
    const replacementCount = (text.match(/\uFFFD/g) || []).length;
    if (replacementCount > 4) {
      try {
        text = new TextDecoder('windows-1251').decode(bytes);
      } catch {
        // Fallback to UTF-8
      }
    }

    if (!looksLikeValidSubtitleText(text)) {
      return null;
    }

    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBestOnlineSubtitles(tracks: OnlineSubtitleTrack[]): Promise<{
  primaryText: string;
  primaryLang: 'ru' | 'en';
  primaryFilename: string;
  secondaryText?: string;
  secondaryLang?: 'ru' | 'en';
  secondaryFilename?: string;
} | null> {
  const ruCandidates = tracks.filter((t) => t.lang === 'ru').slice(0, 6);
  const enCandidates = tracks.filter((t) => t.lang === 'en').slice(0, 6);
  const otherCandidates = tracks.filter((t) => t.lang !== 'ru' && t.lang !== 'en').slice(0, 3);

  const tryList = async (list: OnlineSubtitleTrack[]) => {
    for (const track of list) {
      try {
        const text = await downloadOnlineSubtitle(track.url);
        if (text) return { track, text };
      } catch {
        // try next candidate
      }
    }
    return null;
  };

  const [ruHit, enHit] = await Promise.all([tryList(ruCandidates), tryList(enCandidates)]);

  if (ruHit) {
    return {
      primaryText: ruHit.text,
      primaryLang: 'ru',
      primaryFilename: ruHit.track.filename,
      secondaryText: enHit?.text,
      secondaryLang: enHit ? 'en' : undefined,
      secondaryFilename: enHit?.track.filename,
    };
  }

  if (enHit) {
    return {
      primaryText: enHit.text,
      primaryLang: 'en',
      primaryFilename: enHit.track.filename,
    };
  }

  const otherHit = await tryList(otherCandidates);
  if (otherHit) {
    return {
      primaryText: otherHit.text,
      primaryLang: 'en',
      primaryFilename: otherHit.track.filename,
    };
  }

  return null;
}

// --- Strict Original-Audio Online Video Discovery (No YouTube; Tier 1 Clean RAW/Softsub-MKV -> Tier 2 RU Sub -> Tier 3 EN Sub) ---

const NSFW_BLOCK_RE =
  /\b(hentai|porn|nsfw|xxx|futa|sweetie\s*fox|jav|ecchi|uncensored|18\+|nude|sex|rule34|boobs)\b/i;

const NON_EPISODE_CLIP_RE =
  /\b(trailer|pv|amv|ost|soundtrack|opening|ending|op\s*\d*|ed\s*\d*|review|reaction|teaser|shorts|tiktok|edit|podcast|music\s*video|cover|parody|abridged|recap|explained|mad|gameplay|game\s*play|video\s*game|playthrough|walkthrough|let'?s\s*play|compilation|colossal\s*cut|pre-?release|bgm|yay[ıi]n\s*tekrar[ıi]|tv\s*drama|j-?drama|dorama|live\s*action|the\s*stage|stage\s*play|musical|watch\s*party|youtube)\b/i;

// Subtitle language & RAW/clean classifiers (strict 3-tier priority: 1=none, 2=ru, 3=en; other hardsubs rejected)
const RAW_NO_SUB_RE =
  /(?<!erai[-\s])\b(raw|raws)\b|\b(ohys[-\s]?raws|leopard[-\s]?raws|nc[-\s]?raws|varyg|no\s*subs?|without\s*subs?|clean\s*video|bdrip|blu-?ray)\b|без\s*субтитр/i;

const SOFTSUB_GROUP_RE =
  /\b(subsplease|erai[-\s]?raws|toonshub|judas|asw|ember|horriblesubs|varyg|msubs|multi[-\s]?sub|dual[-\s]?audio|web-?dl|bdrip|cr\b)\b/i;

const RUS_SUB_RE =
  /\b(rus\s*sub|ru\s*sub|sub\s*rus?|russian\s*sub)\b|rus\s*суб|рус\.?\s*суб|русские\s*субтитр|субтитры\s*рус|с\s*русскими\s*субтитр|суб\s*рус/i;

const ENG_SUB_RE =
  /\b(eng\s*sub|en\s*sub|english\s*sub|sub\s*eng|subbed|subsplease|erai[-\s]?raws|horriblesubs|crunchyroll|fansub|subtitles?)\b|(?:[\[(_\-\s]sub[\])_\-\s.]|\bsub$)/i;

const OTHER_LANG_HARDSUB_RE =
  /\b(viet\s*sub|vietsub|sub\s*indo|subindo|legendado|sub\s*esp|sub\s*español|sub\s*espanol|sub\s*fr|vostfr|ger\s*sub|sub\s*ita|arab\s*sub|türkçe|turkish|bölüm|tập|tap\s*\d+)\b/i;

// Non-original dub markers (excluded when searching for original Japanese audio anime)
const FOREIGN_DUB_RE =
  /(?:[.\-_ \[(](?:cast|lat|latino|castellano|spa|esp|por|ptbr|pt-br|dublado|dubbed|dub|vf|vff|fr|ger|deu|ita|hin|hindi|tamil|telugu|bengali|rus|ru|anilibria|anidub|shiza|studioband|eng\s*dub|english\s*dub|español|espanol|portugues|português)[.\-_ \])]|(?:^|\b)(?:dublado|dubbed|latino|castellano|español|hindi\s*dub|tamil\s*dub|english\s*dub|rus\s*dub|anilibria|anidub)(?:\b|$)|озвучк|дубляж|анилибри|анимаунт)/i;

function hasForeignDubMarker(text: string): boolean {
  // Strip explicit RU/EN subtitle markers and softsub dual-audio tags before checking for dub tags
  const withoutSubMarkers = (text || '')
    .replace(new RegExp(RUS_SUB_RE.source, 'gi'), ' ')
    .replace(new RegExp(ENG_SUB_RE.source, 'gi'), ' ')
    .replace(/\bdual[-\s]?audio\b/gi, ' ');
  return FOREIGN_DUB_RE.test(withoutSubMarkers);
}

function hasWrongSeasonMarker(text: string, expectedSeason: number): boolean {
  const lower = (text || '').toLowerCase();
  if (expectedSeason === 1) {
    return (
      /\b(?:s|t|season|temporada|sezon|phan|phần|part)\s*0?[2-9]\b/i.test(lower) ||
      /\b(?:2nd|3rd|4th|5th)\s*season\b/i.test(lower) ||
      /\bs0?[2-9]e\d+/i.test(lower) ||
      /\b2x\d+/i.test(lower) ||
      /\b[2-9]\s*сезон\b/i.test(lower)
    );
  }
  const match = lower.match(/\b(?:s|season|temporada|sezon)\s*0?(\d+)\b/i) || lower.match(/\b(\d+)\s*сезон\b/i);
  if (match && Number(match[1]) !== expectedSeason) return true;
  return false;
}

function scoreEpisodeFilename(filename: string, episode: number): number {
  const cleaned = filename
    .toLowerCase()
    .replace(/\[[0-9a-f]{8}\]/g, ' ')
    .replace(/\b(19\d{2}|20\d{2})\b/g, ' ')
    .replace(
      /\b(2160p|1080p|720p|576p|480p|360p|x264|x265|h\.?264|h\.?265|hevc|av1|10bit|8bit|5\.1|2\.0|60fps|24fps|crf\s*\d+|aac\s*2\.0|ddp\s*5\.1)\b/g,
      ' '
    );

  if (NON_EPISODE_CLIP_RE.test(cleaned) || NSFW_BLOCK_RE.test(cleaned)) {
    return 0;
  }

  // Reject multi-episode merged compilations like "01-04" or "1-12"
  if (/\b0?\d+\s*[-–—]\s*0?\d+\b/.test(cleaned) && !new RegExp(`e0?${episode}(?!\\d)`).test(cleaned)) {
    return 0;
  }

  // Exact explicit episode marker: S01E02, E02, Ep 2, Episode_02, 1x02, 第2話, 02話, #02, Серия 2
  const explicitRe = new RegExp(
    `(?:s\\d{1,2}[._\\-\\s]*e0?${episode}(?!\\d)|\\d+x0?${episode}(?!\\d)|(?<![a-z0-9])e0?${episode}(?!\\d)|\\bep\\.?[\\s._\\-]*0?${episode}(?!\\d)|\\bepisode[\\s._\\-]*0?${episode}(?!\\d)|\\bt[aậ]p[\\s._\\-]*0?${episode}(?!\\d)|серия[\\s._\\-]*0?${episode}(?!\\d)|第\\s*0?${episode}\\s*話|(?<!\\d)0?${episode}\\s*話|#0?${episode}(?!\\d))`
  );
  if (explicitRe.test(cleaned)) {
    return 100;
  }

  // If the filename explicitly declares a DIFFERENT episode number (e.g. "Episode_4 (2)" or "S01E03"), reject immediately!
  const anyExplicitEpRe =
    /(?:s\d{1,2}[\s._\-]*e(\d{1,3})|\d+x(\d{1,3})|\bep\.?[\s._\-]*(\d{1,3})|\bepisode[\s._\-]*(\d{1,3})|серия[\s._\-]*(\d{1,3})|第\s*(\d{1,3})\s*話)/gi;
  for (const m of cleaned.matchAll(anyExplicitEpRe)) {
    const foundNum = Number(m[1] || m[2] || m[3] || m[4] || m[5] || m[6]);
    if (Number.isFinite(foundNum) && foundNum !== episode) {
      return 0;
    }
  }

  // Delimiter-bounded episode number: "Frieren-02.mp4", "Frieren_2.mkv", "02 - Chainsaw Man.mp4", "[02]"
  // Strip season tokens like "s01" / "s-01" / "season 1" first so "S01" never matches episode 1
  const withoutSeason = cleaned.replace(/(?:^|[\s._\-\[(])(?:s|season|sezon|part)[\s._\-]*0?\d+(?=$|[\s._\-\])])/gi, ' ');
  const padded = String(episode).padStart(2, '0');
  const delimRe = new RegExp(
    `(?:^|[\\s_\\-\\[(])(?:${padded}|${episode})(?:[\\s_\\-\\])\\.]|$)`
  );
  if (delimRe.test(withoutSeason)) {
    return 80;
  }

  return 0;
}

interface MediaProbeInfo {
  videoCodecs: string[];
  audioCodecs: string[];
  audioLangs: string[];
  subtitleLangs: string[];
  hasPlayableVideo: boolean;
  isBrowserH264: boolean;
  isBrowserAudio: boolean;
}

async function probeMediaStreams(url: string): Promise<MediaProbeInfo | null> {
  if (!url.startsWith('https://')) return null;
  const cacheKey = `ffprobe:v3:${url}`;
  const cached = getCached<MediaProbeInfo | null>(cacheKey);
  if (cached !== null) return cached;

  return new Promise((resolve) => {
    const args = [
      '-v',
      'error',
      '-show_entries',
      'stream=index,codec_type,codec_name:stream_tags=language,title',
      '-of',
      'json',
      url,
    ];
    const proc = spawn('ffprobe', args, { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';
    let done = false;

    const finish = (info: MediaProbeInfo | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setCached(cacheKey, info, 30 * 60 * 1000);
      resolve(info);
    };

    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      finish(null);
    }, 5500);

    proc.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < 20000) stdout += chunk.toString('utf8');
    });

    proc.on('error', () => finish(null));
    proc.on('close', () => {
      try {
        const parsed = JSON.parse(stdout || '{}') as {
          streams?: Array<{
            codec_type?: string;
            codec_name?: string;
            tags?: { language?: string; title?: string };
          }>;
        };
        const streams = parsed.streams || [];
        const videoCodecs = streams
          .filter((s) => s.codec_type === 'video' && s.codec_name && s.codec_name !== 'mjpeg' && s.codec_name !== 'png')
          .map((s) => s.codec_name!.toLowerCase());
        const audioStreams = streams.filter((s) => s.codec_type === 'audio');
        const audioCodecs = audioStreams.map((s) => (s.codec_name || '').toLowerCase());
        const audioLangs = audioStreams.map((s) => (s.tags?.language || 'und').toLowerCase());
        const subtitleLangs = streams
          .filter((s) => s.codec_type === 'subtitle')
          .map((s) => (s.tags?.language || 'und').toLowerCase());

        const firstAudioCodec = audioCodecs[0] || '';
        const info: MediaProbeInfo = {
          videoCodecs,
          audioCodecs,
          audioLangs,
          subtitleLangs,
          hasPlayableVideo: videoCodecs.length > 0 && audioLangs.length > 0,
          isBrowserH264: videoCodecs.some((c) => c === 'h264' || c === 'vp9' || c === 'vp8' || c === 'av1'),
          isBrowserAudio:
            firstAudioCodec === 'aac' ||
            firstAudioCodec === 'opus' ||
            firstAudioCodec === 'mp3' ||
            firstAudioCodec === 'vorbis' ||
            firstAudioCodec === 'flac',
        };
        finish(info);
      } catch {
        finish(null);
      }
    });
  });
}

function classifyAudioForAnime(
  probe: MediaProbeInfo | null,
  filename: string,
  docTitle: string,
  docLang?: string | string[]
): { allowed: boolean; audioLang: 'jp' | 'en' | 'dual' | 'original' | 'unknown'; scoreBonus: number; badge: string } {
  const combined = `${filename} ${docTitle}`.toLowerCase();
  const docLangStr = Array.isArray(docLang) ? docLang.join(' ').toLowerCase() : (docLang || '').toLowerCase();
  const isExplicitRuSub = RUS_SUB_RE.test(combined);
  const isExplicitEnSub = ENG_SUB_RE.test(combined);
  const isMkvOrSoftsub = filename.toLowerCase().endsWith('.mkv') || SOFTSUB_GROUP_RE.test(combined);

  // Explicit foreign dub markers in filename or title -> reject for anime original voice
  // (Allow multi-audio MKVs when ffprobe verifies primary audio track 0 is Japanese!)
  const audioLangs = probe?.audioLangs || [];
  const hasJpn = audioLangs.some((l) => l === 'jpn' || l === 'ja' || l === 'jap' || l === 'japanese');
  const firstLang = audioLangs[0] || '';
  const nonJpDubLangs = new Set([
    'eng', 'en', 'spa', 'es', 'por', 'pt', 'rus', 'ru', 'fra', 'fr', 'deu', 'de',
    'ita', 'it', 'hin', 'hi', 'tur', 'tr', 'tam', 'tel', 'ben',
  ]);

  if (audioLangs.length > 0) {
    // Verified Japanese as primary audio track! (Even if multi-audio MKV has other tracks after track 0)
    if (firstLang === 'jpn' || firstLang === 'ja' || firstLang === 'jap') {
      return {
        allowed: true,
        audioLang: 'jp',
        scoreBonus: 5,
        badge: 'Оригинал JP',
      };
    }

    // Verified non-Japanese audio track only -> reject for anime!
    if (!hasJpn && nonJpDubLangs.has(firstLang)) {
      return { allowed: false, audioLang: 'unknown', scoreBonus: -999, badge: '' };
    }

    // Dual audio where track 0 is non-JP and track 1 is Japanese -> browser <video> plays track 0, so reject!
    if (hasJpn && nonJpDubLangs.has(firstLang)) {
      return { allowed: false, audioLang: 'dual', scoreBonus: -999, badge: '' };
    }
  }

  if (hasForeignDubMarker(filename) || hasForeignDubMarker(docTitle)) {
    return { allowed: false, audioLang: 'unknown', scoreBonus: -999, badge: '' };
  }

  // Archive metadata language explicitly set to foreign dub without jpn -> reject
  if (
    docLangStr &&
    !docLangStr.includes('jpn') &&
    !docLangStr.includes('japanese') &&
    (/\b(spa|por|hin|ita|fra|deu|tur)\b/.test(docLangStr) ||
      (/\brus\b/.test(docLangStr) && !isExplicitRuSub))
  ) {
    return { allowed: false, audioLang: 'unknown', scoreBonus: -999, badge: '' };
  }

  const hasJpOrSubClue =
    docLangStr.includes('jpn') ||
    docLangStr.includes('japanese') ||
    isExplicitRuSub ||
    isExplicitEnSub ||
    isMkvOrSoftsub ||
    /[ぁ-んァ-ヶ一-龯]/.test(combined) ||
    /\b(raw|raws|jpn|japanese)\b/i.test(combined);

  return {
    allowed: true,
    audioLang: hasJpOrSubClue ? 'jp' : 'original',
    scoreBonus: hasJpOrSubClue ? 2 : 0,
    badge: hasJpOrSubClue ? 'Оригинал JP' : 'Оригинал',
  };
}

function classifyVideoSubtitles(
  probe: MediaProbeInfo | null,
  filename: string,
  docTitle: string,
  opts: { isMkvSoftsub?: boolean; isCleanIaDerivativeOfMkv?: boolean } = {}
): { allowed: boolean; mode: 'none' | 'ru' | 'en'; tierRank: number; labelTag: string } {
  const combined = `${filename} ${docTitle}`;
  const lowerName = filename.toLowerCase();
  const isMkv = opts.isMkvSoftsub || lowerName.endsWith('.mkv');

  // Reject burned-in subtitles in unsupported languages (Vietnamese, Indonesian, Portuguese, Spanish, Turkish, etc.)
  // Note: softsub MKVs with multi-language subtitle tracks are clean video frames (browser never burns MKV softsubs!)
  if (!isMkv && !opts.isCleanIaDerivativeOfMkv && OTHER_LANG_HARDSUB_RE.test(combined)) {
    return { allowed: false, mode: 'none', tierRank: 999, labelTag: '' };
  }

  const subLangs = probe?.subtitleLangs || [];

  // CRITICAL CLEAN-VIDEO RULE:
  // 1) In Matroska (.mkv), embedded ASS/SRT tracks are SOFTSUBS (separate streams, NEVER burned into the video frames).
  //    HTML5 <video> plays the clean video frames without displaying MKV softsub tracks!
  // 2) Archive.org's automatic `.ia.mp4` H.264 derivative of a softsub `.mkv` strips ALL softsub streams -> 100% CLEAN video!
  if (isMkv) {
    return {
      allowed: true,
      mode: 'none',
      tierRank: subLangs.length > 0 ? 12 : 10,
      labelTag: subLangs.length > 0 ? 'Без субтитров (Softsub MKV)' : 'Без субтитров (RAW MKV)',
    };
  }

  if (opts.isCleanIaDerivativeOfMkv && subLangs.length === 0) {
    return {
      allowed: true,
      mode: 'none',
      tierRank: 11,
      labelTag: 'Без субтитров (Clean MP4)',
    };
  }

  const foreignSubLangs = new Set([
    'spa', 'es', 'por', 'pt', 'vie', 'vi', 'ind', 'id', 'fra', 'fr', 'deu', 'de',
    'ita', 'it', 'ara', 'ar', 'tur', 'tr', 'chi', 'zho', 'kor', 'pol', 'pl', 'tha',
  ]);
  const hasRuSubStream = subLangs.some((l) => l === 'rus' || l === 'ru');
  const hasEnSubStream = subLangs.some((l) => l === 'eng' || l === 'en');
  const hasOnlyForeignSubStream =
    subLangs.length > 0 &&
    !hasRuSubStream &&
    !hasEnSubStream &&
    subLangs.every((l) => foreignSubLangs.has(l));

  if (hasOnlyForeignSubStream) {
    return { allowed: false, mode: 'none', tierRank: 999, labelTag: '' };
  }

  const isExplicitRaw = RAW_NO_SUB_RE.test(combined);
  const isRuSub = RUS_SUB_RE.test(combined) || hasRuSubStream;
  const isEnSub = ENG_SUB_RE.test(combined) || hasEnSubStream;

  // Tier 1 (Highest priority): Explicit RAW / clean video without subtitles
  if (isExplicitRaw && !isRuSub && !isEnSub) {
    return { allowed: true, mode: 'none', tierRank: 10, labelTag: 'Без субтитров (RAW)' };
  }

  // Tier 2: Video with Russian subtitles
  if (isRuSub) {
    return { allowed: true, mode: 'ru', tierRank: 100, labelTag: 'RU субтитры' };
  }

  // Tier 3: Video with English subtitles
  if (isEnSub) {
    return { allowed: true, mode: 'en', tierRank: 200, labelTag: 'EN субтитры' };
  }

  // Tier 1 (Clean / no subtitle markers and no RU/EN/foreign subtitle tracks)
  return { allowed: true, mode: 'none', tierRank: 18, labelTag: 'Без субтитров' };
}

const RUTUBE_DUB_OR_NON_EP_RE =
  /\b(anilibria|anidub|animaunt|sameband|dream\s*cast|dreamcast|jam\s*club|shiza|studioband|anistar|kansai|shibuya|recap|react|coloring|mmv|amv|fight\s*scenes?|demo)\b|дубляж|озвучк|анилибри|анимаунт|студийная\s*банда|анистар|главы|глава|манга|манхва|ранобэ|слушать|аудиокнига|пересказ|реакци|обзор|за\s*\d+\s*минут|трейлер|тизер|опенинг|эндинг|стрим|запись\s*встречи/i;

async function searchRutubeOriginalSubbedEpisodes(params: {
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

      // Require explicit original / subtitle / RAW tag on Rutube so unlabeled Russian dubs are NEVER included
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
      const isEn = ENG_SUB_RE.test(c.title) && !/(?<!без\s)субтитр|rus\s*sub|ru\s*sub/i.test(c.title);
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

// --- Kodik Direct HLS Extractor (CORS-enabled 720p/480p HLS via /ftor, used by YummyAnime, OtakuJoy & AnimeJoy) ---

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
      const padded = rotated.length % 4 ? rotated + '='.repeat(4 - (rotated.length % 4)) : rotated;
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
    !(host === 'kodikplayer.com' || host.endsWith('.kodikplayer.com') || host === 'kodik.info' || host === 'aniqit.com')
  ) {
    return null;
  }

  const cacheKey = `kodik:hls:${fullUrl}`;
  const cached = getCached<{ url: string; quality: string } | null>(cacheKey);
  if (cached !== null) return cached;

  const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const pageRes = await fetch(fullUrl, {
      headers: { 'User-Agent': UA, Referer: referer },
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
        'User-Agent': UA,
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

async function searchYummyKodikEpisodes(params: {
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

  // Strictly select original-audio / RAW / subbed Kodik entries for the exact episode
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

function normalizeCyrillicHomoglyphs(text: string): string {
  // OtakuJoy/AnimeJoy occasionally substitutes Latin lookalikes (a,e,o,p,c,x,y,k,m,t,h,b) inside Cyrillic titles
  if (!/[а-яё]/i.test(text)) return text;
  const map: Record<string, string> = {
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
  return text.replace(/[а-яёa-z]+/gi, (word) => {
    if (!/[а-яё]/i.test(word)) return word;
    return word.replace(/[aceopxykmthb]/gi, (ch) => map[ch] || ch);
  });
}

function parsePlayerJsQualityUrls(rawFileSpec: string): Array<{ quality: string; url: string }> {
  const decoded = rawFileSpec.replace(/&amp;/g, '&').trim();
  let spec = decoded;
  const fileParamIdx = decoded.indexOf('file=');
  if (fileParamIdx !== -1) {
    spec = decoded.slice(fileParamIdx + 5);
    const nextAmp = spec.indexOf('&');
    if (nextAmp !== -1) spec = spec.slice(0, nextAmp);
  }

  const results: Array<{ quality: string; url: string }> = [];
  const seen = new Set<string>();
  const taggedRe = /(?:\[(\d{3,4}p)\])?(https:\/\/[^\s"',<>]+?\.mp4\/?(?:\?[^\s"',<>]*)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = taggedRe.exec(spec)) !== null) {
    const url = m[2];
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const q = m[1] || (/1080/.test(url) ? '1080p' : /720/.test(url) ? '720p' : /480/.test(url) ? '480p' : 'MP4');
    results.push({ quality: q, url });
  }
  return results;
}

async function resolveFsstDirectMp4s(
  embedUrl: string,
  referer = 'https://otakujoy.fun/'
): Promise<Array<{ quality: string; url: string }>> {
  if (!embedUrl.startsWith('https://fsst.online/')) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Referer: referer,
      },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const html = await res.text();
    return parsePlayerJsQualityUrls(html);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function searchJoySiteEpisodes(params: {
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
  const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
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
      queries.map(async (q) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5500);
        try {
          const r = await fetch(
            `${origin}/index.php?do=search&subaction=search&story=${encodeURIComponent(q)}`,
            { headers: { 'User-Agent': UA }, signal: controller.signal }
          );
          if (!r.ok) return '';
          return await r.text();
        } catch {
          return '';
        } finally {
          clearTimeout(timer);
        }
      })
    );

    const compareTerms = Array.from(
      new Set([params.titleRu, params.titleEn, params.titleRomaji].filter((s): s is string => Boolean(s && s.length >= 3)))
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
        const slugText = pageUrl.split('/').pop()?.replace(/^\d+-|\.html$/g, '').replace(/-/g, ' ') || '';

        if (NSFW_BLOCK_RE.test(normTitle)) continue;

        const seasonMatch = normTitle.match(/(\d+)\s*сезон/i) || slugText.match(/(\d+)\s*sezon/i);
        const pageSeason = seasonMatch ? Number(seasonMatch[1]) : 1;
        if (pageSeason !== params.season) continue;

        const cleanDisplayTitle = normTitle.replace(/\[[^\]]*\]/g, '').replace(/\(\d+\s*сезон\)/gi, '').trim();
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
      ? { newsId: searchCandidates[0].newsId, title: searchCandidates[0].title, url: searchCandidates[0].url }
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
        'User-Agent': UA,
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
    const epNumMatch = label.match(/(?:^|\s)0?(\d{1,3})\s*сери/i) || label.match(/^0?(\d{1,3})$/);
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
      const fullEmbed = fsstEntry.file.startsWith('//') ? `https:${fsstEntry.file}` : fsstEntry.file;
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

  const cacheKey = `videos:orig:v8-noyt:${params.malId || ''}:${titleEn.toLowerCase()}:${titleRomaji.toLowerCase()}:${titleJa}:s${season}e${episode}:${isAnime ? 'a' : 'w'}`;
  const cached = getCached<OnlineVideoSource[]>(cacheKey);
  if (cached) return cached;

  type RankedSource = OnlineVideoSource & { _rank: number };
  const sources: RankedSource[] = [];
  const seenUrls = new Set<string>();
  const tasks: Promise<void>[] = [];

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

  // 1. PRIORITY SOURCE A: Internet Archive — Clean RAW, Softsub-MKV (no burned-in subs!), Japanese RAW & Clean MP4
  // Strictly excludes YouTube/Twitch mirrors (NOT identifier:youtube-* NOT identifier:twitch-*)
  if (coreTerms.length > 0 || cleanJa.length >= 2) {
    tasks.push(
      (async () => {
        const titleExpr = coreTerms.slice(0, 3).map((t) => `title:"${t}"`).join(' OR ');
        const padded = String(episode).padStart(2, '0');
        const noYtFilter = 'AND NOT identifier:youtube-* AND NOT identifier:twitch-*';

        const iaQueries: string[] = [];
        if (titleExpr) {
          iaQueries.push(
            `mediatype:movies ${noYtFilter} AND (${titleExpr}) AND (title:"${padded}" OR title:"${episode}" OR title:"E${padded}" OR title:"S0${season}E${padded}" OR title:"Episode ${episode}")`
          );
          if (isAnime) {
            // Dedicated Tier-1 Clean RAW / BD / WEB-DL / Softsub-MKV query (no burned-in subtitles!)
            iaQueries.push(
              `mediatype:movies ${noYtFilter} AND (${titleExpr}) AND (raw OR raws OR "ohys-raws" OR "leopard-raws" OR "nc-raws" OR subsplease OR "erai-raws" OR toonshub OR judas OR ember OR asw OR bdrip OR "web-dl" OR mkv OR "no sub" OR "dual audio" OR 1080p)`
            );
            iaQueries.push(
              `mediatype:movies ${noYtFilter} AND (${titleExpr}) AND ("rus sub" OR "ru sub" OR "рус суб" OR "eng sub" OR sub OR subbed OR language:jpn)`
            );
          } else {
            iaQueries.push(`mediatype:movies ${noYtFilter} AND (${titleExpr})`);
          }
        }

        // Dedicated Japanese native-title RAW query (finds Japanese broadcast/BD clean RAW uploads like 第2話)
        if (isAnime && cleanJa.length >= 2) {
          iaQueries.push(
            `mediatype:movies ${noYtFilter} AND (title:"${cleanJa}" OR "${cleanJa}")`
          );
        }

        const searchResponses = await Promise.all(
          iaQueries.map((q) =>
            fetchJsonWithTimeout<{
              response?: { docs?: Array<{ identifier: string; title?: string; language?: string | string[] }> };
            }>(
              `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
                q
              )}&fl[]=identifier,title,language&sort[]=downloads+desc&rows=12&output=json`,
              {},
              6000
            )
          )
        );

        const docMap = new Map<string, { identifier: string; title?: string; language?: string | string[] }>();
        for (const res of searchResponses) {
          for (const doc of res?.response?.docs || []) {
            if (!doc.identifier || docMap.has(doc.identifier)) continue;
            // Strictly exclude any YouTube/Twitch mirror items
            if (/^(youtube|yt|twitch)[-_]/i.test(doc.identifier)) continue;

            const docTitle = `${doc.title || ''} ${doc.identifier}`;
            if (NSFW_BLOCK_RE.test(docTitle)) continue;
            if (NON_EPISODE_CLIP_RE.test(docTitle)) continue;
            if (hasWrongSeasonMarker(docTitle, season)) continue;

            const isPotentiallySoftsubPack = SOFTSUB_GROUP_RE.test(docTitle) || /\bmkv\b/i.test(docTitle);
            if (!isPotentiallySoftsubPack && OTHER_LANG_HARDSUB_RE.test(docTitle)) continue;
            if (isAnime && !isPotentiallySoftsubPack && hasForeignDubMarker(docTitle)) continue;

            const matchesJa = Boolean(cleanJa && (doc.title || '').includes(cleanJa));
            const maxSim = matchesJa
              ? 0.9
              : Math.max(
                  0,
                  ...coreTerms.map((t) => computeTitleSimilarity(t, doc.title || doc.identifier))
                );
            if (maxSim < 0.35) continue;
            docMap.set(doc.identifier, doc);
          }
        }

        const rankedDocs = Array.from(docMap.values())
          .map((doc) => {
            const titleText = `${doc.title || ''} ${doc.identifier}`;
            const isSoftsubHint = SOFTSUB_GROUP_RE.test(titleText) || /\bmkv\b/i.test(titleText);
            const subPreview = classifyVideoSubtitles(null, '', titleText, {
              isMkvSoftsub: isSoftsubHint,
            });
            return {
              doc,
              docEpScore: scoreEpisodeFilename(titleText, episode),
              subTier: subPreview.tierRank,
              isSoftsubHint,
            };
          })
          .sort((a, b) => {
            const aExact = a.docEpScore >= 70 ? 1 : 0;
            const bExact = b.docEpScore >= 70 ? 1 : 0;
            if (aExact !== bExact) return bExact - aExact;
            if (a.subTier !== b.subTier) return a.subTier - b.subTier;
            return b.docEpScore - a.docEpScore;
          })
          .slice(0, 12);

        const metaResults = await Promise.all(
          rankedDocs.map(async ({ doc, docEpScore }) => {
            const meta = await fetchJsonWithTimeout<{
              result?: Array<{
                name: string;
                format?: string;
                length?: string;
                size?: string;
              }>;
            }>(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`, {}, 5500);
            return { doc, docEpScore, files: meta?.result || [] };
          })
        );

        interface FileCandidate {
          doc: { identifier: string; title?: string; language?: string | string[] };
          file: { name: string; format?: string; length?: string; size?: string };
          url: string;
          isMkv: boolean;
          isCleanIaDerivativeOfMkv: boolean;
          preTierRank: number;
          fileQualityScore: number;
        }
        const candidates: FileCandidate[] = [];

        for (const { doc, docEpScore, files } of metaResults) {
          // Track stems of .mkv files in this item so we recognize softsub-stripped .ia.mp4 derivatives!
          const mkvStems = new Set(
            files
              .filter((f) => (f.name || '').toLowerCase().endsWith('.mkv'))
              .map((f) => f.name.replace(/\.mkv$/i, '').toLowerCase())
          );

          const playable = files.filter((f) => {
            const lower = (f.name || '').toLowerCase();
            const isMkv = lower.endsWith('.mkv');
            if (!lower.endsWith('.mp4') && !lower.endsWith('.webm') && !isMkv) return false;
            if (Number(f.size || 0) < 3_000_000) return false;
            if (NSFW_BLOCK_RE.test(lower) || NON_EPISODE_CLIP_RE.test(lower)) return false;
            if (hasWrongSeasonMarker(f.name, season)) return false;
            if (!isMkv && OTHER_LANG_HARDSUB_RE.test(f.name)) return false;
            // Allow multi-audio/softsub MKVs to be verified by ffprobe (we'll verify track 0 is JP!)
            if (isAnime && !isMkv && hasForeignDubMarker(f.name)) return false;
            return true;
          });
          if (playable.length === 0) continue;

          const scoredFiles = playable
            .map((f) => {
              const lower = f.name.toLowerCase();
              const isMkv = lower.endsWith('.mkv');
              const stemWithoutExt = lower.replace(/(\.ia)?\.(mp4|webm|mkv)$/i, '');
              const isCleanIaDerivativeOfMkv =
                !isMkv && (lower.endsWith('.ia.mp4') || lower.endsWith('.mp4')) && mkvStems.has(stemWithoutExt);

              const fileEpScore = scoreEpisodeFilename(f.name, episode);
              const hasOtherEpNum =
                fileEpScore === 0 &&
                /(?:s\d{1,2}[\s._\-]*e\d{1,3}|\d+x\d{1,3}|(?:^|[\s._\-\[(])(?:e|ep\.?[\s._\-]*|episode[\s._\-]*)?0?\d{1,3}(?:[\s._\-\])]|$))/i.test(
                  lower
                    .replace(/\[[0-9a-f]{8}\]/g, ' ')
                    .replace(
                      /\b(19\d{2}|20\d{2}|2160p|1080p|720p|576p|480p|360p|x264|x265|h\.?264|h\.?265|10bit|8bit)\b/g,
                      ' '
                    )
                );
              const dur = Number(f.length || 0);
              const effectiveEpScore =
                fileEpScore >= 70
                  ? fileEpScore
                  : !hasOtherEpNum && docEpScore >= 80 && playable.length <= 4 && (dur === 0 || dur >= 600)
                    ? 75
                    : 0;

              const subCheck = classifyVideoSubtitles(null, f.name, doc.title || '', {
                isMkvSoftsub: isMkv,
                isCleanIaDerivativeOfMkv,
              });
              const isHevc = /x265|hevc|10bit|h265/.test(lower);
              const isIaDeriv = lower.endsWith('.ia.mp4') || (f.format || '').toLowerCase() === 'h.264 ia';
              // Prefer softsub-stripped clean H.264 MP4 over raw MKV when both exist for the same episode
              const containerBonus = isCleanIaDerivativeOfMkv ? 28 : isMkv ? 14 : isIaDeriv ? 12 : 20;
              const fileQualityScore = effectiveEpScore + (isHevc ? -40 : containerBonus);
              return { f, isMkv, isCleanIaDerivativeOfMkv, effectiveEpScore, subCheck, fileQualityScore };
            })
            .filter((x) => x.effectiveEpScore >= 70 && x.subCheck.allowed)
            .sort(
              (a, b) =>
                a.subCheck.tierRank - b.subCheck.tierRank ||
                b.fileQualityScore - a.fileQualityScore
            );

          if (scoredFiles.length === 0) continue;
          const best = scoredFiles[0];
          const encodedPath = best.f.name
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          const streamUrl = `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodedPath}`;
          if (seenUrls.has(streamUrl)) continue;
          seenUrls.add(streamUrl);

          candidates.push({
            doc,
            file: best.f,
            url: streamUrl,
            isMkv: best.isMkv,
            isCleanIaDerivativeOfMkv: best.isCleanIaDerivativeOfMkv,
            preTierRank: best.subCheck.tierRank,
            fileQualityScore: best.fileQualityScore,
          });
        }

        // Probe top 10 candidates (ordered by strict subtitle tier then quality) via ffprobe in parallel
        const topCandidates = candidates
          .sort(
            (a, b) =>
              a.preTierRank - b.preTierRank || b.fileQualityScore - a.fileQualityScore
          )
          .slice(0, 10);

        const probed = await Promise.all(
          topCandidates.map(async (c) => ({
            ...c,
            probe: await probeMediaStreams(c.url),
          }))
        );

        for (const item of probed) {
          // Drop dead/restricted items where ffprobe confirmed 0 playable streams
          if (item.probe && !item.probe.hasPlayableVideo) continue;
          // For MKV files, require verified browser-playable video (H.264/VP9/AV1) & audio (AAC/Opus/MP3/Vorbis/FLAC)
          if (item.isMkv && (!item.probe || !item.probe.isBrowserH264 || !item.probe.isBrowserAudio)) {
            continue;
          }

          const subVerdict = classifyVideoSubtitles(
            item.probe,
            item.file.name,
            item.doc.title || '',
            {
              isMkvSoftsub: item.isMkv,
              isCleanIaDerivativeOfMkv: item.isCleanIaDerivativeOfMkv,
            }
          );
          if (!subVerdict.allowed) continue;

          let audioBadge = 'Оригинал';
          let audioLang: OnlineVideoSource['audioLang'] = 'original';
          let audioBonus = 0;

          if (isAnime) {
            const verdict = classifyAudioForAnime(
              item.probe,
              item.file.name,
              item.doc.title || '',
              item.doc.language
            );
            if (!verdict.allowed) continue;
            audioBadge = verdict.badge;
            audioLang = verdict.audioLang;
            audioBonus = verdict.scoreBonus;
          }

          const codecTag = item.isMkv
            ? 'H.264 MKV'
            : item.probe?.isBrowserH264
              ? 'H.264'
              : item.probe?.videoCodecs[0]?.toUpperCase() || 'MP4';
          const codecPenalty = item.probe && !item.probe.isBrowserH264 ? 25 : 0;
          const durationSec = item.file.length ? Math.round(Number(item.file.length)) || undefined : undefined;
          const cleanName = item.file.name.replace(/\.[^.]+$/, '');

          const rank = Math.max(
            1,
            subVerdict.tierRank - audioBonus + codecPenalty - (item.probe?.isBrowserH264 ? 2 : 0)
          );

          sources.push({
            id: `ia-${item.doc.identifier}-${item.file.name}`,
            kind: 'mp4',
            url: item.url,
            label: `${subVerdict.labelTag} · ${audioBadge} (${codecTag}) · ${cleanName}`,
            source: item.isMkv
              ? 'Internet Archive (Clean Softsub MKV)'
              : 'Internet Archive (Оригинал)',
            durationSec,
            exactMatch: true,
            audioLang,
            subtitleMode: subVerdict.mode,
            codec: codecTag,
            _rank: rank,
          });
        }
      })()
    );
  }

  // 2. PRIORITY SOURCE B: OtakuJoy (otakujoy.fun) direct 1080p/720p H.264 MP4 + AllVideo + Kodik
  if (isAnime && (titleRomaji || titleRu || titleEn)) {
    tasks.push(
      searchJoySiteEpisodes({
        siteHost: 'otakujoy.fun',
        siteName: 'OtakuJoy',
        titleEn,
        titleRomaji,
        titleRu,
        season,
        episode,
        isAnime,
      }).then((ojList) => {
        for (const oj of ojList) {
          if (seenUrls.has(oj.url)) continue;
          seenUrls.add(oj.url);
          const fmtBadge =
            oj.quality.toUpperCase() === oj.kind.toUpperCase()
              ? oj.kind.toUpperCase()
              : `${oj.quality} ${oj.kind.toUpperCase()}`;
          sources.push({
            id: oj.id,
            kind: oj.kind,
            url: oj.url,
            label: `RU субтитры · Оригинал JP (${fmtBadge}) · ${oj.playerLabel}`,
            source: 'OtakuJoy (Оригинал JP + RU субт.)',
            exactMatch: true,
            quality: oj.quality,
            audioLang: 'jp',
            subtitleMode: 'ru',
            codec: oj.kind === 'hls' ? 'HLS' : 'H.264',
            _rank: oj.tierRank,
          });
        }
      })
    );
  }

  // 3. PRIORITY SOURCE C: AnimeJoy (animejoy.ru) direct 1080p/720p H.264 MP4 + AllVideo + Kodik
  if (isAnime && (titleRomaji || titleRu || titleEn)) {
    tasks.push(
      searchJoySiteEpisodes({
        siteHost: 'animejoy.ru',
        siteName: 'AnimeJoy',
        titleEn,
        titleRomaji,
        titleRu,
        season,
        episode,
        isAnime,
      }).then((ajList) => {
        for (const aj of ajList) {
          if (seenUrls.has(aj.url)) continue;
          seenUrls.add(aj.url);
          const fmtBadge =
            aj.quality.toUpperCase() === aj.kind.toUpperCase()
              ? aj.kind.toUpperCase()
              : `${aj.quality} ${aj.kind.toUpperCase()}`;
          sources.push({
            id: aj.id,
            kind: aj.kind,
            url: aj.url,
            label: `RU субтитры · Оригинал JP (${fmtBadge}) · ${aj.playerLabel}`,
            source: 'AnimeJoy (Оригинал JP + RU субт.)',
            exactMatch: true,
            quality: aj.quality,
            audioLang: 'jp',
            subtitleMode: 'ru',
            codec: aj.kind === 'hls' ? 'HLS' : 'H.264',
            _rank: aj.tierRank,
          });
        }
      })
    );
  }

  // 4. PRIORITY SOURCE D: YummyAnime (api.yani.tv) + Kodik Direct CORS-enabled HLS (Original / Crunchyroll / Fansub)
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
      }).then((kdList) => {
        for (const kd of kdList) {
          if (seenUrls.has(kd.url)) continue;
          seenUrls.add(kd.url);
          const tag = kd.subtitleMode === 'none' ? 'Без субтитров (Оригинал)' : 'RU субтитры';
          sources.push({
            id: kd.id,
            kind: 'hls',
            url: kd.url,
            label: `${tag} · Оригинал JP (${kd.quality} HLS) · Kodik · ${kd.dubLabel}`,
            source: 'Kodik HLS (Оригинал JP)',
            exactMatch: true,
            quality: kd.quality,
            audioLang: 'jp',
            subtitleMode: kd.subtitleMode,
            codec: 'HLS',
            _rank: kd.tierRank,
          });
        }
      })
    );
  }

  // 5. PRIORITY SOURCE E: Rutube Direct HLS (Original RAW without subtitles + RU/EN subbed, zero dubs)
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
          if (seenUrls.has(rt.m3u8Url)) continue;
          seenUrls.add(rt.m3u8Url);
          sources.push({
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

// --- Online Audio Track Search (prioritizes Original Japanese audio from matched episode video!) ---

function detectAudioLanguage(name: string, title = ''): 'ru' | 'en' | 'jp' | 'unknown' {
  const combined = `${name} ${title}`.toLowerCase();
  if (
    /[а-яё]{3,}/.test(combined) ||
    /\b(rus|russian|ru|озвучка|дубляж|anilibria|anidub|shiza|studioband|студийная)\b/.test(combined)
  ) {
    return 'ru';
  }
  if (/\b(jpn|jap|japanese|raw|original|оригинал)\b/.test(combined)) {
    return 'jp';
  }
  if (/\b(eng|english|dub|dual\s*audio)\b/.test(combined)) {
    return 'en';
  }
  return 'unknown';
}

export async function searchOnlineAudioTracks(params: {
  titleEn: string;
  titleRomaji?: string;
  titleRu?: string;
  anilibriaId?: number;
  season?: number;
  episode?: number;
}): Promise<OnlineAudioTrack[]> {
  const titleEn = params.titleEn.trim();
  const titleRomaji = (params.titleRomaji || '').trim();
  const titleRu = (params.titleRu || '').trim();
  const season = Math.max(1, params.season || 1);
  const episode = Math.max(1, params.episode || 1);
  if (!titleEn && !titleRu) return [];

  const cacheKey = `audio-tracks:v3:${params.anilibriaId || ''}:${titleEn.toLowerCase()}:${titleRu.toLowerCase()}:s${season}e${episode}`;
  const cached = getCached<OnlineAudioTrack[]>(cacheKey);
  if (cached) return cached;

  const tracks: Array<OnlineAudioTrack & { _rank: number }> = [];
  const seenUrls = new Set<string>();

  const cleanEn = titleEn.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanRu = titleRu.replace(/["':!?]/g, ' ').replace(/\s+/g, ' ').trim();

  const queries: Array<{ q: string; preferLang: 'jp' | 'en' | 'ru' }> = [];
  if (cleanEn) {
    queries.push({
      q: `mediatype:audio AND title:"${cleanEn}"`,
      preferLang: 'en',
    });
  }
  if (cleanRu) {
    queries.push({
      q: `mediatype:audio AND (title:"${cleanRu}" OR subject:"${cleanRu}")`,
      preferLang: 'ru',
    });
  }

  const audioSearchTasks = queries.map(async ({ q, preferLang }) => {
    const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      q
    )}&fl[]=identifier,title&sort[]=downloads+desc&rows=4&output=json`;
    const searchRes = await fetchJsonWithTimeout<{
      response?: { docs?: Array<{ identifier: string; title?: string }> };
    }>(searchUrl, {}, 6000);

    const docs = (searchRes?.response?.docs || []).filter((doc) => {
      const ref = doc.title || doc.identifier || '';
      if (NON_EPISODE_CLIP_RE.test(ref) || NSFW_BLOCK_RE.test(ref)) return false;
      return (
        computeTitleSimilarity(titleEn, ref) >= 0.35 ||
        (titleRu && computeTitleSimilarity(titleRu, ref) >= 0.35)
      );
    });

    const metaResults = await Promise.all(
      docs.slice(0, 3).map(async (doc) => {
        const meta = await fetchJsonWithTimeout<{
          result?: Array<{
            name: string;
            format?: string;
            length?: string;
            size?: string;
          }>;
        }>(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`, {}, 5500);
        return { doc, files: meta?.result || [] };
      })
    );

    for (const { doc, files } of metaResults) {
      const audioFiles = files.filter((f) => {
        const lower = (f.name || '').toLowerCase();
        const size = Number(f.size || 0);
        return (
          (lower.endsWith('.mp3') ||
            lower.endsWith('.ogg') ||
            lower.endsWith('.m4a') ||
            lower.endsWith('.wav') ||
            lower.endsWith('.flac')) &&
          size > 200_000 &&
          size < 130_000_000
        );
      });
      if (audioFiles.length === 0) continue;

      audioFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const scored = audioFiles
        .map((f) => ({
          f,
          epScore: scoreEpisodeFilename(f.name, episode),
          isMp3OrOgg: /\.(mp3|ogg|m4a|wav)$/i.test(f.name) ? 10 : 0,
        }))
        .sort((a, b) => b.epScore + b.isMp3OrOgg - (a.epScore + a.isMp3OrOgg));

      for (const candidate of scored.slice(0, 2)) {
        const chosen = candidate.f;
        const encodedPath = chosen.name
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const url = `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodedPath}`;
        if (seenUrls.has(url)) continue;
        seenUrls.add(url);

        const ext = (chosen.name.split('.').pop() || 'mp3').toUpperCase();
        const lang = detectAudioLanguage(chosen.name, doc.title || '');
        const durationSec = chosen.length ? Math.round(Number(chosen.length)) || undefined : undefined;
        const langRank = lang === 'jp' ? 0 : lang === 'en' ? 1 : preferLang === 'ru' ? 3 : 2;

        tracks.push({
          id: `ia-aud-${doc.identifier}-${chosen.name}`,
          url,
          label: `${chosen.name.replace(/\.[^.]+$/, '')} (${ext})`,
          source: doc.title ? `Archive.org · ${doc.title.slice(0, 36)}` : 'Internet Archive Audio',
          lang,
          format: ext,
          durationSec,
          kind: 'audio',
          _rank: langRank * 10 + (candidate.epScore >= 70 ? 0 : 12),
        });
      }
    }
  });

  // Priority #1: Extractable original-Japanese audio directly from the matched original MP4 episode video!
  const videoAudioTask = (async () => {
    const videos = await searchOnlineVideos({
      titleEn: titleEn || titleRu,
      titleRomaji,
      titleRu,
      anilibriaId: params.anilibriaId,
      season,
      episode,
      contentType: 'anime',
    });

    for (const v of videos.filter((x) => (x.kind === 'mp4' || x.kind === 'hls') && x.exactMatch).slice(0, 2)) {
      if (seenUrls.has(v.url)) continue;
      seenUrls.add(v.url);
      tracks.push({
        id: `vid-aud-${v.id}`,
        url: v.url,
        label: `Оригинальная дорожка (JP): ${v.label}`,
        source: 'Извлечение из оригинального видео',
        lang: 'jp',
        format: v.kind === 'hls' ? 'HLS → Audio' : 'MP4 → Audio',
        durationSec: v.durationSec,
        kind: 'video-audio',
        _rank: 2,
      });
    }
  })();

  await Promise.all([...audioSearchTasks, videoAudioTask]);

  tracks.sort((a, b) => a._rank - b._rank);
  const result: OnlineAudioTrack[] = tracks.slice(0, 12).map(({ _rank: _r, ...rest }) => rest);
  setCached(cacheKey, result, 10 * 60 * 1000);
  return result;
}
