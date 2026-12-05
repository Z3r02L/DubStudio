import { Readable } from 'stream';
import { spawn } from 'child_process';
import type { Response } from 'express';
import { GoogleGenAI } from '@google/genai';

export interface ExtractedTimingCue {
  startTime: number;
  endTime: number;
  speaker: string;
  gender?: 'male' | 'female' | 'neutral';
  text: string;
}

const ALLOWED_MEDIA_PROXY_HOSTS = [
  'archive.org',
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'cache.libria.fun',
  'anilibria.top',
  'rutube.ru',
  'firsts3.ru',
  'cdnjoyka.ru',
  'incvideo1.online',
  'animejoya.ru',
  'otakujoy.fun',
  'animejoy.ru',
  'solodcdn.com',
  'kodik-cdn.com',
  'kodik-storage.com',
  'yummyanime.tv',
  'old.yummyani.me',
  'yummyani.me',
  'anisub.watchflix.tech',
  'watchflix.tech',
  'anisub.tv',
];

const PRIVATE_IP_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
];

export function isAllowedMediaProxyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (PRIVATE_IP_PATTERNS.some((re) => re.test(host))) return false;
    return ALLOWED_MEDIA_PROXY_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

const MAX_DIRECT_PROXY_BYTES = 24 * 1024 * 1024; // Stay safely under Cloud Run's 32 MB HTTP/1 response cap
const MAX_FFMPEG_OUTPUT_BYTES = 26 * 1024 * 1024;

async function resolveValidatedMediaTarget(
  rawUrl: string,
  signal: AbortSignal
): Promise<{ finalUrl: string; contentType: string; contentLength: number }> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop < 6; hop++) {
    const probe = await fetch(currentUrl, {
      method: 'HEAD',
      headers: { 'User-Agent': 'DubDeskStudio/1.0 (audio-proxy)' },
      redirect: 'manual',
      signal,
    });

    if (probe.status >= 300 && probe.status < 400) {
      const location = probe.headers.get('location');
      if (!location) {
        throw new Error('Некорректное перенаправление медиапотока.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      if (!isAllowedMediaProxyUrl(nextUrl)) {
        throw new Error('Перенаправление на неразрешённый домен заблокировано.');
      }
      currentUrl = nextUrl;
      continue;
    }

    if (!probe.ok) {
      throw new Error(`Онлайн-медиафайл временно недоступен (HTTP ${probe.status}).`);
    }

    return {
      finalUrl: currentUrl,
      contentType: (probe.headers.get('content-type') || 'application/octet-stream').toLowerCase(),
      contentLength: Number(probe.headers.get('content-length') || 0),
    };
  }

  throw new Error('Слишком много перенаправлений у источника медиа.');
}

