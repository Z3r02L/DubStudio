import {
  Character,
  CueLine,
  SUBTITLE_FONT_OPTIONS,
  SubtitleStyle,
  VoiceActor,
} from '../types/studio';
import { formatTimecode } from './subtitleParser';

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function exportToSrt(
  cues: CueLine[],
  characters: Character[],
  includeSpeakerPrefix: boolean
): string {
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
  const outline =
    style.bgMode !== 'none'
      ? Math.max(4, Math.round(style.bgPaddingY * 0.8))
      : style.outlineEnabled
        ? style.outlineWidth
        : 0;
  const shadow = style.shadowEnabled
    ? Math.round(Math.hypot(style.shadowOffsetX, style.shadowOffsetY))
    : 0;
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
    [
      '#',
      'Начало',
      'Конец',
      'Длительность (с)',
      'Персонаж',
      'Актёр озвучки',
      'Статус дубля',
      'Текст (основной)',
      'Текст (оригинал)',
      'Заметка',
    ].join(','),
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

export function triggerFileDownload(
  content: Blob | string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
) {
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
