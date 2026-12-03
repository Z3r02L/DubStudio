import React, { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  X,
  FileText,
  Table,
  Layers,
  Music,
  Film,
  Download,
  Upload,
  Loader2,
} from 'lucide-react';
import { DubProject, FALLBACK_STORYBOARD_FRAMES } from '../types/studio';
import {
  exportCastingScriptCsv,
  exportToAss,
  exportToSrt,
  triggerFileDownload,
} from '../utils/subtitles';
import {
  getAudibleTracks,
  loadAudioBlob,
  MixableAudioItem,
  renderMixedWav,
} from '../utils/audioDb';

interface ExportStudioModalProps {
  project: DubProject;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  originalVolume: number;
  dubVolume: number;
  onClose: () => void;
  onImportProjectJson: (project: DubProject) => void;
  onNotify: (msg: string) => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export const ExportStudioModal: React.FC<ExportStudioModalProps> = ({
  project,
  videoRef,
  originalVolume,
  dubVolume,
  onClose,
  onImportProjectJson,
  onNotify,
}) => {
  const [includeSpeakerInSrt, setIncludeSpeakerInSrt] = useState(true);
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [renderProgress, setRenderProgress] = useState<number>(0);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const safeSlug = (project.meta.titleEn || project.meta.titleRu || 'dubdesk')
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '_')
    .slice(0, 40);

  const collectMixableItems = (): MixableAudioItem[] => {
    const items: MixableAudioItem[] = [];
    const audibleSessionTracks = getAudibleTracks(project.audioTracks);
    for (const tr of audibleSessionTracks) {
      items.push({
        blobId: tr.id,
        startSec: tr.startTime + tr.offsetMs / 1000,
        volume: tr.volume * dubVolume,
      });
    }
    const hasSoloChar = project.characters.some((c) => c.solo);
    const charMap = new Map(project.characters.map((c) => [c.id, c]));
    for (const cue of project.cues) {
      if (!cue.activeTakeId) continue;
      const ch = charMap.get(cue.characterId);
      if (ch && (hasSoloChar ? !ch.solo : ch.muted)) continue;
      items.push({
        blobId: cue.activeTakeId,
        startSec: cue.startTime,
        volume: dubVolume,
      });
    }
    return items;
  };

  const handleExportStemsZip = async () => {
    setBusyTask('stems');
    try {
      const zip = new JSZip();
      let count = 0;

      for (const tr of project.audioTracks) {
        const blob = await loadAudioBlob(tr.id);
        if (!blob) continue;
        const ext = blob.type.includes('wav') ? 'wav' : blob.type.includes('ogg') ? 'ogg' : 'webm';
        const cleanName = tr.speakerName.replace(/[^a-z0-9а-яё _-]+/gi, '_');
        zip.file(`discord_tracks/${cleanName}_offset_${tr.offsetMs}ms.${ext}`, blob);
        count++;
      }

      const charMap = new Map(project.characters.map((c) => [c.id, c]));
      for (let i = 0; i < project.cues.length; i++) {
        const cue = project.cues[i];
        if (!cue.activeTakeId) continue;
        const blob = await loadAudioBlob(cue.activeTakeId);
        if (!blob) continue;
        const chName = (charMap.get(cue.characterId)?.name || 'character').replace(/[^a-z0-9а-яё _-]+/gi, '_');
        zip.file(`cue_takes/${String(i + 1).padStart(3, '0')}_${chName}.webm`, blob);
        count++;
      }

      if (count === 0) {
        onNotify('Пока нет записанных аудиодорожек или дублей для экспорта стемов.');
        return;
      }

      // Include timing manifest JSON for easy Premiere/DaVinci import
      zip.file(
        'stems_manifest.json',
        JSON.stringify(
          {
            episode: project.meta,
            tracks: project.audioTracks.map((t) => ({
              speakerName: t.speakerName,
              startTimeSec: t.startTime,
              offsetMs: t.offsetMs,
              volume: t.volume,
              durationSec: t.durationSec,
            })),
          },
          null,
          2
        )
      );

      const content = await zip.generateAsync({ type: 'blob' });
      triggerFileDownload(content, `${safeSlug}_stems.zip`, 'application/zip');
      onNotify(`ZIP-архив из ${count} раздельных дорожек скачан.`);
    } finally {
      setBusyTask(null);
    }
  };

  const handleExportMixedWav = async () => {
    const items = collectMixableItems();
    if (items.length === 0) {
      onNotify('Нет активных дорожек Discord или записанных дублей для сведения.');
      return;
    }
    setBusyTask('mix');
    try {
      const wavBlob = await renderMixedWav(items, project.durationSec);
      triggerFileDownload(wavBlob, `${safeSlug}_dub_mix.wav`, 'audio/wav');
      onNotify('Сведённый WAV-микс озвучки успешно скачан.');
    } finally {
      setBusyTask(null);
    }
  };

