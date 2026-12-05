import { BROWSER_USER_AGENT, getCached, setCached } from "../shared.ts";
import { hasForeignDubMarker } from "./mediaClassifier.ts";

// --- Shared Kodik Direct HLS Extractor & Translation Ranking ---

export function isAllowedKodikIframe(rawUrl: string): string | null {
  const fullUrl = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
  try {
    const parsed = new URL(fullUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'kodikplayer.com' ||
      host.endsWith('.kodikplayer.com') ||
      host === 'kodik.info' ||
      host === 'aniqit.com'
    ) {
      return fullUrl;
    }
    return null;
  } catch {
    return null;
  }
}

export function isAllowedKodikTranslation(label: string): boolean {
  const d = label.toLowerCase();
  if (!/(субтитр|subtitles?|оригинал|raw|японск)/i.test(d)) return false;
  if (hasForeignDubMarker(d) && !/субтитр|sub/i.test(d)) return false;
  return true;
}

export function isCleanOriginalKodikLabel(label: string): boolean {
  return /оригинал|raw|без\s*субтитр/i.test(label) && !/субтитр|sub/i.test(label);
}

export function rankKodikTranslation(label: string): number {
  const d = label.toLowerCase();
  if (isCleanOriginalKodikLabel(d)) return 0;
  if (/crunchyroll/.test(d)) return 10;
  if (/anirise|kazoku|medusa|sanae|sovetromantica/.test(d)) return 20;
  return 30;
}

function decodeKodikLink(encodedSrc: string): string {
  if (!encodedSrc) return '';
  if (encodedSrc.startsWith('https://')) return encodedSrc;
  if (encodedSrc.startsWith('//')) return `https:${encodedSrc}`;

  for (let shift = 0; shift < 26; shift++) {
    const rotated = encodedSrc.replace(/[a-zA-Z]/g, (c) => {
      const base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode(((c.charCodeAt(0) - base + shift) % 26) + base);
    });
    try {
      const padded =
        rotated.length % 4 ? rotated + '='.repeat(4 - (rotated.length % 4)) : rotated;
      const decoded = Buffer.from(padded, 'base64').toString('utf8');
      if (/^(?:https?:)?\/\/[a-z0-9.-]+\//i.test(decoded)) {
        const normalized = decoded.startsWith('//')
          ? `https:${decoded}`
          : decoded.replace(/^http:\/\//i, 'https://');
        if (normalized.startsWith('https://')) return normalized;
      }
    } catch {
      // try next shift
    }
  }
  return '';
}

export async function resolveKodikDirectHls(
  rawIframeUrl: string,
  referer = 'https://yummyani.me/'
): Promise<{ url: string; quality: string } | null> {
  const fullUrl = isAllowedKodikIframe(rawIframeUrl);
  if (!fullUrl) return null;
  const parsed = new URL(fullUrl);

  const cacheKey = `kodik:hls:${fullUrl}`;
  const cached = getCached<{ url: string; quality: string } | null>(cacheKey);
  if (cached !== null) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const pageRes = await fetch(fullUrl, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, Referer: referer },
      signal: controller.signal,
    });
    if (!pageRes.ok) {
      setCached(cacheKey, null, 3 * 60 * 1000);
      return null;
    }
    const html = await pageRes.text();
    const upMatch = html.match(/urlParams\s*=\s*'([^']+)'/);
    const vType =
      html.match(/vInfo\.type\s*=\s*["']([^"']+)["']/)?.[1] ||
      html.match(/var\s+type\s*=\s*["']([^"']+)["']/)?.[1];
    const vId =
      html.match(/vInfo\.id\s*=\s*["']([^"']+)["']/)?.[1] ||
      html.match(/var\s+videoId\s*=\s*["']([^"']+)["']/)?.[1];
    const vHash = html.match(/vInfo\.hash\s*=\s*["']([^"']+)["']/)?.[1];

    if (!upMatch || !vType || !vId || !vHash) {
      setCached(cacheKey, null, 3 * 60 * 1000);
      return null;
    }

    const p = JSON.parse(upMatch[1]) as {
      d?: string;
      d_sign?: string;
      pd?: string;
      pd_sign?: string;
      ref?: string;
      ref_sign?: string;
    };

    const formBody = new URLSearchParams({
      d: p.d || '',
      d_sign: p.d_sign || '',
      pd: p.pd || '',
      pd_sign: p.pd_sign || '',
      ref: decodeURIComponent(p.ref || ''),
      ref_sign: p.ref_sign || '',
      bad_user: 'true',
      cdn_is_working: 'true',
      type: vType,
      hash: vHash,
      id: vId,
      info: '{}',
    });

    const ftorRes = await fetch(`${parsed.origin}/ftor`, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Referer: fullUrl,
        Origin: parsed.origin,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: formBody.toString(),
      signal: controller.signal,
    });
    if (!ftorRes.ok) {
      setCached(cacheKey, null, 3 * 60 * 1000);
      return null;
    }
    const data = (await ftorRes.json()) as {
      links?: Record<string, Array<{ src?: string }>>;
    };
    for (const q of ['1080', '720', '480', '360']) {
      const encoded = data.links?.[q]?.[0]?.src;
      if (!encoded) continue;
      const decoded = decodeKodikLink(encoded);
      if (decoded.startsWith('https://')) {
        const result = { url: decoded, quality: `${q}p` };
        setCached(cacheKey, result, 12 * 60 * 1000);
        return result;
      }
    }
    setCached(cacheKey, null, 3 * 60 * 1000);
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
