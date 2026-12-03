export interface ParsedSubtitleLine {
  startTime: number;
  endTime: number;
  text: string;
  speaker?: string;
}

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
    .replace(/\\h/gi, ' ')
    .replace(/\r/g, '')
    .trim();
}

const SUBTITLE_AD_PATTERN =
  /(opensubtitles\.(org|com)|tryray\.app|advertise your product|support us and become vip|sync and corrections by|subtitles by\s+www\.|api\.opensubtitles|субтитры подготовлены|перевод и редактура|тайминг и оформление)/i;

const ASS_NON_DIALOGUE_STYLE_RE =
  /(?:^|[\s._\-])(sign|signs|title|titles|caption|captions|op|ed|opening|ending|song|songs|lyric|lyrics|karaoke|kfx|credit|credits|staff|note|notes|typeset|screen|logo|banner|romaji|kanji|furigana|insert|preview|next|eyecatch|ep\s*title|надпис|вывеск|титр|песн|опенинг|эндинг|караоке|прим|заголов)(?:$|[\s._\-0-9])/i;

const TECHNICAL_SPEAKER_RE =
  /^(?:default|main|dialog|dialogue|ntp|sub|subs|subtitle|text|top|bottom|italic|italics|flashback|thought|thoughts|overlap|sfx|fx|sign|signs|title|op|ed|song|karaoke|note|notes|caption|screen|offscreen|os|vo|ch\d+|\d+)$/i;

const SOUND_EFFECT_BRACKET_RE =
  /^(?:music|laughs?|laughing|sighs?|groans?|gasps?|crying|cries|screams?|screaming|panting|coughing|coughs?|chuckles?|giggles?|whispers?|shouting|applause|cheers?|silence|footsteps|gunshot|explosion|door|phone|ringing|bell|bgm|sfx|♪|♫|музыка|смех|смеётся|смеется|вздох|вздыхает|плач|плачет|крик|кричит|шепот|шёпот|кашель|шаги|выстрел|взрыв|звонок|тишина|стук|аплодисменты|пение|поёт|поет)$/i;

