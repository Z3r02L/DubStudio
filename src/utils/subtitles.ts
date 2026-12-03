import {
  Character,
  CueLine,
  STUDIO_TRACK_COLORS,
  SUBTITLE_FONT_OPTIONS,
  SubtitleStyle,
  VoiceActor,
} from '../types/studio';

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  const hh = hrs > 0 ? `${String(hrs).padStart(2, '0')}:` : '';
  return `${hh}${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatShortDuration(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (safe < 60) return `${safe.toFixed(1)} с`;
  const mins = Math.floor(safe / 60);
  const rem = Math.round(safe % 60);
  return `${mins}м ${String(rem).padStart(2, '0')}с`;
}

function parseTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(cleaned) || 0;
}

function stripSubtitleMarkup(text: string): string {
  return text
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '') // strip BiDi/BOM marks
    .replace(/\{\\[^}]*\}/g, '') // ASS override tags
    .replace(/<[^>]+>/g, '') // HTML tags in SRT/VTT
    .replace(/\\N/gi, '\n')
    .replace(/\r/g, '')
    .trim();
}

export interface ParsedSubtitleLine {
  startTime: number;
  endTime: number;
  text: string;
  speaker?: string;
}

const SUBTITLE_AD_PATTERN =
  /(opensubtitles\.(org|com)|tryray\.app|advertise your product|support us and become vip|sync and corrections by|subtitles by\s+www\.|api\.opensubtitles)/i;

function filterAdLines(lines: ParsedSubtitleLine[]): ParsedSubtitleLine[] {
  return lines.filter((line) => !SUBTITLE_AD_PATTERN.test(line.text));
}

export function parseSubtitleFile(rawText: string): ParsedSubtitleLine[] {
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  // Detect ASS / SSA format (case-insensitive)
  if (/\[events\]/i.test(normalized) && /dialogue\s*:/i.test(normalized)) {
    const assLines = filterAdLines(parseAss(normalized));
    if (assLines.length > 0) return assLines;
  }

  // Standard SRT or WebVTT (line-by-line scanner, resilient to missing blank lines)
  const srtLines = filterAdLines(parseSrtOrVtt(normalized));
  if (srtLines.length > 0) return srtLines;

  // MicroDVD {startFrame}{endFrame}text fallback (23.976 fps)
  return filterAdLines(parseMicroDvd(normalized));
}

function parseMicroDvd(content: string): ParsedSubtitleLine[] {
  const fps = 23.976;
  const results: ParsedSubtitleLine[] = [];
  for (const rawLine of content.split('\n')) {
    const m = rawLine.trim().match(/^\{(\d+)\}\{(\d+)\}(.+)$/);
    if (!m) continue;
    const startTime = Number(m[1]) / fps;
    const endTime = Number(m[2]) / fps;
    const text = stripSubtitleMarkup(m[3].replace(/\|/g, '\n'));
    if (text && endTime > startTime) {
      results.push({ startTime, endTime, text });
    }
  }
  return results.sort((a, b) => a.startTime - b.startTime);
}

function parseAss(content: string): ParsedSubtitleLine[] {
  const lines = content.split('\n');
  let formatCols: string[] = [];
  const results: ParsedSubtitleLine[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^format\s*:/i.test(trimmed) && formatCols.length === 0 && /start/i.test(trimmed)) {
      formatCols = trimmed
        .replace(/^format\s*:/i, '')
        .split(',')
        .map((c) => c.trim().toLowerCase());
      continue;
    }
    if (/^dialogue\s*:/i.test(trimmed)) {
      const rest = trimmed.replace(/^dialogue\s*:/i, '').trim();
      const colCount = formatCols.length || 10;
      const parts: string[] = [];
      let cursor = 0;
      for (let i = 0; i < colCount - 1; i++) {
        const commaIdx = rest.indexOf(',', cursor);
        if (commaIdx === -1) break;
        parts.push(rest.slice(cursor, commaIdx).trim());
        cursor = commaIdx + 1;
      }
      parts.push(rest.slice(cursor));

      const startIdx = formatCols.indexOf('start') >= 0 ? formatCols.indexOf('start') : 1;
      const endIdx = formatCols.indexOf('end') >= 0 ? formatCols.indexOf('end') : 2;
      const nameIdx = formatCols.indexOf('name') >= 0 ? formatCols.indexOf('name') : 4;
      const textIdx = formatCols.indexOf('text') >= 0 ? formatCols.indexOf('text') : parts.length - 1;

      const startTime = parseTimestamp(parts[startIdx] || '0');
      const endTime = parseTimestamp(parts[endIdx] || '0');
      const speaker = (parts[nameIdx] || '').trim();
      const text = stripSubtitleMarkup(parts[textIdx] || '');

      if (text && endTime > startTime) {
        results.push({
          startTime,
          endTime,
          text,
          speaker: speaker && speaker.toLowerCase() !== 'default' ? speaker : undefined,
        });
      }
    }
  }
  return results.sort((a, b) => a.startTime - b.startTime);
}

const TIMING_LINE_REGEX =
  /^((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;

function parseSrtOrVtt(content: string): ParsedSubtitleLine[] {
  const rawLines = content.split('\n');
  const results: ParsedSubtitleLine[] = [];

  let i = 0;
  while (i < rawLines.length) {
    const cleanedLine = rawLines[i].replace(/[\u200E\u200F\u202A-\u202E\uFEFF]/g, '').trim();
    const timingMatch = cleanedLine.match(TIMING_LINE_REGEX);
    if (!timingMatch) {
      i++;
      continue;
    }

    const startTime = parseTimestamp(timingMatch[1]);
    const endTime = parseTimestamp(timingMatch[2]);
    i++;

    const bodyLines: string[] = [];
    while (i < rawLines.length) {
      const nextTrimmed = rawLines[i].replace(/[\u200E\u200F\u202A-\u202E\uFEFF]/g, '').trim();
      if (!nextTrimmed) {
        i++;
        break;
      }
      // Stop if next line starts a new timing block directly (SRT without blank separator)
      if (TIMING_LINE_REGEX.test(nextTrimmed)) {
        break;
      }
      // Stop if this line is a numeric cue index immediately followed by a timing line
      if (/^\d+$/.test(nextTrimmed) && i + 1 < rawLines.length) {
        const peek = rawLines[i + 1].replace(/[\u200E\u200F\u202A-\u202E\uFEFF]/g, '').trim();
        if (TIMING_LINE_REGEX.test(peek)) {
          i++;
          break;
        }
      }
      bodyLines.push(nextTrimmed);
      i++;
    }

    let text = stripSubtitleMarkup(bodyLines.join('\n'));
    if (!text || !(endTime > startTime)) continue;

    // Extract optional speaker prefix like "Spike: Hello" or "[Jet] Come on"
    let speaker: string | undefined;
    const colonMatch = text.match(/^([A-Za-zА-Яа-яЁё0-9 _.-]{2,26}):\s+(.+)$/s);
    const bracketMatch = text.match(/^\[([A-Za-zА-Яа-яЁё0-9 _.-]{2,26})\]\s*(.+)$/s);
    if (colonMatch && !colonMatch[1].includes('http')) {
      speaker = colonMatch[1].trim();
      text = colonMatch[2].trim();
    } else if (bracketMatch) {
      speaker = bracketMatch[1].trim();
      text = bracketMatch[2].trim();
    }

    results.push({ startTime, endTime, text, speaker });
  }

  return results.sort((a, b) => a.startTime - b.startTime);
}

/**
 * Converts parsed subtitle lines into project cues & characters.
 * If existingCharacters are provided (e.g. from Jikan/Shikimori online cast),
 * matches speakers by name or distributes dialogue lines cleanly across the main cast.
 */
export function buildCuesFromParsedSubtitles(
  primaryLines: ParsedSubtitleLine[],
  existingCharacters: Character[],
  secondaryLines?: ParsedSubtitleLine[]
): { characters: Character[]; cues: CueLine[]; durationSec: number } {
  const chars: Character[] = existingCharacters.map((c) => ({ ...c }));

  const findOrCreateCharacter = (name: string): Character => {
    const clean = name.trim();
    const existing = chars.find((c) => c.name.toLowerCase() === clean.toLowerCase());
    if (existing) return existing;
    const created: Character = {
      id: `char-${Date.now()}-${chars.length + 1}`,
      name: clean,
      role: chars.length < 4 ? 'Main' : 'Supporting',
      color: STUDIO_TRACK_COLORS[chars.length % STUDIO_TRACK_COLORS.length],
      actorId: null,
      muted: false,
      solo: false,
    };
    chars.push(created);
    return created;
  };

  if (chars.length === 0) {
    chars.push(
      { id: 'char-main-1', name: 'Главный герой', role: 'Main', color: STUDIO_TRACK_COLORS[0], actorId: null, muted: false, solo: false },
      { id: 'char-main-2', name: 'Собеседник 1', role: 'Main', color: STUDIO_TRACK_COLORS[1], actorId: null, muted: false, solo: false },
      { id: 'char-main-3', name: 'Собеседник 2', role: 'Supporting', color: STUDIO_TRACK_COLORS[2], actorId: null, muted: false, solo: false }
    );
  }

  // Cap huge feature-length files to 450 cues for silky interactive timeline performance while keeping full usability
  const usableLines = primaryLines.slice(0, 450);

  // Match secondary language lines by nearest overlapping timestamp
  const findSecondaryText = (start: number, end: number): string | undefined => {
    if (!secondaryLines || secondaryLines.length === 0) return undefined;
    const mid = (start + end) / 2;
    let best: ParsedSubtitleLine | null = null;
    let bestDiff = 2.2;
    for (const s of secondaryLines) {
      const sMid = (s.startTime + s.endTime) / 2;
      const diff = Math.abs(sMid - mid);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = s;
      }
    }
    return best?.text;
  };

  // Turn-taking heuristic when SRT lacks explicit speaker tags:
  // keeps same speaker for closely spaced consecutive fragments, switches speaker on dialogue turns / pauses
  let currentAutoIdx = 0;
  const mainPool = chars.slice(0, Math.min(chars.length, 6));

  const cues: CueLine[] = usableLines.map((line, idx) => {
    let charId: string;
    if (line.speaker) {
      charId = findOrCreateCharacter(line.speaker).id;
    } else {
      const prev = idx > 0 ? usableLines[idx - 1] : null;
      const gap = prev ? line.startTime - prev.endTime : 0;
      const isDialogueDash = line.text.startsWith('-') || line.text.startsWith('—');
      if (idx > 0 && (isDialogueDash || gap > 1.2 || (idx % 2 === 0 && gap > 0.35))) {
        currentAutoIdx = (currentAutoIdx + 1) % mainPool.length;
      }
      charId = mainPool[currentAutoIdx].id;
    }

    return {
      id: `cue-${Date.now()}-${idx}`,
      characterId: charId,
      startTime: Number(line.startTime.toFixed(2)),
      endTime: Number(Math.max(line.startTime + 0.4, line.endTime).toFixed(2)),
      text: line.text,
      secondaryText: findSecondaryText(line.startTime, line.endTime),
      status: 'pending',
      takes: [],
    };
  });

  const lastEnd = cues.reduce((max, c) => Math.max(max, c.endTime), 60);
  return {
    characters: chars,
    cues,
    durationSec: Math.ceil(lastEnd + 5),
  };
}

// --- EXPORTERS ---

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function exportToSrt(cues: CueLine[], characters: Character[], includeSpeakerPrefix: boolean): string {
  const charMap = new Map(characters.map((c) => [c.id, c]));
  const sorted = [...cues].sort((a, b) => a.startTime - b.startTime);
  return sorted
    .map((cue, idx) => {
      const speaker = charMap.get(cue.characterId)?.name;
      const body = includeSpeakerPrefix && speaker ? `${speaker}: ${cue.text}` : cue.text;
      return `${idx + 1}\n${formatSrtTime(cue.startTime)} --> ${formatSrtTime(cue.endTime)}\n${body}\n`;
    })
    .join('\n');
}

function hexToAssColor(hex: string, opacity = 1): string {
  const clean = hex.replace('#', '');
  const r = clean.slice(0, 2) || 'FF';
  const g = clean.slice(2, 4) || 'FF';
  const b = clean.slice(4, 6) || 'FF';
  // ASS alpha: 00 = opaque, FF = transparent
  const alphaByte = Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `&H${alphaByte}${b.toUpperCase()}${g.toUpperCase()}${r.toUpperCase()}`;
}

function formatAssTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function hexToAssTagColor(hex: string): string {
  const clean = hex.replace('#', '');
  const r = (clean.slice(0, 2) || 'FF').toUpperCase();
  const g = (clean.slice(2, 4) || 'FF').toUpperCase();
  const b = (clean.slice(4, 6) || 'FF').toUpperCase();
  return `&H${b}${g}${r}&`;
}

export function exportToAss(
  title: string,
  cues: CueLine[],
  characters: Character[],
  style: SubtitleStyle,
  actors: VoiceActor[] = []
): string {
  const fontMatch = SUBTITLE_FONT_OPTIONS.find((f) => f.value === style.fontFamily);
  const fontName = fontMatch ? fontMatch.assName : 'Manrope';
  const fontSize = Math.round(style.fontSize * 1.9); // scale to 1080p script resolution
  const boldFlag = style.fontWeight >= 600 ? -1 : 0;
  const primaryColor = hexToAssColor(style.textColor, 1);
  const outlineColor =
    style.bgMode !== 'none'
      ? hexToAssColor(style.bgColor, style.bgOpacity)
      : hexToAssColor(style.outlineColor, style.outlineEnabled ? 1 : 0);
  const backColor =
    style.bgMode !== 'none'
      ? hexToAssColor(style.bgColor, style.bgOpacity)
      : hexToAssColor(style.shadowColor, style.shadowEnabled ? style.shadowOpacity : 0);
  const borderStyle = style.bgMode !== 'none' ? 3 : 1;
  const outline = style.bgMode !== 'none' ? Math.max(4, Math.round(style.bgPaddingY * 0.8)) : style.outlineEnabled ? style.outlineWidth : 0;
  const shadow = style.shadowEnabled ? Math.round(Math.hypot(style.shadowOffsetX, style.shadowOffsetY)) : 0;
  const alignment = style.textAlign === 'left' ? 1 : style.textAlign === 'right' ? 3 : 2;
  const marginV = Math.round((style.bottomOffset / 100) * 1080);

  const charMap = new Map(characters.map((c) => [c.id, c]));
  const actorMap = new Map(actors.map((a) => [a.id, a]));
  const useActorColor = style.textColorFromActor ?? true;
  const useActorShadowColor = (style.shadowColorFromActor ?? false) && style.bgMode === 'none';
  const sorted = [...cues].sort((a, b) => a.startTime - b.startTime);

  const header = `[Script Info]
