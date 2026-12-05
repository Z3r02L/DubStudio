import type { OnlineVideoSource } from "../types.ts";
import { computeTitleSimilarity, fetchJsonWithTimeout } from "../shared.ts";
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
} from "./mediaClassifier.ts";

export type RankedVideoSource = OnlineVideoSource & { _rank: number };

interface IaDoc {
  identifier: string;
  title?: string;
  language?: string | string[];
}

interface IaFile {
  name: string;
  format?: string;
  length?: string;
  size?: string;
}

/**
 * Searches Internet Archive for clean RAW, softsub-MKV, and derivative MP4 episode files,
 * excluding YouTube/Twitch mirrors and probing top candidates with ffprobe.
 */
export async function searchInternetArchiveEpisodes(params: {
  coreTerms: string[];
  cleanJa: string;
  season: number;
  episode: number;
  isAnime: boolean;
}): Promise<RankedVideoSource[]> {
  const { coreTerms, cleanJa, season, episode, isAnime } = params;
  if (coreTerms.length === 0 && cleanJa.length < 2) return [];

  const titleExpr = coreTerms.slice(0, 3).map((t) => `title:"${t}"`).join(' OR ');
  const padded = String(episode).padStart(2, '0');
  const noYtFilter = 'AND NOT identifier:youtube-* AND NOT identifier:twitch-*';

  const iaQueries: string[] = [];
  if (titleExpr) {
    iaQueries.push(
      `mediatype:movies ${noYtFilter} AND (${titleExpr}) AND (title:"${padded}" OR title:"${episode}" OR title:"E${padded}" OR title:"S0${season}E${padded}" OR title:"Episode ${episode}")`
    );
    if (isAnime) {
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

  if (isAnime && cleanJa.length >= 2) {
    iaQueries.push(`mediatype:movies ${noYtFilter} AND (title:"${cleanJa}" OR "${cleanJa}")`);
  }

  const searchResponses = await Promise.all(
    iaQueries.map((q) =>
      fetchJsonWithTimeout<{ response?: { docs?: IaDoc[] } }>(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
          q
        )}&fl[]=identifier,title,language&sort[]=downloads+desc&rows=12&output=json`,
        {},
        6000
      )
    )
  );

  const docMap = new Map<string, IaDoc>();
  for (const res of searchResponses) {
    for (const doc of res?.response?.docs || []) {
      if (!doc.identifier || docMap.has(doc.identifier)) continue;
      if (/^(youtube|yt|twitch)[-_]/i.test(doc.identifier)) continue;

      const docTitle = `${doc.title || ''} ${doc.identifier}`;
      if (NSFW_BLOCK_RE.test(docTitle) || NON_EPISODE_CLIP_RE.test(docTitle)) continue;
      if (hasWrongSeasonMarker(docTitle, season)) continue;

      const isPotentiallySoftsubPack = SOFTSUB_GROUP_RE.test(docTitle) || /\bmkv\b/i.test(docTitle);
      if (!isPotentiallySoftsubPack && OTHER_LANG_HARDSUB_RE.test(docTitle)) continue;
      if (isAnime && !isPotentiallySoftsubPack && hasForeignDubMarker(docTitle)) continue;

      const matchesJa = Boolean(cleanJa && (doc.title || '').includes(cleanJa));
      const maxSim = matchesJa
        ? 0.9
        : Math.max(0, ...coreTerms.map((t) => computeTitleSimilarity(t, doc.title || doc.identifier)));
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
      const meta = await fetchJsonWithTimeout<{ result?: IaFile[] }>(
        `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`,
        {},
        5500
      );
      return { doc, docEpScore, files: meta?.result || [] };
    })
  );

  interface FileCandidate {
    doc: IaDoc;
    file: IaFile;
    url: string;
    isMkv: boolean;
    isCleanIaDerivativeOfMkv: boolean;
    preTierRank: number;
    fileQualityScore: number;
  }

  const candidates: FileCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const { doc, docEpScore, files } of metaResults) {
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
        const containerBonus = isCleanIaDerivativeOfMkv ? 28 : isMkv ? 14 : isIaDeriv ? 12 : 20;
        const fileQualityScore = effectiveEpScore + (isHevc ? -40 : containerBonus);
        return { f, isMkv, isCleanIaDerivativeOfMkv, effectiveEpScore, subCheck, fileQualityScore };
      })
      .filter((x) => x.effectiveEpScore >= 70 && x.subCheck.allowed)
      .sort(
        (a, b) => a.subCheck.tierRank - b.subCheck.tierRank || b.fileQualityScore - a.fileQualityScore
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

  const topCandidates = candidates
    .sort((a, b) => a.preTierRank - b.preTierRank || b.fileQualityScore - a.fileQualityScore)
    .slice(0, 10);

  const probed = await Promise.all(
    topCandidates.map(async (c) => ({
      ...c,
      probe: await probeMediaStreams(c.url),
    }))
  );

  const out: RankedVideoSource[] = [];
  for (const item of probed) {
    if (item.probe && !item.probe.hasPlayableVideo) continue;
    if (item.isMkv && (!item.probe || !item.probe.isBrowserH264 || !item.probe.isBrowserAudio)) {
      continue;
    }

    const subVerdict = classifyVideoSubtitles(item.probe, item.file.name, item.doc.title || '', {
      isMkvSoftsub: item.isMkv,
      isCleanIaDerivativeOfMkv: item.isCleanIaDerivativeOfMkv,
    });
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

    out.push({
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

  return out;
}
