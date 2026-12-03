import React, { useMemo } from 'react';
import { Character, CueLine, SubtitleStyle, VoiceActor } from '../../types/studio';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function buildSubtitleTextShadow(
  style: SubtitleStyle,
  shadowColorOverride?: string
): string {
  const shadows: string[] = [];

  if (style.outlineEnabled && style.outlineWidth > 0) {
    const w = style.outlineWidth;
    const c = style.outlineColor;
    // 8-point crisp outline without stroke artifacts on Cyrillic glyphs
    const offsets = [
      [-w, 0],
      [w, 0],
      [0, -w],
      [0, w],
      [-w * 0.72, -w * 0.72],
      [w * 0.72, -w * 0.72],
      [-w * 0.72, w * 0.72],
      [w * 0.72, w * 0.72],
    ];
    for (const [ox, oy] of offsets) {
      shadows.push(`${ox.toFixed(1)}px ${oy.toFixed(1)}px 0px ${c}`);
    }
  }

  if (style.shadowEnabled) {
    const activeColor = shadowColorOverride || style.shadowColor;
    if (shadowColorOverride) {
      const clearBlur = Math.max(
        style.shadowBlur,
        (style.outlineEnabled ? style.outlineWidth * 2 : 0) + 8
      );
      const glowAlpha = Math.max(0.65, style.shadowOpacity);
      shadows.push(
        `${style.shadowOffsetX}px ${style.shadowOffsetY}px ${clearBlur}px ${hexToRgba(
          activeColor,
          Math.max(0.75, style.shadowOpacity)
        )}`,
        `0px 0px ${Math.max(10, clearBlur + 2)}px ${hexToRgba(activeColor, glowAlpha)}`
      );
    } else {
      shadows.push(
        `${style.shadowOffsetX}px ${style.shadowOffsetY}px ${style.shadowBlur}px ${hexToRgba(
          activeColor,
          style.shadowOpacity
        )}`
      );
    }
  }

  return shadows.length > 0 ? shadows.join(', ') : 'none';
}

interface SubtitleOverlayProps {
  activeCue: CueLine;
  activeChar: Character | null;
  activeActor: VoiceActor | null;
  subtitleStyle: SubtitleStyle;
  scaledFontSize: number;
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = React.memo(
  ({ activeCue, activeChar, activeActor, subtitleStyle, scaledFontSize }) => {
    const activeShadowColor =
      (subtitleStyle.shadowColorFromActor ?? false) && activeActor ? activeActor.color : undefined;

    const textShadow = useMemo(
      () => buildSubtitleTextShadow(subtitleStyle, activeShadowColor),
      [subtitleStyle, activeShadowColor]
    );
    const bgRgba = useMemo(
      () => hexToRgba(subtitleStyle.bgColor, subtitleStyle.bgOpacity),
      [subtitleStyle.bgColor, subtitleStyle.bgOpacity]
    );

    const alignClass =
      subtitleStyle.textAlign === 'left'
        ? 'items-start text-left'
        : subtitleStyle.textAlign === 'right'
          ? 'items-end text-right'
          : 'items-center text-center';

    const secondaryShadow = activeShadowColor
      ? `0 1px 6px ${hexToRgba(activeShadowColor, Math.max(0.7, subtitleStyle.shadowOpacity))}`
      : '0 1px 4px rgba(0,0,0,0.9)';

    return (
      <div
        className={`absolute inset-x-0 flex flex-col px-6 pointer-events-none z-10 ${alignClass}`}
        style={{ bottom: `${subtitleStyle.bottomOffset}%` }}
      >
        <div
          className="transition-all duration-100"
          style={{
            maxWidth: `${subtitleStyle.maxWidthPercent}%`,
            backgroundColor: subtitleStyle.bgMode === 'box' ? bgRgba : 'transparent',
            backdropFilter:
              subtitleStyle.bgMode === 'box' && subtitleStyle.bgBlur > 0
                ? `blur(${subtitleStyle.bgBlur}px)`
                : undefined,
            padding:
              subtitleStyle.bgMode === 'box'
                ? `${subtitleStyle.bgPaddingY}px ${subtitleStyle.bgPaddingX}px`
                : 0,
            borderRadius: subtitleStyle.bgMode === 'box' ? `${subtitleStyle.bgRadius}px` : 0,
          }}
        >
          {subtitleStyle.showSpeakerName && activeChar && (
            <div
              className="mb-1 text-xs font-semibold tracking-wide"
              style={{
                color: subtitleStyle.speakerColorFromTrack
                  ? activeActor?.color || activeChar.color
                  : '#E6EAF2',
                textShadow: secondaryShadow,
              }}
            >
              {activeChar.name}
            </div>
          )}

          {subtitleStyle.showSecondaryLang && activeCue.secondaryText && (
            <div
              className="mb-1 opacity-80"
              style={{
                fontFamily: subtitleStyle.fontFamily,
                fontSize: `${Math.max(11, Math.round(scaledFontSize * 0.68))}px`,
                color: '#CBD5E1',
                textShadow: secondaryShadow,
              }}
            >
              {activeCue.secondaryText}
            </div>
          )}

          <div
            style={{
              fontFamily: subtitleStyle.fontFamily,
              fontSize: `${scaledFontSize}px`,
              fontWeight: subtitleStyle.fontWeight,
              letterSpacing: `${subtitleStyle.letterSpacing}px`,
              lineHeight: subtitleStyle.lineHeight,
              color:
                (subtitleStyle.textColorFromActor ?? true) && activeActor
                  ? activeActor.color
                  : subtitleStyle.textColor,
              textShadow,
              whiteSpace: 'pre-wrap',
            }}
          >
            {subtitleStyle.bgMode === 'per-line' ? (
              <span
                style={{
                  backgroundColor: bgRgba,
                  padding: `${subtitleStyle.bgPaddingY}px ${subtitleStyle.bgPaddingX}px`,
                  borderRadius: `${subtitleStyle.bgRadius}px`,
                  boxDecorationBreak: 'clone',
                  WebkitBoxDecorationBreak: 'clone',
                  backdropFilter:
                    subtitleStyle.bgBlur > 0 ? `blur(${subtitleStyle.bgBlur}px)` : undefined,
                }}
              >
                {activeCue.text}
              </span>
            ) : (
              activeCue.text
            )}
          </div>
        </div>
      </div>
    );
  }
);
