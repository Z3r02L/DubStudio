import React, { useMemo, useState } from 'react';
import { Loader2, Download, Globe, Check, Users, PlayCircle, AudioWaveform } from 'lucide-react';
import {
  CatalogCharacter,
  CatalogEpisode,
  CatalogItem,
  OnlineAudioTrack,
  OnlineSubtitleTrack,
  OnlineVideoSource,
} from '../../types/studio';

export interface CatalogSelectedDetails {
  item: CatalogItem;
  episodes: CatalogEpisode[];
  characters: CatalogCharacter[];
}

interface EpisodeDetailsPaneProps {
  details: CatalogSelectedDetails | null;
  loadingDetails: boolean;
  season: number;
  selectedEp: CatalogEpisode;
  subTracks: OnlineSubtitleTrack[];
  loadingSubs: boolean;
  onlineVideos: OnlineVideoSource[];
  selectedVideoId: string;
  loadingVideos: boolean;
  onlineAudioTracks: OnlineAudioTrack[];
  selectedAudioId: string;
  loadingAudio: boolean;
  downloadingSubs: boolean;
  customVideoUrl: string;
  onSeasonChange: (season: number) => void;
  onSelectEpisode: (ep: CatalogEpisode) => void;
  onSelectVideoId: (id: string) => void;
  onSelectAudioId: (id: string) => void;
  onCustomVideoUrlChange: (url: string) => void;
  onLoadBestRuEn: () => void;
  onLoadSingleTrack: (track: OnlineSubtitleTrack) => void;
}

