export const KNOWN_MAL_TO_IMDB: Record<number, { imdbId: string; titleRu: string; titleEn: string }> = {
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

export function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expires) {
    responseCache.delete(key);
    return null;
  }
  return entry.data as T;
}

export function setCached(key: string, data: unknown, ttlMs = 5 * 60 * 1000) {
  const now = Date.now();
  if (responseCache.size > 400) {
    for (const [k, entry] of responseCache.entries()) {
      if (now > entry.expires) responseCache.delete(k);
    }
    if (responseCache.size > 400) {
      const firstKey = responseCache.keys().next().value;
      if (firstKey) responseCache.delete(firstKey);
    }
  }
  responseCache.set(key, { expires: now + ttlMs, data });
}

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchTextWithTimeout(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 6000
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonWithTimeout<T>(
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

export function normalizeTitle(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`’':;!?.,()[\]{}\/\\|—–\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeTitle(raw: string): string[] {
  return normalizeTitle(raw)
    .split(' ')
    .filter((w) => w.length >= 2 && !TITLE_STOPWORDS.has(w));
}

export function computeTitleSimilarity(a: string, b: string): number {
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

export interface AnilibriaEpisodeRaw {
  id: string;
  name?: string | null;
  ordinal: number;
  duration?: number | null;
  hls_480?: string | null;
  hls_720?: string | null;
  hls_1080?: string | null;
}

export interface AnilibriaReleaseRaw {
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

export function resolveAnilibriaPoster(poster?: AnilibriaReleaseRaw['poster']): string | undefined {
  const path = poster?.optimized?.src || poster?.src || poster?.preview;
  if (!path) return undefined;
  return path.startsWith('http') ? path : `https://anilibria.top${path}`;
}

export async function searchAnilibriaReleases(query: string): Promise<AnilibriaReleaseRaw[]> {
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

export async function getAnilibriaReleaseById(id: number): Promise<AnilibriaReleaseRaw | null> {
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

export async function findMatchingAnilibriaRelease(params: {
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
