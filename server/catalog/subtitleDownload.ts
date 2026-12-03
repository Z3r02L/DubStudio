import type { OnlineSubtitleTrack } from "./types.ts";

// --- Allowlisted Subtitle Download, Decoding & Quality Selection ---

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
  'anisub.watchflix.tech',
  'watchflix.tech',
  'anisub.tv',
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

function scoreDownloadedSubtitleQuality(text: string, expectedLang: 'ru' | 'en' | 'other'): number {
  const arrowMatches = text.match(/\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*/g) || [];
  const assMatches = text.match(/^dialogue\s*:/gim) || [];
  const cueCount = Math.max(arrowMatches.length, assMatches.length);
  if (cueCount < 3) return -1;

  // Reject mislabeled Russian subtitles that contain virtually no Cyrillic text
  if (expectedLang === 'ru') {
    const cyrillicChars = (text.match(/[А-Яа-яЁё]/g) || []).length;
    const latinChars = (text.match(/[A-Za-z]/g) || []).length;
    if (cyrillicChars < 40 || cyrillicChars < latinChars * 0.25) {
      return -1;
    }
  }

  let score = Math.min(80, cueCount * 0.4);
  if (cueCount >= 35) score += 25;
  if (assMatches.length >= 20) score += 18;
  // Bonus when speaker names appear in ASS Name column or SRT prefixes
  const hasNamedAss = /^dialogue\s*:[^,\n]*,[^,\n]*,[^,\n]*,[^,\n]*,([A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9 _.-]{1,24}),/im.test(
    text
  );
  if (hasNamedAss) score += 16;
  return score;
}

export async function fetchBestOnlineSubtitles(tracks: OnlineSubtitleTrack[]): Promise<{
  primaryText: string;
  primaryLang: 'ru' | 'en';
  primaryFilename: string;
  secondaryText?: string;
  secondaryLang?: 'ru' | 'en';
  secondaryFilename?: string;
} | null> {
  const ruCandidates = tracks.filter((t) => t.lang === 'ru').slice(0, 8);
  const enCandidates = tracks.filter((t) => t.lang === 'en').slice(0, 6);
  const otherCandidates = tracks.filter((t) => t.lang !== 'ru' && t.lang !== 'en').slice(0, 3);

  const tryBestFromList = async (
    list: OnlineSubtitleTrack[],
    expectedLang: 'ru' | 'en' | 'other'
  ) => {
    let bestFallback: { track: OnlineSubtitleTrack; text: string; score: number } | null = null;
    for (const track of list) {
      try {
        const text = await downloadOnlineSubtitle(track.url);
        if (!text) continue;
        const quality = scoreDownloadedSubtitleQuality(text, expectedLang);
        if (quality < 0) continue;
        // High-confidence complete subtitle track: accept immediately to keep latency low
        if (quality >= 55) return { track, text };
        if (!bestFallback || quality > bestFallback.score) {
          bestFallback = { track, text, score: quality };
        }
      } catch {
        // try next candidate
      }
    }
    return bestFallback ? { track: bestFallback.track, text: bestFallback.text } : null;
  };

  const [ruHit, enHit] = await Promise.all([
    tryBestFromList(ruCandidates, 'ru'),
    tryBestFromList(enCandidates, 'en'),
  ]);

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

  const otherHit = await tryBestFromList(otherCandidates, 'other');
  if (otherHit) {
    return {
      primaryText: otherHit.text,
      primaryLang: 'en',
      primaryFilename: otherHit.track.filename,
    };
  }

  return null;
}