const TIMING_LINE_REGEX =
  /^((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;

function cleanSpeakerCandidate(raw: string): string | undefined {
  const cleaned = raw
    .replace(/^[-–—•*[\]()]+|[-–—•*[\]()]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 32) return undefined;
  if (/^\d+$/.test(cleaned) || cleaned.includes('http')) return undefined;
  if (TECHNICAL_SPEAKER_RE.test(cleaned)) return undefined;
  if (SOUND_EFFECT_BRACKET_RE.test(cleaned)) return undefined;
  if (cleaned.split(' ').length > 4) return undefined;
  if (/[?!.,;]{2,}/.test(cleaned)) return undefined;
  return cleaned;
}

function extractInlineSpeaker(rawText: string): { speaker?: string; text: string } {
  const trimmed = rawText.trim();
  // Defer multi-line dual-speaker blocks ("- A: ...\n- B: ...") to expandDualSpeakerBlocks
  if (trimmed.includes('\n')) {
    const lines = trimmed
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 2 && lines.every((l) => /^[-–—]\s*\S/.test(l))) {
      return { text: trimmed };
    }
  }
  const colonMatch = trimmed.match(/^([A-Za-zА-Яа-яЁё0-9 _.'’-]{2,30}):\s+(.+)$/s);
  if (colonMatch) {
    const candidate = cleanSpeakerCandidate(colonMatch[1]);
    if (
      candidate &&
      !/^(прим|note|ps|p\.s|глава|эпизод|серия|акт|сцена|часть|chapter|episode|act|scene|part)$/i.test(
        candidate
      )
    ) {
      return { speaker: candidate, text: colonMatch[2].trim() };
    }
  }
  const bracketMatch = trimmed.match(/^\[([A-Za-zА-Яа-яЁё0-9 _.'’-]{2,30})\]\s*(.+)$/s);
  if (bracketMatch) {
    const candidate = cleanSpeakerCandidate(bracketMatch[1]);
    if (candidate) {
      return { speaker: candidate, text: bracketMatch[2].trim() };
    }
  }
  const parenMatch = trimmed.match(/^\(([A-Za-zА-Яа-яЁё0-9 _.'’-]{2,26})\)\s+(.+)$/s);
  if (parenMatch) {
    const candidate = cleanSpeakerCandidate(parenMatch[1]);
    if (candidate) {
      return { speaker: candidate, text: parenMatch[2].trim() };
    }
  }
  return { text: trimmed };
}

/**
 * Splits two-speaker dashed subtitle blocks (e.g. "- Hey!\n- Coming!")
 * into separate timed lines proportional to character count.
 */
function expandDualSpeakerBlocks(lines: ParsedSubtitleLine[]): ParsedSubtitleLine[] {
  const out: ParsedSubtitleLine[] = [];
  for (const line of lines) {
    const rawParts = line.text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const dashParts = rawParts.filter((l) => /^[-–—]\s*\S/.test(l));

    if (rawParts.length === 2 && dashParts.length === 2 && !line.speaker) {
      const textA = rawParts[0].replace(/^[-–—]\s*/, '').trim();
      const textB = rawParts[1].replace(/^[-–—]\s*/, '').trim();
      const dur = Math.max(0.7, line.endTime - line.startTime);
      const totalLen = Math.max(1, textA.length + textB.length);
      const ratioA = Math.max(0.28, Math.min(0.72, textA.length / totalLen));
      const splitTime = Number((line.startTime + dur * ratioA).toFixed(2));
      const parsedA = extractInlineSpeaker(textA);
      const parsedB = extractInlineSpeaker(textB);
      if (parsedA.text) {
        out.push({
          startTime: line.startTime,
          endTime: Math.max(line.startTime + 0.35, splitTime - 0.04),
          text: parsedA.text,
          speaker: parsedA.speaker,
        });
      }
      if (parsedB.text) {
        out.push({
          startTime: splitTime,
          endTime: Math.max(splitTime + 0.35, line.endTime),
          text: parsedB.text,
          speaker: parsedB.speaker,
        });
      }
      continue;
    }

    out.push(line);
  }
  return out;
}

function deduplicateSubtitleLines(lines: ParsedSubtitleLine[]): ParsedSubtitleLine[] {
  const sorted = [...lines].sort((a, b) => a.startTime - b.startTime || a.endTime - b.endTime);
  const out: ParsedSubtitleLine[] = [];
  for (const line of sorted) {
    if (!line.text || /^[♪♫\s.,…\-–—]+$/.test(line.text)) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.text.toLowerCase() === line.text.toLowerCase() &&
      Math.abs(prev.startTime - line.startTime) < 0.35
    ) {
      prev.endTime = Math.max(prev.endTime, line.endTime);
      if (!prev.speaker && line.speaker) prev.speaker = line.speaker;
      continue;
    }
    out.push(line);
  }
  return out;
}

function filterAdLines(lines: ParsedSubtitleLine[]): ParsedSubtitleLine[] {
  return deduplicateSubtitleLines(
    expandDualSpeakerBlocks(lines.filter((line) => !SUBTITLE_AD_PATTERN.test(line.text)))
  );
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
      const extracted = extractInlineSpeaker(text);
      results.push({ startTime, endTime, text: extracted.text, speaker: extracted.speaker });
    }
  }
  return results.sort((a, b) => a.startTime - b.startTime);
}

function parseAss(content: string): ParsedSubtitleLine[] {
  const lines = content.split('\n');
  let formatCols: string[] = [];
  let startIdx = 1;
  let endIdx = 2;
  let styleIdx = 3;
  let nameIdx = 4;
  let textIdx = -1;
  const results: ParsedSubtitleLine[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^format\s*:/i.test(trimmed) && formatCols.length === 0 && /start/i.test(trimmed)) {
      formatCols = trimmed
        .replace(/^format\s*:/i, '')
        .split(',')
        .map((c) => c.trim().toLowerCase());
      startIdx = formatCols.indexOf('start') >= 0 ? formatCols.indexOf('start') : 1;
      endIdx = formatCols.indexOf('end') >= 0 ? formatCols.indexOf('end') : 2;
      styleIdx = formatCols.indexOf('style') >= 0 ? formatCols.indexOf('style') : 3;
      nameIdx = formatCols.indexOf('name') >= 0 ? formatCols.indexOf('name') : 4;
      textIdx = formatCols.indexOf('text');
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

      const resolvedTextIdx = textIdx >= 0 ? textIdx : parts.length - 1;
      const rawText = parts[resolvedTextIdx] || '';
      const styleName = (parts[styleIdx] || '').trim();
      const rawName = (parts[nameIdx] || '').trim();

      // Skip ASS vector drawings (\p1 .. \p9), positioned signs/typesetting, and OP/ED/karaoke styles
      if (/\{[^}]*\\p[1-9]\b/i.test(rawText)) continue;
      if (styleName && ASS_NON_DIALOGUE_STYLE_RE.test(styleName)) continue;
      if (rawName && ASS_NON_DIALOGUE_STYLE_RE.test(rawName)) continue;
      if (/\{[^}]*\\(?:pos|move|org)\(/i.test(rawText) && !rawName && rawText.length < 90) {
        continue;
      }

      const startTime = parseTimestamp(parts[startIdx] || '0');
      const endTime = parseTimestamp(parts[endIdx] || '0');
      const stripped = stripSubtitleMarkup(rawText);

      if (stripped && endTime > startTime) {
        const inline = extractInlineSpeaker(stripped);
        let speaker = cleanSpeakerCandidate(rawName) || inline.speaker;
        // Some fansubs put character names in the Style column when Name is empty
        if (!speaker && styleName && !ASS_NON_DIALOGUE_STYLE_RE.test(styleName)) {
          const styleAsSpeaker = cleanSpeakerCandidate(styleName);
          if (
            styleAsSpeaker &&
            !/^(main|default|alt|sub|rus|eng|jp|dialogue|italics|top|bottom|overlap|narrat)/i.test(
              styleAsSpeaker
            )
          ) {
            speaker = styleAsSpeaker;
          }
        }
        results.push({
          startTime,
          endTime,
          text: inline.text,
          speaker,
        });
      }
    }
  }
  return results.sort((a, b) => a.startTime - b.startTime);
}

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
      if (TIMING_LINE_REGEX.test(nextTrimmed)) {
        break;
      }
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

    const stripped = stripSubtitleMarkup(bodyLines.join('\n'));
    if (!stripped || !(endTime > startTime)) continue;

    const vttVoiceMatch = bodyLines[0]?.match(/^<v(?:\.[^>\s]+)?\s+([^>]+)>/i);
    const vttSpeaker = vttVoiceMatch ? cleanSpeakerCandidate(vttVoiceMatch[1]) : undefined;
    const inline = extractInlineSpeaker(stripped);

    results.push({
      startTime,
      endTime,
      text: inline.text,
      speaker: vttSpeaker || inline.speaker,
    });
  }

  return results.sort((a, b) => a.startTime - b.startTime);
}

export function parseSubtitleFile(rawText: string): ParsedSubtitleLine[] {
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  if (/\[events\]/i.test(normalized) && /dialogue\s*:/i.test(normalized)) {
    const assLines = filterAdLines(parseAss(normalized));
    if (assLines.length > 0) return assLines;
  }

  const srtLines = filterAdLines(parseSrtOrVtt(normalized));
  if (srtLines.length > 0) return srtLines;

  return filterAdLines(parseMicroDvd(normalized));
}