  const handleExportDubbedVideoWebm = async () => {
    setBusyTask('video');
    setRenderProgress(0);
    try {
      const renderLen = Math.min(project.durationSec, 90);
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Preload fallback storyboard images if no HTML video is loaded
      const loadedFrames: HTMLImageElement[] = [];
      if (!project.videoUrl) {
        for (const src of FALLBACK_STORYBOARD_FRAMES) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = src;
          await new Promise<void>((res) => {
            img.onload = () => res();
            img.onerror = () => res();
          });
          loadedFrames.push(img);
        }
      }

      // Prepare live Web Audio mix destination
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();

      const items = collectMixableItems();
      const mixStartCtxTime = audioCtx.currentTime + 0.1;

      for (const item of items) {
        const blob = await loadAudioBlob(item.blobId);
        if (!blob) continue;
        try {
          const decoded = await audioCtx.decodeAudioData((await blob.arrayBuffer()).slice(0));
          const src = audioCtx.createBufferSource();
          src.buffer = decoded;
          const gain = audioCtx.createGain();
          gain.gain.value = item.volume;
          src.connect(gain);
          gain.connect(dest);
          if (item.startSec >= 0) {
            src.start(mixStartCtxTime + item.startSec);
          } else {
            src.start(mixStartCtxTime, Math.abs(item.startSec));
          }
        } catch {
          // ignore
        }
      }

      const canvasStream = canvas.captureStream(24);
      const combinedStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';
      const recorder = new MediaRecorder(combinedStream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const videoEl = videoRef.current;
      if (videoEl && project.videoUrl) {
        videoEl.currentTime = 0;
        videoEl.volume = originalVolume;
        try {
          await videoEl.play();
        } catch {
          // ignore autoplay restriction
        }
      }

      recorder.start(250);
      const startedAt = performance.now();
      const charMap = new Map(project.characters.map((c) => [c.id, c]));
      const actorMap = new Map(project.actors.map((a) => [a.id, a]));
      const style = project.subtitleStyle;

      await new Promise<void>((resolve) => {
        const drawFrame = () => {
          const elapsed = (performance.now() - startedAt) / 1000;
          setRenderProgress(Math.min(100, Math.round((elapsed / renderLen) * 100)));

          ctx.fillStyle = '#07080B';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          if (videoEl && project.videoUrl && videoEl.readyState >= 2) {
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
          } else if (loadedFrames.length > 0) {
            const frame = loadedFrames[Math.floor(elapsed / 24) % loadedFrames.length];
            if (frame.complete && frame.naturalWidth > 0) {
              ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
            }
          }

          // Subtle gradient scrim
          const grad = ctx.createLinearGradient(0, canvas.height * 0.65, 0, canvas.height);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, 'rgba(0,0,0,0.72)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, canvas.height * 0.65, canvas.width, canvas.height * 0.35);

          // Draw active styled subtitle
          const activeCue = project.cues.find((c) => elapsed >= c.startTime && elapsed <= c.endTime);
          if (activeCue) {
            const ch = charMap.get(activeCue.characterId);
            const actor = ch?.actorId ? actorMap.get(ch.actorId) : undefined;
            const yBase = canvas.height * (1 - style.bottomOffset / 100);
            const fontPx = Math.round(style.fontSize * 1.15);
            ctx.font = `${style.fontWeight} ${fontPx}px ${style.fontFamily}`;
            ctx.textAlign = style.textAlign;
            const xAnchor =
              style.textAlign === 'left'
                ? 80
                : style.textAlign === 'right'
                  ? canvas.width - 80
                  : canvas.width / 2;

            const lines = activeCue.text.split('\n');
            const lineH = fontPx * style.lineHeight;
            const totalH = lines.length * lineH;

            if (style.bgMode !== 'none') {
              const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
              const boxW = maxW + style.bgPaddingX * 2;
              const boxH = totalH + style.bgPaddingY * 2;
              const boxX =
                style.textAlign === 'left'
                  ? xAnchor - style.bgPaddingX
                  : style.textAlign === 'right'
                    ? xAnchor - maxW - style.bgPaddingX
                    : xAnchor - boxW / 2;
              ctx.fillStyle = hexToRgba(style.bgColor, style.bgOpacity);
              ctx.beginPath();
              ctx.roundRect(boxX, yBase - totalH - style.bgPaddingY, boxW, boxH, style.bgRadius);
              ctx.fill();
            }

            if (style.showSpeakerName && ch) {
              ctx.font = `600 ${Math.round(fontPx * 0.55)}px ${style.fontFamily}`;
              ctx.fillStyle = style.speakerColorFromTrack ? actor?.color || ch.color : '#E6EAF2';
              ctx.fillText(ch.name, xAnchor, yBase - totalH - style.bgPaddingY - 8);
              ctx.font = `${style.fontWeight} ${fontPx}px ${style.fontFamily}`;
            }

            const cueTextColor =
              (style.textColorFromActor ?? true) && actor ? actor.color : style.textColor;
            const useActorShadow = (style.shadowColorFromActor ?? false) && Boolean(actor);
            const cueShadowColor = useActorShadow && actor ? actor.color : style.shadowColor;
            const cueShadowBlur = useActorShadow
              ? Math.max(style.shadowBlur, (style.outlineEnabled ? style.outlineWidth * 2 : 0) + 8)
              : style.shadowBlur;

            lines.forEach((line, idx) => {
              const ly = yBase - (lines.length - 1 - idx) * lineH;
              if (style.shadowEnabled) {
                ctx.shadowColor = hexToRgba(
                  cueShadowColor,
                  useActorShadow ? Math.max(0.75, style.shadowOpacity) : style.shadowOpacity
                );
                ctx.shadowBlur = cueShadowBlur;
                ctx.shadowOffsetX = style.shadowOffsetX;
                ctx.shadowOffsetY = style.shadowOffsetY;
              } else {
                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;
              }
              if (style.outlineEnabled && style.outlineWidth > 0) {
                ctx.strokeStyle = style.outlineColor;
                ctx.lineWidth = style.outlineWidth * 2;
                ctx.lineJoin = 'round';
                ctx.strokeText(line, xAnchor, ly);
              }
              ctx.fillStyle = cueTextColor;
              ctx.fillText(line, xAnchor, ly);
            });
            ctx.shadowColor = 'transparent';
          }

          if (elapsed >= renderLen) {
            recorder.stop();
            resolve();
            return;
          }
          requestAnimationFrame(drawFrame);
        };
        requestAnimationFrame(drawFrame);
      });

      if (videoEl && project.videoUrl) videoEl.pause();
      await audioCtx.close();

      await new Promise<void>((res) => {
        recorder.onstop = () => res();
        if (recorder.state === 'inactive') res();
      });

      const webmBlob = new Blob(chunks, { type: 'video/webm' });
      triggerFileDownload(webmBlob, `${safeSlug}_dubbed_memory.webm`, 'video/webm');
      onNotify('Памятное видео (.webm) с переозвучкой и субтитрами сохранено!');
    } catch {
      onNotify('Не удалось записать видео в этом браузере. Попробуйте экспорт WAV-дорожек и ASS-субтитров.');
    } finally {
      setBusyTask(null);
      setRenderProgress(0);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-[680px] bg-[#14171D] border border-[#323948] rounded shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#252A35] flex items-center justify-between">
          <div>
            <h2 className="font-display font-semibold text-base text-[#E6EAF2]">
              Экспорт субтитров, дорожек и видео
            </h2>
            <p className="text-xs text-[#9BA4B5]">
              {project.meta.titleRu || project.meta.titleEn} · S{String(project.meta.season).padStart(2, '0')}E
              {String(project.meta.episode).padStart(2, '0')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#9BA4B5] hover:text-[#E6EAF2] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
          {/* Subtitles & Casting Sheet */}
          <div className="space-y-2">
            <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
              Субтитры и монтажный лист ролей
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const ass = exportToAss(
                    project.meta.titleRu || project.meta.titleEn,
                    project.cues,
                    project.characters,
                    project.subtitleStyle,
                    project.actors
                  );
                  triggerFileDownload(ass, `${safeSlug}.ass`, 'text/plain;charset=utf-8');
                  onNotify('Файл .ass со стилями шрифта, тени и подложки скачан.');
                }}
                className="p-3.5 bg-[#0D0F13] border border-[#252A35] hover:border-amber-500 rounded text-left space-y-1.5 transition-colors"
              >
                <FileText className="w-4 h-4 text-amber-400" />
                <div className="font-semibold text-[#E6EAF2]">Субтитры .ASS</div>
                <p className="text-[11px] text-[#6C7486]">
                  Сохраняет шрифт, цвет, обводку, тень, фон и имена героев.
                </p>
              </button>

              <div className="p-3.5 bg-[#0D0F13] border border-[#252A35] rounded text-left space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    const srt = exportToSrt(project.cues, project.characters, includeSpeakerInSrt);
                    triggerFileDownload(srt, `${safeSlug}.srt`, 'text/plain;charset=utf-8');
                    onNotify('Файл .srt успешно скачан.');
                  }}
                  className="w-full text-left space-y-1.5 group"
                >
                  <FileText className="w-4 h-4 text-sky-400" />
                  <div className="font-semibold text-[#E6EAF2] group-hover:text-amber-300">
                    Субтитры .SRT
                  </div>
                </button>
                <label className="flex items-center gap-1.5 text-[11px] text-[#9BA4B5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSpeakerInSrt}
                    onChange={(e) => setIncludeSpeakerInSrt(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>Префикс «Имя: »</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  const csv = exportCastingScriptCsv(project.cues, project.characters, project.actors);
                  triggerFileDownload(csv, `${safeSlug}_casting_script.csv`, 'text/csv;charset=utf-8');
                  onNotify('Монтажный лист ролей (.csv) скачан.');
                }}
                className="p-3.5 bg-[#0D0F13] border border-[#252A35] hover:border-amber-500 rounded text-left space-y-1.5 transition-colors"
              >
                <Table className="w-4 h-4 text-emerald-400" />
                <div className="font-semibold text-[#E6EAF2]">Монтажный лист .CSV</div>
                <p className="text-[11px] text-[#6C7486]">
                  Таймкоды, персонажи, актёры, статусы дублей и заметки.
                </p>
              </button>
            </div>
          </div>

