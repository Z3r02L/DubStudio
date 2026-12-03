import { useEffect, useRef } from 'react';
import { Character, DubProject } from '../types/studio';
import { EditorLayoutPreset, PLAYBACK_RATES } from '../components/VideoMonitor';

export interface UseStudioHotkeysParams {
  disabled: boolean;
  activeTab: string;
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  originalVolume: number;
  dubVolume: number;
  selectedCueId: string | null;
  characters: Character[];
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  setProject: React.Dispatch<React.SetStateAction<DubProject>>;
  handleTogglePlay: () => void;
  handleSeek: (timeSec: number) => void;
  handleStepCue: (direction: -1 | 1) => void;
  handlePlaybackRateChange: (rate: number) => void;
  handleOriginalVolumeChange: (v: number) => void;
  handleDubVolumeChange: (v: number) => void;
  handleToggleOriginalMute: () => void;
  handleToggleDubMute: () => void;
  handleToggleFullscreen: () => void;
  handleToggleMicRecord: () => void;
  handleEditorLayoutChange: (layout: EditorLayoutPreset, withOsd?: boolean) => void;
  showOsd: (label: string, detail?: string) => void;
  notify: (message: string) => void;
}

/**
 * Registers layout-independent (KeyboardEvent.code) studio hotkeys once via a live ref
 * so 60fps currentTime updates never tear down and rebind the global keydown listener.
 */
export function useStudioHotkeys(params: UseStudioHotkeysParams) {
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const p = paramsRef.current;
      if (p.disabled) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        targetEl?.isContentEditable
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey) return;

      // Alt+1 / Alt+2 / Alt+3: Switch Montage UI layout presets
      if (e.altKey && p.activeTab === 'editor') {
        if (e.code === 'Digit1') {
          e.preventDefault();
          p.handleEditorLayoutChange('watch', true);
        } else if (e.code === 'Digit2') {
          e.preventDefault();
          p.handleEditorLayoutChange('balanced', true);
        } else if (e.code === 'Digit3') {
          e.preventDefault();
          p.handleEditorLayoutChange('montage', true);
        }
        return;
      }

      if (e.altKey) return;

      switch (e.code) {
        case 'Space':
        case 'KeyK': {
          e.preventDefault();
          const nextPlaying = !p.isPlaying;
          p.handleTogglePlay();
          p.showOsd(nextPlaying ? 'Воспроизведение' : 'Пауза');
          break;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          const step = e.shiftKey ? 1 : 5;
          p.handleSeek(p.currentTime - step);
          p.showOsd('Перемотка', `−${step}с`);
          break;
        }
        case 'ArrowRight': {
          e.preventDefault();
          const step = e.shiftKey ? 1 : 5;
          p.handleSeek(p.currentTime + step);
          p.showOsd('Перемотка', `+${step}с`);
          break;
        }
        case 'KeyJ': {
          e.preventDefault();
          p.handleSeek(p.currentTime - 10);
          p.showOsd('Перемотка', '−10с');
          break;
        }
        case 'KeyL': {
          e.preventDefault();
          p.handleSeek(p.currentTime + 10);
          p.showOsd('Перемотка', '+10с');
          break;
        }
        case 'Comma': {
          e.preventDefault();
          if (e.shiftKey) {
            const idx = PLAYBACK_RATES.indexOf(
              p.playbackRate as (typeof PLAYBACK_RATES)[number]
            );
            const nextRate = PLAYBACK_RATES[Math.max(0, (idx === -1 ? 2 : idx) - 1)];
            p.handlePlaybackRateChange(nextRate);
          } else {
            if (p.isPlaying) p.setIsPlaying(false);
            p.handleSeek(p.currentTime - 1 / 24);
            p.showOsd('Кадр', '−1');
          }
          break;
        }
        case 'Period': {
          e.preventDefault();
          if (e.shiftKey) {
            const idx = PLAYBACK_RATES.indexOf(
              p.playbackRate as (typeof PLAYBACK_RATES)[number]
            );
            const nextRate =
              PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, (idx === -1 ? 2 : idx) + 1)];
            p.handlePlaybackRateChange(nextRate);
          } else {
            if (p.isPlaying) p.setIsPlaying(false);
            p.handleSeek(p.currentTime + 1 / 24);
            p.showOsd('Кадр', '+1');
          }
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          if (e.shiftKey) {
            const next = Number(Math.min(1.5, p.dubVolume + 0.05).toFixed(2));
            p.handleDubVolumeChange(next);
            p.showOsd('Озвучка', `${Math.round(next * 100)}%`);
          } else {
            const next = Number(Math.min(1, p.originalVolume + 0.05).toFixed(2));
            p.handleOriginalVolumeChange(next);
            p.showOsd('Оригинал', `${Math.round(next * 100)}%`);
          }
          break;
        }
        case 'ArrowDown': {
          e.preventDefault();
          if (e.shiftKey) {
            const next = Number(Math.max(0, p.dubVolume - 0.05).toFixed(2));
            p.handleDubVolumeChange(next);
            p.showOsd('Озвучка', `${Math.round(next * 100)}%`);
          } else {
            const next = Number(Math.max(0, p.originalVolume - 0.05).toFixed(2));
            p.handleOriginalVolumeChange(next);
            p.showOsd('Оригинал', `${Math.round(next * 100)}%`);
          }
          break;
        }
        case 'KeyM': {
          e.preventDefault();
          if (e.shiftKey) {
            p.handleToggleDubMute();
          } else {
            p.handleToggleOriginalMute();
          }
          break;
        }
        case 'BracketLeft': {
          e.preventDefault();
          p.handleStepCue(-1);
          p.showOsd('Реплика', 'Предыдущая');
          break;
        }
        case 'BracketRight': {
          e.preventDefault();
          p.handleStepCue(1);
          p.showOsd('Реплика', 'Следующая');
          break;
        }
        case 'KeyF': {
          if (p.activeTab === 'editor') {
            e.preventDefault();
            p.handleToggleFullscreen();
          }
          break;
        }
        case 'KeyR': {
          if (p.activeTab === 'editor' && !e.shiftKey) {
            e.preventDefault();
            p.handleToggleMicRecord();
          }
          break;
        }
        default: {
          if (!e.shiftKey && e.code.startsWith('Digit') && p.selectedCueId) {
            const digit = Number(e.code.replace('Digit', ''));
            if (digit >= 1 && digit <= 9) {
              const targetChar = p.characters[digit - 1];
              if (targetChar) {
                const cueId = p.selectedCueId;
                p.setProject((prev) => ({
                  ...prev,
                  cues: prev.cues.map((c) =>
                    c.id === cueId ? { ...c, characterId: targetChar.id } : c
                  ),
                }));
                p.notify(`Реплика назначена персонажу «${targetChar.name}» (клавиша ${digit}).`);
              }
            }
          }
          break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
