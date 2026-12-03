import type { CatalogCharacter, CatalogEpisode, CatalogItem } from "./types.ts";
import {
  AnilibriaEpisodeRaw,
  KNOWN_MAL_TO_IMDB,
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  findMatchingAnilibriaRelease,
  getAnilibriaReleaseById,
  getCached,
  resolveAnilibriaPoster,
  setCached,
} from "./shared.ts";
import { resolveImdbIdByTitle } from "./catalogSearch.ts";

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

interface AnilistCharacterMeta {
  id: number;
  fullName: string;
  nativeName?: string;
  aliases: string[];
  role: 'Main' | 'Supporting';
  gender?: 'male' | 'female' | 'neutral';
  avatar?: string;
}

interface ShikimoriRoleRow {
  roles?: string[];
  character?: {
    id: number;
    name: string;
    russian?: string;
    image?: { preview?: string; original?: string };
  } | null;
}

function normalizeCharNameKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[,.'’"-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildNameTokens(name: string): string[] {
  return normalizeCharNameKey(name)
    .split(' ')
    .filter((w) => w.length >= 2);
}

async function fetchAnilistCharacters(malId: number): Promise<AnilistCharacterMeta[]> {
  if (!Number.isInteger(malId) || malId <= 0) return [];
  const cacheKey = `anilist:chars:${malId}`;
  const cached = getCached<AnilistCharacterMeta[]>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'DubDeskStudio/1.0',
      },
      body: JSON.stringify({
        query: `query($idMal: Int) {
          Media(idMal: $idMal, type: ANIME) {
            characters(sort: [ROLE, RELEVANCE], perPage: 25) {
              edges {
                role
                node {
                  id
                  name { full native alternative }
                  gender
                  image { medium }
                }
              }
            }
          }
        }`,
        variables: { idMal: malId },
      }),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        Media?: {
          characters?: {
            edges?: Array<{
              role?: string;
              node?: {
                id?: number;
                name?: { full?: string; native?: string; alternative?: string[] };
                gender?: string | null;
                image?: { medium?: string };
              };
            }>;
          };
        };
      };
    };

    const edges = json?.data?.Media?.characters?.edges || [];
    const list: AnilistCharacterMeta[] = [];
    for (const edge of edges) {
      const node = edge.node;
      const fullName = (node?.name?.full || '').trim();
      if (!node?.id || !fullName) continue;
      const g = (node.gender || '').toLowerCase();
      const gender: 'male' | 'female' | 'neutral' | undefined =
        g === 'male' ? 'male' : g === 'female' ? 'female' : g ? 'neutral' : undefined;
      const aliases = Array.from(
        new Set(
          [fullName, node.name?.native || '', ...(node.name?.alternative || [])]
            .map((s) => s.trim())
            .filter((s) => s.length >= 2)
        )
      );
      list.push({
        id: node.id,
        fullName,
        nativeName: node.name?.native || undefined,
        aliases,
        role: edge.role === 'MAIN' ? 'Main' : 'Supporting',
        gender,
        avatar: node.image?.medium || undefined,
      });
    }
    setCached(cacheKey, list, 60 * 60 * 1000);
    return list;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function matchAnilistMeta(
  engName: string,
  anilistChars: AnilistCharacterMeta[]
): AnilistCharacterMeta | undefined {
  if (!engName || anilistChars.length === 0) return undefined;
  const targetKey = normalizeCharNameKey(engName);
  const targetTokens = buildNameTokens(engName);
  if (targetTokens.length === 0) return undefined;

  let best: AnilistCharacterMeta | undefined;
  let bestScore = 0;

  for (const cand of anilistChars) {
    for (const alias of [cand.fullName, ...cand.aliases]) {
      const aliasKey = normalizeCharNameKey(alias);
      if (aliasKey === targetKey) return cand;
      const aliasTokens = buildNameTokens(alias);
      if (aliasTokens.length === 0) continue;
      const setA = new Set(aliasTokens);
      let hits = 0;
      for (const t of targetTokens) {
        if (setA.has(t)) hits++;
      }
      if (hits === 0) continue;
      const score = hits / Math.max(targetTokens.length, aliasTokens.length);
      if (score > bestScore && (hits >= 2 || (hits === 1 && targetTokens.length === 1 && aliasTokens.length === 1))) {
        bestScore = score;
        best = cand;
      }
    }
  }
  return bestScore >= 0.6 ? best : undefined;
}