          {/* Discord Multi-Track Stems & Dubbed Video */}
          <div className="space-y-2 pt-3 border-t border-[#252A35]">
            <h3 className="font-display font-semibold text-[#E6EAF2] text-[13px]">
              Аудиодорожки Discord и памятное видео с переозвучкой
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={busyTask !== null}
                onClick={() => void handleExportStemsZip()}
                className="p-3.5 bg-[#0D0F13] border border-[#252A35] hover:border-amber-500 disabled:opacity-50 rounded text-left space-y-1.5 transition-colors"
              >
                {busyTask === 'stems' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                ) : (
                  <Layers className="w-4 h-4 text-amber-400" />
                )}
                <div className="font-semibold text-[#E6EAF2]">Дорожки (ZIP)</div>
                <p className="text-[11px] text-[#6C7486]">
                  Каждый друг в отдельном WAV + манифест сдвигов для Premiere / DaVinci.
                </p>
              </button>

              <button
                type="button"
                disabled={busyTask !== null}
                onClick={() => void handleExportMixedWav()}
                className="p-3.5 bg-[#0D0F13] border border-[#252A35] hover:border-amber-500 disabled:opacity-50 rounded text-left space-y-1.5 transition-colors"
              >
                {busyTask === 'mix' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                ) : (
                  <Music className="w-4 h-4 text-emerald-400" />
                )}
                <div className="font-semibold text-[#E6EAF2]">Общий микс .WAV</div>
                <p className="text-[11px] text-[#6C7486]">
                  Все активные дорожки Discord и дубли с учётом громкости и сдвигов.
                </p>
              </button>

              <button
                type="button"
                disabled={busyTask !== null}
                onClick={() => void handleExportDubbedVideoWebm()}
                className="p-3.5 bg-[#0D0F13] border border-[#252A35] hover:border-amber-500 disabled:opacity-50 rounded text-left space-y-1.5 transition-colors"
              >
                {busyTask === 'video' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                ) : (
                  <Film className="w-4 h-4 text-rose-400" />
                )}
                <div className="font-semibold text-[#E6EAF2]">
                  {busyTask === 'video' ? `Рендер ${renderProgress}%` : 'Видео с озвучкой .WebM'}
                </div>
                <p className="text-[11px] text-[#6C7486]">
                  Кадр + ваши субтитры + голоса компании (до 90 с в браузере).
                </p>
              </button>
            </div>
          </div>

          {/* Project Backup JSON */}
          <div className="pt-3 border-t border-[#252A35] flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-[#9BA4B5]">
              Резервная копия проекта (роли, актёры, реплики, пресеты субтитров)
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  file.text().then((txt) => {
                    try {
                      const parsed = JSON.parse(txt) as DubProject;
                      if (parsed && Array.isArray(parsed.cues) && Array.isArray(parsed.characters)) {
                        onImportProjectJson(parsed);
                        onClose();
                      } else {
                        onNotify('Файл не является корректным проектом DubDesk Studio.');
                      }
                    } catch {
                      onNotify('Не удалось прочитать JSON-файл проекта.');
                    }
                  });
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F28] border border-[#252A35] hover:text-[#E6EAF2] text-[#9BA4B5] rounded"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Открыть JSON</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerFileDownload(
                    JSON.stringify({ ...project, videoUrl: null }, null, 2),
                    `${safeSlug}_project.json`,
                    'application/json'
                  );
                  onNotify('Резервная копия проекта (.json) сохранена.');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F28] border border-[#323948] hover:border-amber-500 text-[#E6EAF2] rounded"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Сохранить JSON</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