Title: ${title}
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontName},${fontSize},${primaryColor},&H000000FF,${outlineColor},${backColor},${boldFlag},0,0,0,100,100,${style.letterSpacing},0,${borderStyle},${outline},${shadow},${alignment},60,60,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const dialogueRows = sorted.map((cue) => {
    const ch = charMap.get(cue.characterId);
    const actor = ch?.actorId ? actorMap.get(ch.actorId) : undefined;
    const speaker = (ch?.name || 'Unknown').replace(/,/g, ' ');
    const safeText = cue.text.replace(/\n/g, '\\N');
    const tags: string[] = [];
    if (actor) {
      if (useActorColor) tags.push(`\\1c${hexToAssTagColor(actor.color)}`);
      if (useActorShadowColor) tags.push(`\\4c${hexToAssTagColor(actor.color)}`);
    }
    const tagPrefix = tags.length > 0 ? `{${tags.join('')}}` : '';
    return `Dialogue: 0,${formatAssTime(cue.startTime)},${formatAssTime(cue.endTime)},Default,${speaker},0,0,0,,${tagPrefix}${safeText}`;
  });

  return `${header}\n${dialogueRows.join('\n')}\n`;
}

export function exportCastingScriptCsv(
  cues: CueLine[],
  characters: Character[],
  actors: VoiceActor[]
): string {
  const charMap = new Map(characters.map((c) => [c.id, c]));
  const actorMap = new Map(actors.map((a) => [a.id, a]));
  const sorted = [...cues].sort((a, b) => a.startTime - b.startTime);

  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;

  const rows = [
    ['#', 'Начало', 'Конец', 'Длительность (с)', 'Персонаж', 'Актёр озвучки', 'Статус дубля', 'Текст (основной)', 'Текст (оригинал)', 'Заметка'].join(','),
    ...sorted.map((cue, idx) => {
      const char = charMap.get(cue.characterId);
      const actor = char?.actorId ? actorMap.get(char.actorId) : undefined;
      const statusLabel =
        cue.status === 'approved' ? 'Утверждён' : cue.status === 'recorded' ? 'Записан' : 'Ожидает';
      return [
        idx + 1,
        formatTimecode(cue.startTime),
        formatTimecode(cue.endTime),
        (cue.endTime - cue.startTime).toFixed(2),
        escapeCsv(char?.name || 'Не назначен'),
        escapeCsv(actor?.name || 'Не распределено'),
        escapeCsv(statusLabel),
        escapeCsv(cue.text),
        escapeCsv(cue.secondaryText || ''),
        escapeCsv(cue.reviewNote || ''),
      ].join(',');
    }),
  ];

  // UTF-8 BOM for seamless Excel Cyrillic opening
  return `\uFEFF${rows.join('\n')}`;
}

export function triggerFileDownload(content: Blob | string, filename: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
