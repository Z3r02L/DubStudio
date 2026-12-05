import type { CatalogCharacter, CharacterSearchResult } from "./types.ts";
import { getCached, setCached } from "./shared.ts";

// --- Shared AniList GraphQL & Shikimori Character Enrichment ---

export interface AnilistCharacterMeta {
  id: number;
  fullName: string;
  nativeName?: string;
  aliases: string[];
  role: 'Main' | 'Supporting';
  gender?: 'male' | 'female' | 'neutral';
  avatar?: string;
  animeTitle?: string;
}

export interface ShikimoriRoleRow {
  roles?: string[];
  character?: {
    id: number;
    name: string;
    russian?: string;
    image?: { preview?: string; original?: string };
  } | null;
}

export function sanitizeHttpsUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeCharNameKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[,.'’"`()[\]-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildNameTokens(name: string): string[] {
  return normalizeCharNameKey(name)
    .split(' ')
    .filter((w) => w.length >= 2);
}

function parseAnilistGender(raw?: string | null): 'male' | 'female' | 'neutral' | undefined {
  const g = (raw || '').toLowerCase();
  if (g === 'male') return 'male';
  if (g === 'female') return 'female';
  return g ? 'neutral' : undefined;
}

function buildAnilistAliases(
  fullName: string,
  native?: string,
  alternative?: string[]
): string[] {
  return Array.from(
    new Set(
      [fullName, native || '', ...(alternative || [])]
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    )
  );
}

async function postAnilistGraphql<T>(
  query: string,
  variables: Record<string, unknown>,
  timeoutMs = 5500
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'DubDeskStudio/1.0',
      },
      body: JSON.stringify({ query, variables }),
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

export async function fetchAnilistAnimeCharacters(
  malId: number
): Promise<{ animeTitle?: string; characters: AnilistCharacterMeta[] }> {
  if (!Number.isInteger(malId) || malId <= 0) return { characters: [] };
  const cacheKey = `anilist:chars:v2:${malId}`;
  const cached = getCached<{ animeTitle?: string; characters: AnilistCharacterMeta[] }>(cacheKey);
  if (cached) return cached;

  const json = await postAnilistGraphql<{
    data?: {
      Media?: {
        title?: { english?: string; romaji?: string };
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
  }>(
    `query($idMal: Int) {
      Media(idMal: $idMal, type: ANIME) {
        title { english romaji }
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
    { idMal: malId }
  );

  const animeTitle =
    json?.data?.Media?.title?.english || json?.data?.Media?.title?.romaji || undefined;
  const edges = json?.data?.Media?.characters?.edges || [];
  const characters: AnilistCharacterMeta[] = [];

  for (const edge of edges) {
    const node = edge.node;
    const fullName = (node?.name?.full || '').trim();
    if (!node?.id || !fullName) continue;
    characters.push({
      id: node.id,
      fullName,
      nativeName: node.name?.native || undefined,
      aliases: buildAnilistAliases(fullName, node.name?.native, node.name?.alternative),
      role: edge.role === 'MAIN' ? 'Main' : 'Supporting',
      gender: parseAnilistGender(node.gender),
      avatar: sanitizeHttpsUrl(node.image?.medium),
      animeTitle,
    });
  }

  const result = { animeTitle, characters };
  setCached(cacheKey, result, 60 * 60 * 1000);
  return result;
}

export async function searchAnilistCharactersByName(
  query: string
): Promise<CharacterSearchResult[]> {
  const json = await postAnilistGraphql<{
    data?: {
      Page?: {
        characters?: Array<{
          id?: number;
          name?: { full?: string; native?: string; alternative?: string[] };
          gender?: string | null;
          image?: { medium?: string };
          media?: { nodes?: Array<{ idMal?: number; title?: { romaji?: string; english?: string } }> };
        }>;
      };
    };
  }>(
    `query($search: String) {
      Page(perPage: 12) {
        characters(search: $search, sort: FAVOURITES_DESC) {
          id
          name { full native alternative }
          gender
          image { medium }
          media(perPage: 1, sort: POPULARITY_DESC, type: ANIME) {
            nodes { idMal title { romaji english } }
          }
        }
      }
    }`,
    { search: query }
  );

  const out: CharacterSearchResult[] = [];
  for (const node of json?.data?.Page?.characters || []) {
    const fullName = (node.name?.full || '').trim();
    if (!node.id || !fullName) continue;
    const media = node.media?.nodes?.[0];
    out.push({
      id: `char-al-${node.id}`,
      name: fullName,
      role: 'Supporting',
      gender: parseAnilistGender(node.gender),
      aliases: buildAnilistAliases(fullName, node.name?.native, node.name?.alternative),
      avatar: sanitizeHttpsUrl(node.image?.medium),
      animeTitle: media?.title?.english || media?.title?.romaji || undefined,
      source: 'AniList · AniDB',
      anidbUrl: `https://anidb.net/perl-bin/animedb.pl?show=characterlist&adb.search=${encodeURIComponent(
        fullName
      )}&do.search=1`,
    });
  }
  return out;
}

export function matchAnilistMeta(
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
      if (
        score > bestScore &&
        (hits >= 2 || (hits === 1 && targetTokens.length === 1 && aliasTokens.length === 1))
      ) {
        bestScore = score;
        best = cand;
      }
    }
  }
  return bestScore >= 0.6 ? best : undefined;
}

export function mapShikimoriCharacters(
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
      avatar:
        imgPath && !imgPath.includes('missing_')
          ? sanitizeHttpsUrl(`https://shikimori.io${imgPath}`)
          : alMeta?.avatar,
    });
    if (characters.length >= 20) break;
  }

  return characters;
}
