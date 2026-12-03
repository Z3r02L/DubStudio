import type { OnlineAudioTrack } from "./types.ts";
import {
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  getCached,
  setCached,
} from "./shared.ts";
import {
  NON_EPISODE_CLIP_RE,
  NSFW_BLOCK_RE,
  scoreEpisodeFilename,
} from "./videoProviders.ts";
import { searchOnlineVideos } from "./mediaDiscovery.ts";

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