function mapShikimoriCharacters(
  roles: ShikimoriRoleRow[],
  anilistChars: AnilistCharacterMeta[]
): CatalogCharacter[] {
  const charRoles = roles.filter((r) => r.character && r.character.id);
  charRoles.sort((a, b) => (a.roles?.includes('Main') ? 0 : 1) - (b.roles?.includes('Main') ? 0 : 1));
  const seenCharIds = new Set<number>();
  const characters: CatalogCharacter[] = [];

  for (const r of charRoles) {
    if (!r.character || seenCharIds.has(r.character.id)) continue;
    seenCharIds.add(r.character.id);
    const imgPath = r.character.image?.preview || r.character.image?.original;
    const alMeta = matchAnilistMeta(r.character.name, anilistChars);
    const aliases = Array.from(
      new Set(
        [r.character.name, r.character.russian || '', ...(alMeta?.aliases || [])]
          .map((s) => s.trim())
          .filter((s) => s.length >= 2)
      )
    );
    characters.push({
      id: `char-mal-${r.character.id}`,
      name: r.character.russian || r.character.name,
      role: r.roles?.includes('Main') ? 'Main' : 'Supporting',
      gender: alMeta?.gender,
      aliases,
      avatar: imgPath ? `https://shikimori.io${imgPath}` : alMeta?.avatar,
    });
    if (characters.length >= 20) break;
  }

  return characters;
}

export async function getAnimeDetails(malId: number): Promise<{
  item: CatalogItem;
  episodes: CatalogEpisode[];
  characters: CatalogCharacter[];
} | null> {
  const cacheKey = `anime-details:v2:${malId}`;
  const cached = getCached<{ item: CatalogItem; episodes: CatalogEpisode[]; characters: CatalogCharacter[] }>(cacheKey);
  if (cached) return cached;

  const [jikanInfo, jikanChars, jikanEps1, shikiInfo, shikiRoles, anizipInfo, anilistChars] = await Promise.all([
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
    fetchJsonWithTimeout<ShikimoriRoleRow[]>(
      `https://shikimori.io/api/animes/${malId}/roles`,
      { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' }
    ),
    fetchJsonWithTimeout<{
      titles?: Record<string, string>;
      mappings?: { imdb_id?: string | null; anidb_id?: number | null; themoviedb_id?: string | number | null };
      images?: Array<{ coverType?: string; url?: string }>;
      episodes?: Record<
        string,
        { episodeNumber?: number; airdate?: string; title?: Record<string, string> }
      >;
    }>(`https://api.ani.zip/mappings?mal_id=${malId}`, {}, 6000),
    fetchAnilistCharacters(malId),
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

  // Prefer Shikimori characters (Russian names + reliable rate limit), enriched with AniList official gender & aliases
  let characters: CatalogCharacter[] = Array.isArray(shikiRoles)
    ? mapShikimoriCharacters(shikiRoles, anilistChars)
    : [];

  if (characters.length === 0 && jikanChars?.data) {
    const sortedChars = [...jikanChars.data].sort(
      (a, b) => (a.role === 'Main' ? -1 : 1) - (b.role === 'Main' ? -1 : 1)
    );
    characters = sortedChars.slice(0, 20).map((entry) => {
      const parts = entry.character.name.split(',').map((s) => s.trim());
      const cleanName = parts.length === 2 ? `${parts[1]} ${parts[0]}` : entry.character.name;
      const alMeta = matchAnilistMeta(cleanName, anilistChars);
      return {
        id: `char-mal-${entry.character.mal_id}`,
        name: cleanName,
        role: entry.role === 'Main' ? 'Main' : 'Supporting',
        gender: alMeta?.gender,
        aliases: Array.from(new Set([cleanName, ...(alMeta?.aliases || [])])),
        avatar: entry.character.images?.jpg?.image_url || alMeta?.avatar,
      };
    });
  }

  if (characters.length === 0 && anilistChars.length > 0) {
    characters = anilistChars.slice(0, 20).map((al) => ({
      id: `char-al-${al.id}`,
      name: al.fullName,
      role: al.role,
      gender: al.gender,
      aliases: al.aliases,
      avatar: al.avatar,
    }));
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
    const [roles, anilistChars] = await Promise.all([
      fetchJsonWithTimeout<ShikimoriRoleRow[]>(
        `https://shikimori.io/api/animes/${shikiHit.id}/roles`,
        { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' }
      ),
      fetchAnilistCharacters(shikiHit.id),
    ]);
    if (Array.isArray(roles)) {
      characters = mapShikimoriCharacters(roles, anilistChars);
    } else if (anilistChars.length > 0) {
      characters = anilistChars.slice(0, 20).map((al) => ({
        id: `char-al-${al.id}`,
        name: al.fullName,
        role: al.role,
        gender: al.gender,
        aliases: al.aliases,
        avatar: al.avatar,
      }));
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