function streamAudioTranscodedViaFfmpeg(finalUrl: string, res: Response): Promise<void> {
  return new Promise((resolve) => {
    if (!finalUrl.startsWith('https://')) {
      if (!res.headersSent) {
        res.status(400).json({ error: 'Разрешены только HTTPS-источники.' });
      }
      resolve();
      return;
    }

    // Safe spawn with shell: false; strips video and outputs compact 16kHz mono MP3 (~0.35 MB/min)
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '3',
      '-user_agent',
      'DubDeskStudio/1.0',
      '-i',
      finalUrl,
      '-vn',
      '-t',
      '3600',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '48k',
      '-f',
      'mp3',
      'pipe:1',
    ];

    const ff = spawn('ffmpeg', args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderrText = '';
    let headersSent = false;
    let totalBytes = 0;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      resolve();
    };

    const killTimer = setTimeout(() => {
      try {
        ff.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, 55000);

    ff.stderr.on('data', (chunk: Buffer) => {
      if (stderrText.length < 600) stderrText += chunk.toString('utf8');
    });

    ff.stdout.on('data', (chunk: Buffer) => {
      if (!headersSent) {
        headersSent = true;
        res.status(200);
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', 'private, max-age=300');
      }
      totalBytes += chunk.length;
      if (totalBytes > MAX_FFMPEG_OUTPUT_BYTES) {
        ff.kill('SIGKILL');
        res.end();
        return;
      }
      if (!res.writableEnded) {
        res.write(chunk);
      }
    });

    ff.on('error', () => {
      if (!headersSent && !res.headersSent) {
        res.status(502).json({ error: 'Не удалось запустить извлечение аудио на сервере.' });
      } else if (!res.writableEnded) {
        res.end();
      }
      finish();
    });

    ff.on('close', (code) => {
      if (!headersSent && !res.headersSent) {
        res.status(502).json({
          error:
            code !== 0 && stderrText.trim()
              ? 'Не удалось извлечь аудио из этого онлайн-потока — попробуйте другую дорожку.'
              : 'Онлайн-поток не содержит аудиодорожки.',
        });
      } else if (!res.writableEnded) {
        res.end();
      }
      finish();
    });

    res.on('close', () => {
      try {
        ff.kill('SIGKILL');
      } catch {
        // ignore
      }
      finish();
    });
  });
}

export async function proxyOnlineMediaStream(
  rawUrl: string,
  rangeHeader: string | undefined,
  res: Response,
  extractAudioOnly = false
): Promise<void> {
  if (!isAllowedMediaProxyUrl(rawUrl)) {
    res.status(400).json({ error: 'Источник медиафайла не входит в список разрешённых онлайн-сервисов.' });
    return;
  }

  const probeController = new AbortController();
  const probeTimeout = setTimeout(() => probeController.abort(), 15000);

  try {
    const target = await resolveValidatedMediaTarget(rawUrl, probeController.signal);
    clearTimeout(probeTimeout);

    if (target.contentType.includes('text/html')) {
      res.status(502).json({ error: 'Источник вернул HTML вместо аудио/видеопотока.' });
      return;
    }

    const isHls =
      target.contentType.includes('mpegurl') ||
      /\.m3u8(\?|$)/i.test(target.finalUrl);

    const isVideoOrHeavy =
      isHls ||
      target.contentType.startsWith('video/') ||
      /\.(mp4|webm|mkv|avi|mov|flac)(\?|$)/i.test(target.finalUrl) ||
      target.contentLength > MAX_DIRECT_PROXY_BYTES;

    // For HLS/video streams or heavy files (> 24 MB), extract compact mono MP3 via ffmpeg so Cloud Run never hits 32 MB / HTTP 500
    if ((extractAudioOnly && isVideoOrHeavy) || isHls) {
      await streamAudioTranscodedViaFfmpeg(target.finalUrl, res);
      return;
    }

    if (target.contentLength > MAX_DIRECT_PROXY_BYTES && !rangeHeader) {
      await streamAudioTranscodedViaFfmpeg(target.finalUrl, res);
      return;
    }

    // Lightweight audio file (<= 24 MB): stream directly
    const streamController = new AbortController();
    const headers: Record<string, string> = {
      'User-Agent': 'DubDeskStudio/1.0 (audio-proxy)',
      Accept: 'audio/*, video/*, application/octet-stream, */*',
    };
    if (rangeHeader) headers.Range = rangeHeader;

    const upstream = await fetch(target.finalUrl, {
      headers,
      redirect: 'manual',
      signal: streamController.signal,
    });

    if (!upstream.ok && upstream.status !== 206) {
      res.status(502).json({ error: `Онлайн-аудиофайл не ответил (HTTP ${upstream.status}).` });
      return;
    }

    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || target.contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    const acceptRanges = upstream.headers.get('accept-ranges');
    const contentRange = upstream.headers.get('content-range');
    const len = upstream.headers.get('content-length');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (len) res.setHeader('Content-Length', len);

    if (!upstream.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
    let transferred = 0;

    nodeStream.on('data', (chunk: Buffer) => {
      transferred += chunk.length;
      if (transferred > MAX_DIRECT_PROXY_BYTES + 2 * 1024 * 1024) {
        streamController.abort();
        nodeStream.destroy();
      }
    });

    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Прерван поток загрузки онлайн-медиа.' });
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    res.on('close', () => {
      streamController.abort();
      nodeStream.destroy();
    });

    nodeStream.pipe(res);
  } catch (err) {
    clearTimeout(probeTimeout);
    if (!res.headersSent) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Ошибка загрузки онлайн-аудиопотока.',
      });
    }
  }
}

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/flac',
]);

function parseTimestampToSec(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0];
}

