import type { CatalogItem } from "./types.ts";
import {
  KNOWN_MAL_TO_IMDB,
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  getCached,
  resolveAnilibriaPoster,
  searchAnilibriaReleases,
  setCached,
} from "./shared.ts";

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

    // 3b. Old YummyAnime (old.yummyani.me / api.yani.tv) for Russian anime search with MAL IDs
    if (q.length >= 2) {
      promises.push(
        (async () => {
          const res = await fetchJsonWithTimeout<{
            response?: Array<{
              anime_id?: number;
              title?: string;
              year?: number;
              type?: { shortname?: string };
              poster?: { medium?: string; big?: string };
              rating?: { average?: number };
              description?: string;
              remote_ids?: { myanimelist_id?: number | null };
            }>;
          }>(`https://api.yani.tv/search?q=${encodeURIComponent(q)}&limit=10`, {}, 5500);

          for (const a of (res?.response || []).slice(0, 10)) {
            const malId = Number(a.remote_ids?.myanimelist_id || 0);
            const titleRu = (a.title || '').trim();
            if (!malId || !titleRu) continue;
            const key = `mal:${malId}`;
            const rawPoster = a.poster?.big || a.poster?.medium;
            const poster = rawPoster
              ? rawPoster.startsWith('//')
                ? `https:${rawPoster}`
                : rawPoster.startsWith('http')
                  ? rawPoster
                  : undefined
              : undefined;
            const existing = items.find((i) => i.id === key);
            if (existing) {
              if (!existing.titleRu) existing.titleRu = titleRu;
              if (!existing.poster && poster) existing.poster = poster;
              continue;
            }
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            const known = KNOWN_MAL_TO_IMDB[malId];
            items.push({
              id: key,
              malId,
              imdbId: known?.imdbId,
              titleEn: known?.titleEn || titleRu,
              titleRu,
              type: (a.type?.shortname || '').toLowerCase().includes('фильм') ? 'movie' : 'anime',
              year: a.year || undefined,
              poster,
              score: a.rating?.average ? a.rating.average.toFixed(1) : undefined,
              synopsis: a.description || undefined,
            });
          }
        })()
      );
    }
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
