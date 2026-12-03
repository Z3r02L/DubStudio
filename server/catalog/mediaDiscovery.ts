import type { OnlineVideoSource } from "./types.ts";
import {
  computeTitleSimilarity,
  fetchJsonWithTimeout,
  getCached,
  setCached,
} from "./shared.ts";
import {
  NON_EPISODE_CLIP_RE,
  NSFW_BLOCK_RE,
  OTHER_LANG_HARDSUB_RE,
  SOFTSUB_GROUP_RE,
  classifyAudioForAnime,
  classifyVideoSubtitles,
  hasForeignDubMarker,
  hasWrongSeasonMarker,
  probeMediaStreams,
  scoreEpisodeFilename,
  searchAnisubTvEpisode,
  searchJoySiteEpisodes,
  searchRutubeOriginalSubbedEpisodes,
  searchYummyKodikEpisodes,
} from "./videoProviders.ts";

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

  const cacheKey = `videos:orig:v9-anisub:${params.malId || ''}:${titleEn.toLowerCase()}:${titleRomaji.toLowerCase()}:${titleJa}:s${season}e${episode}:${isAnime ? 'a' : 'w'}`;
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

  // 0. PRIORITY SOURCE A0: AniSub.tv — Clean RAW H.264 MP4 without burned-in subtitles (original Japanese audio)
  if (isAnime || params.contentType === 'movie') {
    tasks.push(
      searchAnisubTvEpisode({
        titleEn,
        titleRomaji,
        titleRu,
        titleJa,
        season,
        episode,
        isAnime,
        isMovie: params.contentType === 'movie',
      }).then((anisub) => {
        if (!anisub || seenUrls.has(anisub.videoUrl)) return;
        seenUrls.add(anisub.videoUrl);
        const epSuffix = anisub.episodeTitle ? ` · ${anisub.episodeTitle}` : '';
        sources.push({
          id: `anisubtv-${anisub.slug}-e${episode}`,
          kind: anisub.kind,
          url: anisub.videoUrl,
          label: `Без субтитров (AniSub.tv) · Оригинал JP (${anisub.quality} ${anisub.kind.toUpperCase()}) · ${anisub.title}${epSuffix}`,
          source: 'AniSub.tv (Оригинал JP, без субт.)',
          exactMatch: true,
          quality: anisub.quality,
          audioLang: 'jp',
          subtitleMode: 'none',
          codec: anisub.kind === 'hls' ? 'HLS' : 'H.264',
          _rank: 6,
        });
      })
    );
  }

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