function parseTranscriptionOutput(rawText: string, offsetSec: number): ExtractedTimingCue[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // 1. Try JSON array extraction first (handles markdown fenced JSON too)
  const jsonMatch = trimmed.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as Array<{
        start?: number | string;
        end?: number | string;
        startTime?: number | string;
        endTime?: number | string;
        speaker?: string;
        gender?: string;
        text?: string;
      }>;
      if (Array.isArray(parsed)) {
        const cues: ExtractedTimingCue[] = [];
        for (const item of parsed) {
          const rawStart = item.startTime ?? item.start;
          const rawEnd = item.endTime ?? item.end;
          const s = typeof rawStart === 'number' ? rawStart : parseTimestampToSec(String(rawStart ?? ''));
          const e = typeof rawEnd === 'number' ? rawEnd : parseTimestampToSec(String(rawEnd ?? ''));
          const text = String(item.text || '').trim();
          if (!Number.isFinite(s) || !text) continue;
          const safeEnd = Number.isFinite(e) && e > s ? e : s + 2.4;
          const rawGender = String(item.gender || '').toLowerCase();
          const gender: 'male' | 'female' | 'neutral' | undefined =
            rawGender === 'male' || rawGender === 'm'
              ? 'male'
              : rawGender === 'female' || rawGender === 'f'
                ? 'female'
                : rawGender === 'neutral'
                  ? 'neutral'
                  : undefined;
          cues.push({
            startTime: Number((Math.max(0, s) + offsetSec).toFixed(2)),
            endTime: Number((Math.max(s + 0.35, safeEnd) + offsetSec).toFixed(2)),
            speaker: String(item.speaker || 'Персонаж 1').trim().slice(0, 60),
            gender,
            text: text.slice(0, 320),
          });
        }
        if (cues.length > 0) return cues;
      }
    } catch {
      // Fall through to line parser
    }
  }

  // 2. Fallback: parse timestamped lines like `[00:12.4 - 00:15.8] Spike: Hello!` or `[00:12] Speaker: Text`
  const lines = trimmed.split(/\r?\n/);
  const cues: ExtractedTimingCue[] = [];
  const lineRegex =
    /^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\s*(?:-->|[-–—])\s*(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?\s*(?:([^:\n]{1,40}):\s*)?(.+)$/;
  const singleTsRegex =
    /^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?\s*(?:([^:\n]{1,40}):\s*)?(.+)$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(lineRegex);
    if (m) {
      const s = parseTimestampToSec(m[1]);
      const e = parseTimestampToSec(m[2]);
      if (Number.isFinite(s) && Number.isFinite(e) && m[4].trim()) {
        cues.push({
          startTime: Number((Math.max(0, s) + offsetSec).toFixed(2)),
          endTime: Number((Math.max(s + 0.35, e) + offsetSec).toFixed(2)),
          speaker: (m[3] || 'Персонаж 1').trim(),
          text: m[4].trim(),
        });
        continue;
      }
    }
    const sm = line.match(singleTsRegex);
    if (sm) {
      const s = parseTimestampToSec(sm[1]);
      if (Number.isFinite(s) && sm[3].trim()) {
        cues.push({
          startTime: Number((Math.max(0, s) + offsetSec).toFixed(2)),
          endTime: Number((Math.max(0, s) + 2.5 + offsetSec).toFixed(2)),
          speaker: (sm[2] || 'Персонаж 1').trim(),
          text: sm[3].trim(),
        });
      }
    }
  }

  // Clamp overlapping endTimes on single-timestamp fallback
  for (let i = 0; i < cues.length - 1; i++) {
    if (cues[i].endTime > cues[i + 1].startTime) {
      cues[i].endTime = Number(Math.max(cues[i].startTime + 0.35, cues[i + 1].startTime - 0.08).toFixed(2));
    }
  }

  return cues;
}

export async function extractTimingsWithGemini(params: {
  base64Audio: string;
  mimeType: string;
  offsetSec: number;
  language: 'auto' | 'ru' | 'en';
  characterNames: string[];
}): Promise<ExtractedTimingCue[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY не настроен на сервере. Вы можете добавить его в Settings -> Secrets или использовать мгновенный локальный анализ по звуковой волне (VAD).'
    );
  }

  if (!ALLOWED_AUDIO_MIMES.has(params.mimeType)) {
    throw new Error('Неподдерживаемый формат аудио для распознавания.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const langHint =
    params.language === 'ru'
      ? 'Transcribe dialogue in Russian (or translate spoken lines accurately into Russian).'
      : params.language === 'en'
        ? 'Transcribe dialogue in English.'
        : 'Transcribe dialogue in its spoken language (prefer Russian or English if spoken).';

  const castHint =
    params.characterNames.length > 0
      ? `Known character names in this episode: ${params.characterNames.slice(0, 12).join(', ')}. Assign these names when voices match, otherwise use "Персонаж 1", "Персонаж 2", etc.`
      : 'Differentiate distinct speakers consistently as "Персонаж 1", "Персонаж 2", "Персонаж 3", etc.';

  const prompt = [
    'Listen carefully to this audio clip from an anime/series/movie and extract all spoken dialogue lines with accurate start/end timestamps in seconds.',
    langHint,
    castHint,
    'Identify each speaker voice gender as "male", "female", or "neutral" based on their vocal timbre.',
    'Ignore purely instrumental music or background noise without speech.',
    'Return ONLY a valid JSON array with objects: [{"startTime": 1.25, "endTime": 4.10, "speaker": "Name", "gender": "male", "text": "Spoken line"}].',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Audio,
          },
        },
        { text: prompt },
      ],
    },
  });

  const text = response.text || '';
  const cues = parseTranscriptionOutput(text, params.offsetSec);
  if (cues.length === 0) {
    throw new Error('В выбранном фрагменте аудио не удалось распознать реплики речи. Попробуйте выбрать другой участок или режим VAD.');
  }
  return cues;
}