export const EpisodeDetailsPane: React.FC<EpisodeDetailsPaneProps> = ({
  details,
  loadingDetails,
  season,
  selectedEp,
  subTracks,
  loadingSubs,
  onlineVideos,
  selectedVideoId,
  loadingVideos,
  onlineAudioTracks,
  selectedAudioId,
  loadingAudio,
  downloadingSubs,
  customVideoUrl,
  onSeasonChange,
  onSelectEpisode,
  onSelectVideoId,
  onSelectAudioId,
  onCustomVideoUrlChange,
  onLoadBestRuEn,
  onLoadSingleTrack,
}) => {
  const [epFilter, setEpFilter] = useState('');

  const chosenVideo = onlineVideos.find((v) => v.id === selectedVideoId) || onlineVideos[0] || null;
  const chosenAudio = selectedAudioId
    ? onlineAudioTracks.find((a) => a.id === selectedAudioId) || null
    : null;

  const ruCount = useMemo(() => subTracks.filter((t) => t.lang === 'ru').length, [subTracks]);
  const enCount = useMemo(() => subTracks.filter((t) => t.lang === 'en').length, [subTracks]);

  const visibleEpisodes = useMemo(() => {
    if (!details) return [];
    const q = epFilter.trim().toLowerCase();
    if (!q) return details.episodes;
    return details.episodes.filter(
      (ep) => String(ep.number).includes(q) || ep.title.toLowerCase().includes(q)
    );
  }, [details, epFilter]);

  if (loadingDetails || !details) {
    return (
      <div className="lg:col-span-7">
        <div className="h-full min-h-[380px] p-5 bg-[#14171D] border border-[#252A35] rounded space-y-5 animate-pulse">
          <div className="flex gap-4 pb-4 border-b border-[#252A35]">
            <div className="w-20 h-28 rounded bg-[#1B1F28] shrink-0" />
            <div className="flex-1 space-y-2.5 pt-1">
              <div className="h-4 bg-[#1B1F28] rounded w-2/3" />
              <div className="h-3 bg-[#1B1F28] rounded w-1/3" />
              <div className="h-3 bg-[#1B1F28] rounded w-4/5" />
            </div>
          </div>
          <div className="grid grid-cols-6 gap-2">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="h-7 bg-[#1B1F28] rounded" />
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs text-[#9BA4B5] pt-2">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
            <span>Загрузка серий и официального списка персонажей...</span>
          </div>
        </div>
      </div>
    );
  }

  const mCount = details.characters.filter((c) => c.gender === 'male').length;
  const fCount = details.characters.filter((c) => c.gender === 'female').length;

  return (
    <div className="lg:col-span-7">
      <div className="p-5 bg-[#14171D] border border-[#252A35] rounded space-y-5">
        {/* Title Header + Primary Action */}
        <div className="flex gap-4 pb-4 border-b border-[#252A35]">
          {details.item.poster && (
            <img
              src={details.item.poster}
              alt={details.item.titleRu || details.item.titleEn}
              referrerPolicy="no-referrer"
              className="w-20 h-28 object-cover rounded border border-[#252A35] shrink-0"
            />
          )}
          <div className="min-w-0 flex-1 space-y-1.5">
            <h3 className="font-display font-semibold text-base text-[#E6EAF2]">
              {details.item.titleRu || details.item.titleEn}
            </h3>
            <div className="text-xs text-[#9BA4B5] flex flex-wrap items-center gap-2">
              <span>{details.item.titleEn}</span>
              {details.item.imdbId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[#6C7486]">{details.item.imdbId}</span>
                </>
              )}
              {details.item.anidbId && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={`https://anidb.net/anime/${details.item.anidbId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono-tabular text-[#6C7486] hover:text-amber-400 transition-colors"
                  >
                    AniDB #{details.item.anidbId}
                  </a>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA4B5] pt-1">
              <Users className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">
                Персонажей ({details.characters.length}):{' '}
                {details.characters
                  .slice(0, 4)
                  .map((c) => c.name)
                  .join(', ')}
                {details.characters.length > 4 ? '…' : ''}
              </span>
              {(mCount > 0 || fCount > 0) && (
                <span className="font-mono-tabular text-[11px] shrink-0 flex items-center gap-1.5">
                  <span className="text-sky-400">М: {mCount}</span>
                  <span className="text-[#6C7486]">·</span>
                  <span className="text-pink-400">Ж: {fCount}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Episode Selector */}
        {details.item.type !== 'movie' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0 flex items-baseline gap-1.5">
                <span className="font-semibold text-[#E6EAF2] whitespace-nowrap">
                  Серия ({details.episodes.length})
                </span>
                {selectedEp.title && (
                  <span className="text-[#9BA4B5] truncate">
                    · E{String(selectedEp.number).padStart(2, '0')}: {selectedEp.title}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {details.episodes.length > 24 && (
                  <input
                    type="text"
                    value={epFilter}
                    onChange={(e) => setEpFilter(e.target.value)}
                    placeholder="№ серии..."
                    className="w-24 bg-[#0D0F13] border border-[#323948] rounded px-2 py-0.5 text-[11px] text-[#E6EAF2] focus:outline-none focus:border-amber-500"
                  />
                )}
                <label className="flex items-center gap-1.5 text-[#9BA4B5]">
                  <span>Сезон:</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={season}
                    onChange={(e) => onSeasonChange(Math.max(1, Number(e.target.value) || 1))}
                    className="w-14 font-mono-tabular bg-[#0D0F13] border border-[#323948] rounded px-2 py-0.5 text-[#E6EAF2]"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-1.5 max-h-[156px] overflow-y-auto pr-1">
              {visibleEpisodes.map((ep) => {
                const active = selectedEp.number === ep.number;
                return (
                  <button
                    key={ep.number}
                    type="button"
                    onClick={() => onSelectEpisode(ep)}
                    title={`Серия ${ep.number}: ${ep.title}`}
                    className={`py-1.5 px-2 text-xs font-mono-tabular rounded border transition-colors ${
                      active
                        ? 'bg-amber-500 text-[#0D0F13] border-amber-500 font-semibold'
                        : 'bg-[#0D0F13] text-[#9BA4B5] border-[#252A35] hover:border-[#323948] hover:text-[#E6EAF2]'
                    }`}
                  >
                    E{String(ep.number).padStart(2, '0')}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Auto-Resolved Online Video Streams */}
        <div className="space-y-2 pt-2 border-t border-[#252A35]">
          <div className="flex items-center justify-between text-xs">
            <h4 className="font-display font-semibold text-sm text-[#E6EAF2] flex items-center gap-2">
              <PlayCircle className="w-4 h-4 text-emerald-400" />
              <span>
                Онлайн-видео серии #{selectedEp.number}{' '}
                {details.item.type === 'anime' ? '(оригинал JP)' : '(оригинал)'}
              </span>
            </h4>
            <span className="font-mono-tabular text-[11px] text-[#6C7486]">
              {loadingVideos
                ? 'Проверка дорожек...'
                : onlineVideos.some((v) => v.exactMatch)
                  ? `Точные серии: ${onlineVideos.filter((v) => v.exactMatch).length}`
                  : `Найдено: ${onlineVideos.length}`}
            </span>
          </div>

          {loadingVideos ? (
            <div className="py-3 flex items-center gap-2 text-xs text-[#9BA4B5]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              <span>Поиск оригинала: 1) без субтитров → 2) RU субтитры → 3) EN субтитры...</span>
            </div>
          ) : onlineVideos.length > 0 ? (
            <select
              value={selectedVideoId}
              onChange={(e) => onSelectVideoId(e.target.value)}
              className={`w-full bg-[#0D0F13] border rounded px-3 py-2 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500 ${
                chosenVideo?.exactMatch ? 'border-emerald-500/50' : 'border-amber-500/40'
              }`}
            >
              {onlineVideos.map((v) => {
                const tierPrefix =
                  v.subtitleMode === 'none'
                    ? '✓ [1 · Без субт.] '
                    : v.subtitleMode === 'ru'
                      ? '✓ [2 · RU субт.] '
                      : v.subtitleMode === 'en'
                        ? '✓ [3 · EN субт.] '
                        : '✓ ';
                return (
                  <option key={v.id} value={v.id}>
                    {tierPrefix}
                    {v.label}
                  </option>
                );
              })}
            </select>
          ) : (
            <p className="text-[11px] text-[#6C7486]">
              Для серии #{selectedEp.number} не найден открытый поток — укажите прямую ссылку ниже
              (.m3u8 / .mp4 / .mkv) или загрузите файл в редакторе.
            </p>
          )}

          <input
            type="url"
            value={customVideoUrl}
            onChange={(e) => onCustomVideoUrlChange(e.target.value)}
            placeholder="Или своя онлайн-ссылка на серию (.m3u8 HLS / .mp4 / .mkv / .webm)..."
            className="w-full bg-[#0D0F13] border border-[#252A35] rounded px-3 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
          />
        </div>

        {/* Online Audio Tracks Discovery */}
        <div className="space-y-2 pt-2 border-t border-[#252A35]">
          <div className="flex items-center justify-between text-xs">
            <h4 className="font-display font-semibold text-sm text-[#E6EAF2] flex items-center gap-2">
              <AudioWaveform className="w-4 h-4 text-sky-400" />
              <span>Онлайн-аудиодорожка для таймлайна</span>
            </h4>
            <span className="font-mono-tabular text-[11px] text-[#6C7486]">
              {loadingAudio ? 'Поиск аудио...' : `Найдено: ${onlineAudioTracks.length}`}
            </span>
          </div>

          {loadingAudio ? (
            <div className="py-2 flex items-center gap-2 text-xs text-[#9BA4B5]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
              <span>Поиск онлайн-озвучек и аудиопотоков...</span>
            </div>
          ) : onlineAudioTracks.length > 0 ? (
            <select
              value={selectedAudioId}
              onChange={(e) => onSelectAudioId(e.target.value)}
              className="w-full bg-[#0D0F13] border border-sky-500/35 rounded px-3 py-2 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
            >
              <option value="">Не подгружать отдельную аудиодорожку сразу</option>
              {onlineAudioTracks.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.lang === 'unknown' ? a.format : a.lang.toUpperCase()}] {a.label} — {a.source}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-[11px] text-[#6C7486]">
              Отдельных онлайн-аудиофайлов не найдено — вы сможете вытащить аудио и тайминги прямо
              из видео в редакторе.
            </p>
          )}
        </div>

        {/* Online Subtitles (RU -> EN Priority) */}
        <div className="space-y-3 pt-2 border-t border-[#252A35]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display font-semibold text-sm text-[#E6EAF2] flex items-center gap-2">
                <Globe className="w-4 h-4 text-amber-400" />
                <span>Онлайн-субтитры (приоритет RU → EN)</span>
              </h4>
              <p className="text-[11px] text-[#6C7486] mt-0.5 font-mono-tabular">
                Найдено: RU ({ruCount}) · EN ({enCount}) · Всего ({subTracks.length})
              </p>
            </div>

            <button
              type="button"
              disabled={downloadingSubs || (subTracks.length === 0 && !chosenAudio && !chosenVideo)}
              onClick={onLoadBestRuEn}
              className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0D0F13] text-xs font-semibold rounded transition-colors whitespace-nowrap"
            >
              {downloadingSubs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>
                {subTracks.length === 0 && (chosenAudio || chosenVideo)
                  ? 'Загрузить видео/аудио + извлечь тайминги'
                  : chosenVideo
                    ? 'Загрузить видео + субтитры (RU/EN)'
                    : 'Загрузить серию и субтитры'}
              </span>
            </button>
          </div>

          {loadingSubs ? (
            <div className="py-5 flex items-center justify-center gap-2 text-xs text-[#9BA4B5]">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Поиск субтитров AniSub.tv / Anime365 / OpenSubtitles / SubtitleCat...</span>
            </div>
          ) : subTracks.length === 0 ? (
            <div className="p-4 bg-[#0D0F13] border border-[#252A35] rounded text-xs text-[#9BA4B5]">
              Для этого эпизода в открытых базах субтитры не нашлись. Выберите соседнюю серию или
              загрузите `.srt`/`.ass` в панели реплик.
            </div>
          ) : (
            <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#0D0F13] max-h-[190px] overflow-y-auto">
              {subTracks.map((track) => (
                <div
                  key={track.id}
                  className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs hover:bg-[#181C24]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono-tabular font-semibold uppercase text-[11px] ${
                          track.lang === 'ru'
                            ? 'text-amber-400'
                            : track.lang === 'en'
                              ? 'text-sky-400'
                              : 'text-[#9BA4B5]'
                        }`}
                      >
                        {track.lang}
                      </span>
                      <span className="text-[#E6EAF2] truncate">{track.filename}</span>
                    </div>
                    <div className="text-[10px] text-[#6C7486]">
                      {track.langLabel} · {track.source}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={downloadingSubs}
                    onClick={() => onLoadSingleTrack(track)}
                    className="flex items-center gap-1 px-2.5 py-1 bg-[#1B1F28] border border-[#323948] hover:border-amber-500 text-[11px] text-[#E6EAF2] rounded whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>Выбрать</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
