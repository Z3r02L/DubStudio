import { gunzipSync } from 'zlib';
import type { CharacterSearchResult } from './types.ts';
import {
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  getCached,
  setCached,
} from './shared.ts';
import {
  ShikimoriRoleRow,
  fetchAnilistAnimeCharacters,
  normalizeCharNameKey,
  sanitizeHttpsUrl,
  searchAnilistCharactersByName,
} from './anilistCharacters.ts';

// --- AniDB (anidb.net) Character Enrichment & Multi-Source Character Search ---

const ANIDB_MIN_INTERVAL_MS = 2200;
let lastAnidbFetchAt = 0;

function decodeXmlEntities(raw: string): string {
  return (raw || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parse AniDB anime/character URL or explicit aid:/cid: token without ever fetching user URLs directly. */
export function parseAnidbUrlOrId(input: string): {
  anidbId?: number;
  characterId?: number;
  cleanQuery: string;
} {
  const trimmed = (input || '').trim();
  if (!trimmed) return { cleanQuery: '' };

  const animeUrlMatch =
    trimmed.match(/^https?:\/\/(?:www\.)?anidb\.net\/(?:anime\/|a)(\d{1,8})(?:[/?#].*)?$/i) ||
    trimmed.match(/^(?:anidb|aid)\s*[:#]\s*(\d{1,8})$/i);
  if (animeUrlMatch) {
    const id = Number(animeUrlMatch[1]);
    if (Number.isInteger(id) && id > 0) return { anidbId: id, cleanQuery: '' };
  }

  const charUrlMatch =
    trimmed.match(/^https?:\/\/(?:www\.)?anidb\.net\/(?:character\/|ch)(\d{1,8})(?:[/?#].*)?$/i) ||
    trimmed.match(/^cid\s*[:#]\s*(\d{1,8})$/i);
  if (charUrlMatch) {
    const id = Number(charUrlMatch[1]);
    if (Number.isInteger(id) && id > 0) return { characterId: id, cleanQuery: '' };
  }

  return { cleanQuery: trimmed };
}

/** Parse AniDB HTTP XML API `<characters>` block into normalized character entries. */
export function parseAnidbCharactersXml(
  xml: string,
  anidbAnimeId?: number
): CharacterSearchResult[] {
  if (!xml || xml.includes('<error')) return [];
  const blockMatch = xml.match(/<characters>([\s\S]*?)<\/characters>/i);
  if (!blockMatch) return [];

  const titleMatch = xml.match(/<title[^>]*type="main"[^>]*>([\s\S]*?)<\/title>/i);
  const animeTitle = titleMatch ? decodeXmlEntities(titleMatch[1]) : undefined;

  const results: CharacterSearchResult[] = [];
  const seenIds = new Set<string>();
  const charRe = /<character\b([^>]*)>([\s\S]*?)<\/character>/gi;

  for (const m of blockMatch[1].matchAll(charRe)) {
    const attrs = m[1] || '';
    const body = m[2] || '';
    const idMatch = attrs.match(/\bid="(\d+)"/i);
    if (!idMatch) continue;
    const cid = idMatch[1];
    if (seenIds.has(cid)) continue;
    seenIds.add(cid);

    const typeVal = (attrs.match(/\btype="([^"]*)"/i)?.[1] || '').toLowerCase();
    const name = decodeXmlEntities(body.match(/<name>([\s\S]*?)<\/name>/i)?.[1] || '');
    if (!name) continue;

    const genderRaw = (body.match(/<gender>([\s\S]*?)<\/gender>/i)?.[1] || '').trim().toLowerCase();
    const gender: 'male' | 'female' | 'neutral' | undefined =
      genderRaw === 'male'
        ? 'male'
        : genderRaw === 'female'
          ? 'female'
          : genderRaw && genderRaw !== 'unknown'
            ? 'neutral'
            : undefined;

    const picRaw = (body.match(/<picture>([\s\S]*?)<\/picture>/i)?.[1] || '').trim();
    const avatar =
      picRaw && /^[a-z0-9._-]+$/i.test(picRaw)
        ? `https://cdn-eu.anidb.net/images/main/${picRaw}`
        : undefined;

    const descRaw = body.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '';
    const cleanDesc = decodeXmlEntities(
      descRaw.replace(/https?:\/\/anidb\.net\/[^\s\]]+/gi, '').replace(/\[[^\]]+\]/g, '')
    );

    results.push({
      id: `char-anidb-${cid}`,
      name,
      role: typeVal.includes('main') ? 'Main' : 'Supporting',
      gender,
      aliases: [name],
      avatar,
      animeTitle,
      note: cleanDesc ? cleanDesc.slice(0, 120) : undefined,
      source: 'AniDB',
      anidbId: anidbAnimeId,
      anidbUrl: `https://anidb.net/character/${cid}`,
    });
  }

  results.sort((a, b) => (a.role === 'Main' ? 0 : 1) - (b.role === 'Main' ? 0 : 1));
  return results;
}

/**
 * Fetches anime characters directly from AniDB HTTP XML API when ANIDB_CLIENT is configured.
 * Strictly enforces AniDB's >=2.2s rate spacing and 24h response cache.
 */
export async function fetchAnidbAnimeCharacters(
  anidbId: number
): Promise<CharacterSearchResult[]> {
  if (!Number.isInteger(anidbId) || anidbId <= 0) return [];
  const cacheKey = `anidb:chars:v1:${anidbId}`;
  const cached = getCached<CharacterSearchResult[]>(cacheKey);
  if (cached) return cached;

  const client = (process.env.ANIDB_CLIENT || '').trim();
  const clientVer = (process.env.ANIDB_CLIENTVER || '1').trim();
  if (!client || !/^[a-z0-9_-]{3,32}$/i.test(client) || !/^\d{1,4}$/.test(clientVer)) {
    return [];
  }

  const waitMs = ANIDB_MIN_INTERVAL_MS - (Date.now() - lastAnidbFetchAt);
  if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  lastAnidbFetchAt = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `http://api.anidb.net:9001/httpapi?request=anime&client=${encodeURIComponent(
      client
    )}&clientver=${encodeURIComponent(clientVer)}&protover=1&aid=${anidbId}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': `${client}/${clientVer}`, 'Accept-Encoding': 'gzip' },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const buf = Buffer.from(await res.arrayBuffer());
    const xml =
      buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b
        ? gunzipSync(buf).toString('utf8')
        : buf.toString('utf8');
    const parsed = parseAnidbCharactersXml(xml, anidbId);
    setCached(cacheKey, parsed, 24 * 60 * 60 * 1000);
    return parsed;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveAnidbMappings(params: {
  malId?: number;
  anidbId?: number;
}): Promise<{
  anidbId?: number;
  malId?: number;
  titleEn?: string;
  titleRu?: string;
} | null> {
  const key = params.anidbId
    ? `anizip:anidb:${params.anidbId}`
    : params.malId
      ? `anizip:mal:${params.malId}`
      : '';
  if (!key) return null;
  const cached = getCached<{
    anidbId?: number;
    malId?: number;
    titleEn?: string;
    titleRu?: string;
  } | null>(key);
  if (cached !== null) return cached;

  const qs = params.anidbId ? `anidb_id=${params.anidbId}` : `mal_id=${params.malId}`;
  const data = await fetchJsonWithTimeout<{
    titles?: Record<string, string>;
    mappings?: { anidb_id?: number | null; mal_id?: number | null };
  }>(`https://api.ani.zip/mappings?${qs}`, {}, 5500);

  if (!data?.mappings) {
    setCached(key, null, 15 * 60 * 1000);
    return null;
  }
  const result = {
    anidbId: Number(data.mappings.anidb_id) || params.anidbId,
    malId: Number(data.mappings.mal_id) || params.malId,
    titleEn: data.titles?.en || data.titles?.['x-jat'],
    titleRu: data.titles?.ru,
  };
  setCached(key, result, 60 * 60 * 1000);
  return result;
}

async function fetchShikimoriCharactersByName(query: string): Promise<CharacterSearchResult[]> {
  const rows = await fetchJsonWithTimeout<
    Array<{
      id: number;
      name: string;
      russian?: string;
      image?: { preview?: string; original?: string };
    }>
  >(
    `https://shikimori.io/api/characters/search?search=${encodeURIComponent(query)}`,
    { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' },
    5500
  );
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 12).map((row) => {
    const imgPath = row.image?.preview || row.image?.original;
    const avatar =
      imgPath && !imgPath.includes('missing_')
        ? sanitizeHttpsUrl(`https://shikimori.io${imgPath}`)
        : undefined;
    const aliases = Array.from(
      new Set([row.name, row.russian || ''].map((s) => s.trim()).filter((s) => s.length >= 2))
    );
    return {
      id: `char-shiki-${row.id}`,
      name: (row.russian || row.name || '').trim(),
      role: 'Supporting',
      aliases,
      avatar,
      source: 'Shikimori · AniDB',
      anidbUrl: `https://anidb.net/perl-bin/animedb.pl?show=characterlist&adb.search=${encodeURIComponent(
        row.name || row.russian || ''
      )}&do.search=1`,
    };
  });
}

async function fetchAnimeCastForCharacterSearch(params: {
  malId?: number;
  anidbId?: number;
  animeTitle?: string;
}): Promise<CharacterSearchResult[]> {
  const [anidbChars, shikiRoles, anilistData] = await Promise.all([
    params.anidbId ? fetchAnidbAnimeCharacters(params.anidbId) : Promise.resolve([]),
    params.malId
      ? fetchJsonWithTimeout<ShikimoriRoleRow[]>(
          `https://shikimori.io/api/animes/${params.malId}/roles`,
          { 'User-Agent': 'DubDeskStudio/1.0 (dubbing-workstation)' }
        )
      : Promise.resolve(null),
    params.malId
      ? fetchAnilistAnimeCharacters(params.malId)
      : Promise.resolve({ animeTitle: undefined as string | undefined, characters: [] }),
  ]);

  const animeTitle = params.animeTitle || anilistData.animeTitle || anidbChars[0]?.animeTitle;
  const merged: CharacterSearchResult[] = [...anidbChars];

  const findMatch = (names: string[]): CharacterSearchResult | undefined => {
    for (const existing of merged) {
      const exNames = [existing.name, ...(existing.aliases || [])];
      for (const n of names) {
        if (!n) continue;
        const kn = normalizeCharNameKey(n);
        if (exNames.some((e) => normalizeCharNameKey(e) === kn || computeTitleSimilarity(e, n) >= 0.85)) {
          return existing;
        }
      }
    }
    return undefined;
  };

  for (const al of anilistData.characters) {
    const existing = findMatch(al.aliases);
    if (existing) {
      existing.gender = existing.gender || al.gender;
      existing.aliases = Array.from(new Set([...(existing.aliases || []), ...al.aliases]));
      existing.avatar = existing.avatar || al.avatar;
      continue;
    }
    merged.push({
      id: `char-al-${al.id}`,
      name: al.fullName,
      role: al.role,
      gender: al.gender,
      aliases: al.aliases,
      avatar: al.avatar,
      animeTitle,
      source: params.anidbId ? `AniDB #${params.anidbId}` : 'AniList',
      anidbId: params.anidbId,
      anidbUrl: params.anidbId
        ? `https://anidb.net/anime/${params.anidbId}`
        : `https://anidb.net/perl-bin/animedb.pl?show=characterlist&adb.search=${encodeURIComponent(
            al.fullName
          )}&do.search=1`,
    });
  }

  if (Array.isArray(shikiRoles)) {
    for (const r of shikiRoles.filter((x) => x.character?.id).slice(0, 25)) {
      const ch = r.character!;
      const imgPath = ch.image?.preview || ch.image?.original;
      const avatar =
        imgPath && !imgPath.includes('missing_')
          ? sanitizeHttpsUrl(`https://shikimori.io${imgPath}`)
          : undefined;
      const ruName = (ch.russian || '').trim();
      const enName = (ch.name || '').trim();
      const existing = findMatch([enName, ruName]);
      if (existing) {
        if (ruName) {
          existing.aliases = Array.from(
            new Set([existing.name, enName, ruName, ...(existing.aliases || [])].filter(Boolean))
          );
          existing.name = ruName;
        }
        existing.avatar = existing.avatar || avatar;
        continue;
      }
      merged.push({
        id: `char-shiki-${ch.id}`,
        name: ruName || enName,
        role: r.roles?.includes('Main') ? 'Main' : 'Supporting',
        aliases: Array.from(new Set([enName, ruName].filter((s) => s.length >= 2))),
        avatar,
        animeTitle,
        source: params.anidbId ? `AniDB #${params.anidbId}` : 'Shikimori',
        anidbId: params.anidbId,
        anidbUrl: params.anidbId ? `https://anidb.net/anime/${params.anidbId}` : undefined,
      });
    }
  }

  merged.sort((a, b) => (a.role === 'Main' ? 0 : 1) - (b.role === 'Main' ? 0 : 1));
  return merged.slice(0, 25);
}

/**
 * Search characters via AniDB (direct XML API + AniDB anime ID/URL mapping via api.ani.zip)
 * combined with Russian/English Shikimori & AniList character search.
 */
export async function searchOnlineCharacters(params: {
  query?: string;
  malId?: number;
  anidbId?: number;
}): Promise<{
  characters: CharacterSearchResult[];
  resolvedAnidbId?: number;
  anidbSearchUrl: string;
}> {
  const rawQuery = (params.query || '').trim().slice(0, 120);
  const parsed = parseAnidbUrlOrId(rawQuery);
  const cleanQuery = parsed.cleanQuery;
  let resolvedAnidbId = params.anidbId || parsed.anidbId;
  let resolvedMalId = params.malId;
  let mappedTitle: string | undefined;

  if (resolvedAnidbId && !resolvedMalId) {
    const mapped = await resolveAnidbMappings({ anidbId: resolvedAnidbId });
    if (mapped) {
      resolvedMalId = mapped.malId;
      mappedTitle = mapped.titleRu || mapped.titleEn;
    }
  } else if (resolvedMalId && !resolvedAnidbId) {
    const mapped = await resolveAnidbMappings({ malId: resolvedMalId });
    if (mapped?.anidbId) {
      resolvedAnidbId = mapped.anidbId;
      mappedTitle = mapped.titleRu || mapped.titleEn;
    }
  }

  const anidbSearchUrl = parsed.characterId
    ? `https://anidb.net/character/${parsed.characterId}`
    : resolvedAnidbId && !cleanQuery
      ? `https://anidb.net/anime/${resolvedAnidbId}`
      : cleanQuery
        ? `https://anidb.net/perl-bin/animedb.pl?show=characterlist&adb.search=${encodeURIComponent(
            cleanQuery
          )}&do.search=1`
        : 'https://anidb.net/character';

  const cacheKey = `char-search:v1:${resolvedAnidbId || ''}:${resolvedMalId || ''}:${cleanQuery.toLowerCase()}`;
  const cached = getCached<{
    characters: CharacterSearchResult[];
    resolvedAnidbId?: number;
    anidbSearchUrl: string;
  }>(cacheKey);
  if (cached) return cached;

  if (!cleanQuery && (resolvedAnidbId || resolvedMalId)) {
    const cast = await fetchAnimeCastForCharacterSearch({
      malId: resolvedMalId,
      anidbId: resolvedAnidbId,
      animeTitle: mappedTitle,
    });
    const out = { characters: cast, resolvedAnidbId, anidbSearchUrl };
    setCached(cacheKey, out, 15 * 60 * 1000);
    return out;
  }

  if (cleanQuery.length < 2) {
    return { characters: [], resolvedAnidbId, anidbSearchUrl };
  }

  const [shikiChars, initialAnilistChars, animeCast] = await Promise.all([
    fetchShikimoriCharactersByName(cleanQuery),
    searchAnilistCharactersByName(cleanQuery),
    resolvedAnidbId || resolvedMalId
      ? fetchAnimeCastForCharacterSearch({
          malId: resolvedMalId,
          anidbId: resolvedAnidbId,
          animeTitle: mappedTitle,
        })
      : Promise.resolve([]),
  ]);

  let anilistChars = initialAnilistChars;
  if (anilistChars.length === 0 && shikiChars.length > 0) {
    const latinAlias = shikiChars[0].aliases?.find((a) => /^[a-z0-9 .,'’-]{2,}$/i.test(a));
    if (latinAlias) {
      anilistChars = await searchAnilistCharactersByName(latinAlias);
    }
  }

  const combined: CharacterSearchResult[] = [];
  const qLower = cleanQuery.toLowerCase();

  for (const ch of animeCast) {
    const hay = [ch.name, ...(ch.aliases || [])].join(' ').toLowerCase();
    if (hay.includes(qLower) || computeTitleSimilarity(cleanQuery, hay) >= 0.4) {
      combined.push(ch);
    }
  }

  const mergeIntoCombined = (cand: CharacterSearchResult, preferRuName = false) => {
    const candNames = [cand.name, ...(cand.aliases || [])];
    const dup = combined.find((ex) => {
      const exNames = [ex.name, ...(ex.aliases || [])];
      return candNames.some((cn) =>
        exNames.some((en) => normalizeCharNameKey(cn) === normalizeCharNameKey(en))
      );
    });
    if (dup) {
      if (preferRuName && /[а-яё]/i.test(cand.name) && !/[а-яё]/i.test(dup.name)) {
        dup.aliases = Array.from(new Set([dup.name, ...(dup.aliases || []), ...candNames]));
        dup.name = cand.name;
      } else {
        dup.aliases = Array.from(new Set([...(dup.aliases || []), ...candNames]));
      }
      dup.gender = dup.gender || cand.gender;
      dup.avatar = dup.avatar || cand.avatar;
      dup.animeTitle = dup.animeTitle || cand.animeTitle;
      dup.note = dup.note || cand.note;
      dup.anidbId = dup.anidbId || cand.anidbId;
      if (cand.source === 'AniDB') dup.source = 'AniDB';
      return;
    }
    combined.push(cand);
  };

  for (const c of anilistChars) mergeIntoCombined(c, false);
  for (const c of shikiChars) mergeIntoCombined(c, true);

  const out = {
    characters: combined.slice(0, 24),
    resolvedAnidbId,
    anidbSearchUrl,
  };
  setCached(cacheKey, out, 10 * 60 * 1000);
  return out;
}
