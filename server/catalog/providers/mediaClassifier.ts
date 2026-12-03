import { spawn } from "child_process";
import { getCached, setCached } from "../shared.ts";

// --- Strict Original-Audio Online Video Classifiers & ffprobe Stream Inspector ---

export const NSFW_BLOCK_RE =
  /\b(hentai|porn|nsfw|xxx|futa|sweetie\s*fox|jav|ecchi|uncensored|18\+|nude|sex|rule34|boobs)\b/i;

export const NON_EPISODE_CLIP_RE =
  /\b(trailer|pv|amv|ost|soundtrack|opening|ending|op\s*\d*|ed\s*\d*|review|reaction|teaser|shorts|tiktok|edit|podcast|music\s*video|cover|parody|abridged|recap|explained|mad|gameplay|game\s*play|video\s*game|playthrough|walkthrough|let'?s\s*play|compilation|colossal\s*cut|pre-?release|bgm|yay[ıi]n\s*tekrar[ıi]|tv\s*drama|j-?drama|dorama|live\s*action|the\s*stage|stage\s*play|musical|watch\s*party|youtube)\b/i;

// Subtitle language & RAW/clean classifiers (strict 3-tier priority: 1=none, 2=ru, 3=en; other hardsubs rejected)
export const RAW_NO_SUB_RE =
  /(?<!erai[-\s])\b(raw|raws)\b|\b(ohys[-\s]?raws|leopard[-\s]?raws|nc[-\s]?raws|varyg|no\s*subs?|without\s*subs?|clean\s*video|bdrip|blu-?ray)\b|без\s*субтитр/i;

export const SOFTSUB_GROUP_RE =
  /\b(subsplease|erai[-\s]?raws|toonshub|judas|asw|ember|horriblesubs|varyg|msubs|multi[-\s]?sub|dual[-\s]?audio|web-?dl|bdrip|cr\b)\b/i;

export const RUS_SUB_RE =
  /\b(rus\s*sub|ru\s*sub|sub\s*rus?|russian\s*sub)\b|rus\s*суб|рус\.?\s*суб|русские\s*субтитр|субтитры\s*рус|с\s*русскими\s*субтитр|суб\s*рус/i;

export const ENG_SUB_RE =
  /\b(eng\s*sub|en\s*sub|english\s*sub|sub\s*eng|subbed|subsplease|erai[-\s]?raws|horriblesubs|crunchyroll|fansub|subtitles?)\b|(?:[\[(_\-\s]sub[\])_\-\s.]|\bsub$)/i;

export const OTHER_LANG_HARDSUB_RE =
  /\b(viet\s*sub|vietsub|sub\s*indo|subindo|legendado|sub\s*esp|sub\s*español|sub\s*espanol|sub\s*fr|vostfr|ger\s*sub|sub\s*ita|arab\s*sub|türkçe|turkish|bölüm|tập|tap\s*\d+)\b/i;

// Non-original dub markers (excluded when searching for original Japanese audio anime)
const FOREIGN_DUB_RE =
  /(?:[.\-_ \[(](?:cast|lat|latino|castellano|spa|esp|por|ptbr|pt-br|dublado|dubbed|dub|vf|vff|fr|ger|deu|ita|hin|hindi|tamil|telugu|bengali|rus|ru|anilibria|anidub|shiza|studioband|eng\s*dub|english\s*dub|español|espanol|portugues|português)[.\-_ \])]|(?:^|\b)(?:dublado|dubbed|latino|castellano|español|hindi\s*dub|tamil\s*dub|english\s*dub|rus\s*dub|anilibria|anidub)(?:\b|$)|озвучк|дубляж|анилибри|анимаунт)/i;

// Pre-compiled global versions avoid re-compiling regexes inside hot filtering loops
const RUS_SUB_RE_GLOBAL = new RegExp(RUS_SUB_RE.source, 'gi');
const ENG_SUB_RE_GLOBAL = new RegExp(ENG_SUB_RE.source, 'gi');

const NON_JP_DUB_LANGS = new Set([
  'eng', 'en', 'spa', 'es', 'por', 'pt', 'rus', 'ru', 'fra', 'fr', 'deu', 'de',
  'ita', 'it', 'hin', 'hi', 'tur', 'tr', 'tam', 'tel', 'ben',
]);

const FOREIGN_SUB_LANGS = new Set([
  'spa', 'es', 'por', 'pt', 'vie', 'vi', 'ind', 'id', 'fra', 'fr', 'deu', 'de',
  'ita', 'it', 'ara', 'ar', 'tur', 'tr', 'chi', 'zho', 'kor', 'pol', 'pl', 'tha',
]);

export function hasForeignDubMarker(text: string): boolean {
  // Strip explicit RU/EN subtitle markers and softsub dual-audio tags before checking for dub tags
  const withoutSubMarkers = (text || '')
    .replace(RUS_SUB_RE_GLOBAL, ' ')
    .replace(ENG_SUB_RE_GLOBAL, ' ')
    .replace(/\bdual[-\s]?audio\b/gi, ' ');
  return FOREIGN_DUB_RE.test(withoutSubMarkers);
}

export function hasWrongSeasonMarker(text: string, expectedSeason: number): boolean {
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
  const match =
    lower.match(/\b(?:s|season|temporada|sezon)\s*0?(\d+)\b/i) ||
    lower.match(/\b(\d+)\s*сезон\b/i);
  if (match && Number(match[1]) !== expectedSeason) return true;
  return false;
}

export function scoreEpisodeFilename(filename: string, episode: number): number {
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
  if (
    /\b0?\d+\s*[-–—]\s*0?\d+\b/.test(cleaned) &&
    !new RegExp(`e0?${episode}(?!\\d)`).test(cleaned)
  ) {
    return 0;
  }

  // Exact explicit episode marker: S01E02, E02, Ep 2, Episode_02, 1x02, 第2話, 02話, #02, Серия 2
  const explicitRe = new RegExp(
    `(?:s\\d{1,2}[._\\-\\s]*e0?${episode}(?!\\d)|\\d+x0?${episode}(?!\\d)|(?<![a-z0-9])e0?${episode}(?!\\d)|\\bep\\.?[\\s._\\-]*0?${episode}(?!\\d)|\\bepisode[\\s._\\-]*0?${episode}(?!\\d)|\\bt[aậ]p[\\s._\\-]*0?${episode}(?!\\d)|серия[\\s._\\-]*0?${episode}(?!\\d)|第\\s*0?${episode}\\s*話|(?<!\\d)0?${episode}\\s*話|#0?${episode}(?!\\d))`
  );
  if (explicitRe.test(cleaned)) {
    return 100;
  }

  // If the filename explicitly declares a DIFFERENT episode number, reject immediately
  const anyExplicitEpRe =
    /(?:s\d{1,2}[\s._\-]*e(\d{1,3})|\d+x(\d{1,3})|\bep\.?[\s._\-]*(\d{1,3})|\bepisode[\s._\-]*(\d{1,3})|серия[\s._\-]*(\d{1,3})|第\s*(\d{1,3})\s*話)/gi;
  for (const m of cleaned.matchAll(anyExplicitEpRe)) {
    const foundNum = Number(m[1] || m[2] || m[3] || m[4] || m[5] || m[6]);
    if (Number.isFinite(foundNum) && foundNum !== episode) {
      return 0;
    }
  }

  // Delimiter-bounded episode number: "Frieren-02.mp4", "Frieren_2.mkv", "02 - Chainsaw Man.mp4", "[02]"
  const withoutSeason = cleaned.replace(
    /(?:^|[\s._\-\[(])(?:s|season|sezon|part)[\s._\-]*0?\d+(?=$|[\s._\-\])])/gi,
    ' '
  );
  const padded = String(episode).padStart(2, '0');
  const delimRe = new RegExp(
    `(?:^|[\\s_\\-\\[(])(?:${padded}|${episode})(?:[\\s_\\-\\])\\.]|$)`
  );
  if (delimRe.test(withoutSeason)) {
    return 80;
  }

  return 0;
}

export interface MediaProbeInfo {
  videoCodecs: string[];
  audioCodecs: string[];
  audioLangs: string[];
  subtitleLangs: string[];
  hasPlayableVideo: boolean;
  isBrowserH264: boolean;
  isBrowserAudio: boolean;
}

export async function probeMediaStreams(url: string): Promise<MediaProbeInfo | null> {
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
          .filter(
            (s) =>
              s.codec_type === 'video' &&
              s.codec_name &&
              s.codec_name !== 'mjpeg' &&
              s.codec_name !== 'png'
          )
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
          isBrowserH264: videoCodecs.some(
            (c) => c === 'h264' || c === 'vp9' || c === 'vp8' || c === 'av1'
          ),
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

export function classifyAudioForAnime(
  probe: MediaProbeInfo | null,
  filename: string,
  docTitle: string,
  docLang?: string | string[]
): {
  allowed: boolean;
  audioLang: 'jp' | 'en' | 'dual' | 'original' | 'unknown';
  scoreBonus: number;
  badge: string;
} {
  const combined = `${filename} ${docTitle}`.toLowerCase();
  const docLangStr = Array.isArray(docLang)
    ? docLang.join(' ').toLowerCase()
    : (docLang || '').toLowerCase();
  const isExplicitRuSub = RUS_SUB_RE.test(combined);
  const isExplicitEnSub = ENG_SUB_RE.test(combined);
  const isMkvOrSoftsub =
    filename.toLowerCase().endsWith('.mkv') || SOFTSUB_GROUP_RE.test(combined);

  const audioLangs = probe?.audioLangs || [];
  const hasJpn = audioLangs.some(
    (l) => l === 'jpn' || l === 'ja' || l === 'jap' || l === 'japanese'
  );
  const firstLang = audioLangs[0] || '';

  if (audioLangs.length > 0) {
    if (firstLang === 'jpn' || firstLang === 'ja' || firstLang === 'jap') {
      return {
        allowed: true,
        audioLang: 'jp',
        scoreBonus: 5,
        badge: 'Оригинал JP',
      };
    }

    if (!hasJpn && NON_JP_DUB_LANGS.has(firstLang)) {
      return { allowed: false, audioLang: 'unknown', scoreBonus: -999, badge: '' };
    }

    // Dual audio where track 0 is non-JP: browser <video> plays track 0, so reject
    if (hasJpn && NON_JP_DUB_LANGS.has(firstLang)) {
      return { allowed: false, audioLang: 'dual', scoreBonus: -999, badge: '' };
    }
  }

  if (hasForeignDubMarker(filename) || hasForeignDubMarker(docTitle)) {
    return { allowed: false, audioLang: 'unknown', scoreBonus: -999, badge: '' };
  }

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

export function classifyVideoSubtitles(
  probe: MediaProbeInfo | null,
  filename: string,
  docTitle: string,
  opts: { isMkvSoftsub?: boolean; isCleanIaDerivativeOfMkv?: boolean } = {}
): { allowed: boolean; mode: 'none' | 'ru' | 'en'; tierRank: number; labelTag: string } {
  const combined = `${filename} ${docTitle}`;
  const lowerName = filename.toLowerCase();
  const isMkv = opts.isMkvSoftsub || lowerName.endsWith('.mkv');

  if (!isMkv && !opts.isCleanIaDerivativeOfMkv && OTHER_LANG_HARDSUB_RE.test(combined)) {
    return { allowed: false, mode: 'none', tierRank: 999, labelTag: '' };
  }

  const subLangs = probe?.subtitleLangs || [];

  // Matroska softsubs and Archive.org `.ia.mp4` derivatives of MKV have clean video frames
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

  const hasRuSubStream = subLangs.some((l) => l === 'rus' || l === 'ru');
  const hasEnSubStream = subLangs.some((l) => l === 'eng' || l === 'en');
  const hasOnlyForeignSubStream =
    subLangs.length > 0 &&
    !hasRuSubStream &&
    !hasEnSubStream &&
    subLangs.every((l) => FOREIGN_SUB_LANGS.has(l));

  if (hasOnlyForeignSubStream) {
    return { allowed: false, mode: 'none', tierRank: 999, labelTag: '' };
  }

  const isExplicitRaw = RAW_NO_SUB_RE.test(combined);
  const isRuSub = RUS_SUB_RE.test(combined) || hasRuSubStream;
  const isEnSub = ENG_SUB_RE.test(combined) || hasEnSubStream;

  if (isExplicitRaw && !isRuSub && !isEnSub) {
    return { allowed: true, mode: 'none', tierRank: 10, labelTag: 'Без субтитров (RAW)' };
  }
  if (isRuSub) {
    return { allowed: true, mode: 'ru', tierRank: 100, labelTag: 'RU субтитры' };
  }
  if (isEnSub) {
    return { allowed: true, mode: 'en', tierRank: 200, labelTag: 'EN субтитры' };
  }
  return { allowed: true, mode: 'none', tierRank: 18, labelTag: 'Без субтитров' };
}

export function parsePlayerJsQualityUrls(rawFileSpec: string): Array<{ quality: string; url: string }> {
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
    const q =
      m[1] ||
      (/1080/.test(url) ? '1080p' : /720/.test(url) ? '720p' : /480/.test(url) ? '480p' : 'MP4');
    results.push({ quality: q, url });
  }
  return results;
}
