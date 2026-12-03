import React, { useEffect, useRef, useState } from 'react';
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
import { DubProject } from '../types/studio';
import {
  exportCastingScriptCsv,
  exportToAss,
  exportToSrt,
  triggerFileDownload,
} from '../utils/subtitles';
import {
  buildProjectSlug,
  exportDubbedVideoWebmFile,
  exportMixedWavFile,
  exportStemsZipArchive,
} from '../utils/exportMedia';

interface ExportStudioModalProps {
  project: DubProject;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  originalVolume: number;
  dubVolume: number;
  onClose: () => void;
  onImportProjectJson: (project: DubProject) => void;
  onNotify: (msg: string) => void;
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyTask) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busyTask, onClose]);

  const safeSlug = buildProjectSlug(project);

  const handleExportStemsZip = async () => {
    setBusyTask('stems');
    try {
      const count = await exportStemsZipArchive(project, safeSlug);
      if (count === 0) {
        onNotify('Пока нет записанных аудиодорожек или дублей для экспорта стемов.');
      } else {
        onNotify(`ZIP-архив из ${count} раздельных дорожек скачан.`);
      }
    } finally {
      setBusyTask(null);
    }
  };

  const handleExportMixedWav = async () => {
    setBusyTask('mix');
    try {
      const ok = await exportMixedWavFile(project, dubVolume, safeSlug);
      if (!ok) {
        onNotify('Нет активных дорожек Discord или записанных дублей для сведения.');
      } else {
        onNotify('Сведённый WAV-микс озвучки успешно скачан.');
      }
    } finally {
      setBusyTask(null);
    }
  };

  const handleExportDubbedVideoWebm = async () => {
    setBusyTask('video');
    setRenderProgress(0);
    try {
      await exportDubbedVideoWebmFile({
        project,
        videoEl: videoRef.current,
        originalVolume,
        dubVolume,
        safeSlug,
        onProgress: setRenderProgress,
      });
      onNotify('Памятное видео (.webm) с переозвучкой и субтитрами сохранено!');
    } catch {
      onNotify(
        'Не удалось записать видео в этом браузере. Попробуйте экспорт WAV-дорожек и ASS-субтитров.'
      );
    } finally {
      setBusyTask(null);
      setRenderProgress(0);
    }
  };

  const activeTakesCount = project.cues.filter((c) => Boolean(c.activeTakeId)).length;

  return (
    <div
      onClick={() => {
        if (!busyTask) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Экспорт субтитров, дорожек и видео"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[680px] bg-[#14171D] border border-[#323948] rounded shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#252A35] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-base text-[#E6EAF2]">
              Экспорт субтитров, дорожек и видео
            </h2>
            <p className="text-xs text-[#9BA4B5] truncate">
              {project.meta.titleRu || project.meta.titleEn} · S
              {String(project.meta.season).padStart(2, '0')}E
              {String(project.meta.episode).padStart(2, '0')} · {project.cues.length} реплик ·{' '}
              {project.audioTracks.length} треков · {activeTakesCount} дублей
            </p>
          </div>
          <button
            type="button"
            disabled={busyTask !== null}
            onClick={onClose}
            className="p-1.5 text-[#9BA4B5] hover:text-[#E6EAF2] disabled:opacity-40 rounded"
            aria-label="Закрыть окно экспорта"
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
                <div className="font-semibold text-[#E6EAF2] font-mono-tabular">
                  {busyTask === 'video' ? `Рендер ${renderProgress}%` : 'Видео с озвучкой .WebM'}
                </div>
                <p className="text-[11px] text-[#6C7486]">
                  Кадр + ваши субтитры + голоса компании (до 90 с в браузере).
                </p>
              </button>
            </div>

            {busyTask === 'video' && (
              <div className="h-1.5 bg-[#0D0F13] border border-[#252A35] rounded overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-150"
                  style={{ width: `${renderProgress}%` }}
                />
              </div>
            )}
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
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F28] border border-[#252A35] hover:text-[#E6EAF2] text-[#9BA4B5] rounded whitespace-nowrap"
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
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F28] border border-[#323948] hover:border-amber-500 text-[#E6EAF2] rounded whitespace-nowrap"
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
