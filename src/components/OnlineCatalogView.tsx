import React, { useEffect, useRef, useState } from 'react';
import { Search, Loader2, Download, Film, Globe, Check, Users, PlayCircle, AudioWaveform } from 'lucide-react';
import {
  CatalogCharacter,
  CatalogEpisode,
  CatalogItem,
  OnlineAudioTrack,
  OnlineSubtitleTrack,
  OnlineVideoSource,
} from '../types/studio';

interface OnlineCatalogViewProps {
  currentMalId?: number;
  currentImdbId?: string;
  onApplyOnlineEpisode: (payload: {
    item: CatalogItem;
    season: number;
    episode: number;
    episodeTitle: string;
    characters: CatalogCharacter[];
    primarySubText?: string;
    primaryLang?: 'ru' | 'en';
    secondarySubText?: string;
    secondaryLang?: 'ru' | 'en';
    selectedVideo?: OnlineVideoSource | null;
    onlineVideos: OnlineVideoSource[];
    selectedAudioTrack?: OnlineAudioTrack | null;
    onlineAudioTracks: OnlineAudioTrack[];
    autoExtractFromAudio?: boolean;
    customVideoUrl?: string;
  }) => void;
  onNotify: (msg: string) => void;
}

const FEATURED_QUERIES = [
  { label: 'Ковбой Бибоп', malId: 1 },
  { label: 'Тетрадь смерти', malId: 1535 },
  { label: 'Фрирен', malId: 52991 },
  { label: 'Атака титанов', malId: 16498 },
  { label: 'Магическая битва', malId: 40748 },
  { label: 'Киберпанк: Бегущие по краю', malId: 42310 },
  { label: 'Врата Штейна', malId: 9253 },
  { label: 'Стальной алхимик', malId: 5114 },
];

export const OnlineCatalogView: React.FC<OnlineCatalogViewProps> = ({
  currentMalId,
  onApplyOnlineEpisode,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | 'anime' | 'series' | 'movie'>('anime');
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [searching, setSearching] = useState(false);

  const [selectedDetails, setSelectedDetails] = useState<{
    item: CatalogItem;
    episodes: CatalogEpisode[];
    characters: CatalogCharacter[];
  } | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const [season, setSeason] = useState(1);
  const [selectedEp, setSelectedEp] = useState<CatalogEpisode>({ number: 1, title: 'Эпизод 1' });

  const [subTracks, setSubTracks] = useState<OnlineSubtitleTrack[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [onlineVideos, setOnlineVideos] = useState<OnlineVideoSource[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');
  const [loadingVideos, setLoadingVideos] = useState(false);

  const [onlineAudioTracks, setOnlineAudioTracks] = useState<OnlineAudioTrack[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>('');
  const [loadingAudio, setLoadingAudio] = useState(false);

  const [downloadingSubs, setDownloadingSubs] = useState(false);
  const [customVideoUrl, setCustomVideoUrl] = useState('');

  const detailsReqIdRef = useRef(0);
  const mediaReqIdRef = useRef(0);

  const runSearch = async (q: string, cat = category) => {
    setSearching(true);
    try {
      const res = await fetch(
        `/api/catalog/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(cat)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { items: CatalogItem[] };
        setResults(data.items || []);
      } else {
        onNotify('Онлайн-каталог временно не ответил. Попробуйте повторить поиск.');
      }
    } catch {
      onNotify('Ошибка соединения с сервером каталога. Проверьте сеть и попробуйте снова.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    void runSearch('', 'anime');
    void loadAnimeByMalId(currentMalId || 1);
  }, []);

  const fetchEpisodeMedia = async (item: CatalogItem, s: number, ep: number) => {
    const reqId = ++mediaReqIdRef.current;
    setLoadingSubs(true);
    setLoadingVideos(true);
    setSubTracks([]);
    setOnlineVideos([]);
    setSelectedVideoId('');

    // Fetch subtitles and online video streams in parallel
    const subPromise = (async () => {
      try {
        const params = new URLSearchParams({
          season: String(s),
          episode: String(ep),
          type: item.type === 'movie' ? 'movie' : 'series',
          title: item.titleEn,
        });
        if (item.imdbId) params.set('imdbId', item.imdbId);
        if (item.malId) params.set('malId', String(item.malId));
        if (item.titleRomaji) params.set('titleRomaji', item.titleRomaji);
        const res = await fetch(`/api/subtitles/search?${params.toString()}`);
        if (reqId !== mediaReqIdRef.current) return;
        if (res.ok) {
          const data = (await res.json()) as { imdbId: string | null; tracks: OnlineSubtitleTrack[] };
          setSubTracks(data.tracks || []);
          if (data.imdbId && !item.imdbId) {
            setSelectedDetails((prev) =>
              prev ? { ...prev, item: { ...prev.item, imdbId: data.imdbId! } } : prev
            );
          }
        }
      } catch {
        if (reqId === mediaReqIdRef.current) {
          onNotify('Не удалось получить список онлайн-субтитров.');
        }
      } finally {
        if (reqId === mediaReqIdRef.current) setLoadingSubs(false);
      }
    })();

    const videoPromise = (async () => {
      try {
        const params = new URLSearchParams({
          titleEn: item.titleEn,
          season: String(s),
          episode: String(ep),
          type: item.type,
        });
        if (item.titleRomaji) params.set('titleRomaji', item.titleRomaji);
        if (item.titleRu) params.set('titleRu', item.titleRu);
        if (item.titleJa) params.set('titleJa', item.titleJa);
        if (item.malId) params.set('malId', String(item.malId));
        if (item.anilibriaId) params.set('anilibriaId', String(item.anilibriaId));
        const res = await fetch(`/api/videos/search?${params.toString()}`);
        if (reqId !== mediaReqIdRef.current) return;
        if (res.ok) {
          const data = (await res.json()) as { videos: OnlineVideoSource[] };
          const list = data.videos || [];
          setOnlineVideos(list);
          if (list.length > 0) {
            setSelectedVideoId(list[0].id);
          }
        }
      } catch {
        // non-blocking
      } finally {
        if (reqId === mediaReqIdRef.current) setLoadingVideos(false);
      }
    })();

    const audioPromise = (async () => {
      setLoadingAudio(true);
      setOnlineAudioTracks([]);
      setSelectedAudioId('');
      try {
        const params = new URLSearchParams({
          titleEn: item.titleEn || '',
          season: String(s),
          episode: String(ep),
        });
        if (item.titleRomaji) params.set('titleRomaji', item.titleRomaji);
        if (item.titleRu) params.set('titleRu', item.titleRu);
        if (item.anilibriaId) params.set('anilibriaId', String(item.anilibriaId));
        const res = await fetch(`/api/audio/search?${params.toString()}`);
        if (reqId !== mediaReqIdRef.current) return;
        if (res.ok) {
          const data = (await res.json()) as { tracks?: OnlineAudioTrack[] };
          const list = data.tracks || [];
          setOnlineAudioTracks(list);
        }
      } catch {
        // non-blocking
      } finally {
        if (reqId === mediaReqIdRef.current) setLoadingAudio(false);
      }
    })();

    await Promise.all([subPromise, videoPromise, audioPromise]);
  };

  const loadAnimeByMalId = async (malId: number) => {
    const reqId = ++detailsReqIdRef.current;
    setLoadingDetails(true);
    try {
      const res = await fetch(`/api/catalog/anime/${malId}`);
      if (reqId !== detailsReqIdRef.current) return;
      if (!res.ok) {
        onNotify('Не удалось загрузить метаданные аниме с Jikan/Shikimori.');
        return;
      }
      const details = (await res.json()) as {
        item: CatalogItem;
        episodes: CatalogEpisode[];
        characters: CatalogCharacter[];
      };
      if (reqId !== detailsReqIdRef.current) return;
      setSelectedDetails(details);
      const firstEp = details.episodes[0] || { number: 1, title: 'Эпизод 1' };
      setSeason(1);
      setSelectedEp(firstEp);
      void fetchEpisodeMedia(details.item, 1, firstEp.number);
    } catch {
      if (reqId === detailsReqIdRef.current) {
        onNotify('Соединение с сервером прервалось при загрузке тайтла. Попробуйте ещё раз.');
      }
    } finally {
      if (reqId === detailsReqIdRef.current) {
        setLoadingDetails(false);
      }
    }
  };

  const loadAnilibriaById = async (anilibriaId: number) => {
    const reqId = ++detailsReqIdRef.current;
    setLoadingDetails(true);
    try {
      const res = await fetch(`/api/catalog/anilibria/${anilibriaId}`);
      if (reqId !== detailsReqIdRef.current) return;
      if (!res.ok) {
        onNotify('Не удалось загрузить релиз с AniLibria.');
        return;
      }
      const details = (await res.json()) as {
        item: CatalogItem;
        episodes: CatalogEpisode[];
        characters: CatalogCharacter[];
      };
      if (reqId !== detailsReqIdRef.current) return;
      setSelectedDetails(details);
      const firstEp = details.episodes[0] || { number: 1, title: 'Серия 1' };
      setSeason(1);
      setSelectedEp(firstEp);
      void fetchEpisodeMedia(details.item, 1, firstEp.number);
    } catch {
      if (reqId === detailsReqIdRef.current) {
        onNotify('Ошибка сети при загрузке релиза AniLibria.');
      }
    } finally {
      if (reqId === detailsReqIdRef.current) {
        setLoadingDetails(false);
      }
    }
  };

  const loadCatalogItem = async (item: CatalogItem) => {
    if (item.malId) {
      await loadAnimeByMalId(item.malId);
      return;
    }
    if (item.anilibriaId) {
      await loadAnilibriaById(item.anilibriaId);
      return;
    }
    if (!item.imdbId) return;
    const reqId = ++detailsReqIdRef.current;
    setLoadingDetails(true);
    try {
      const res = await fetch(
        `/api/catalog/imdb/${encodeURIComponent(item.imdbId)}?type=${item.type === 'movie' ? 'movie' : 'series'}`
      );
      if (reqId !== detailsReqIdRef.current) return;
      if (!res.ok) {
        onNotify('Не удалось загрузить данные сериала или фильма.');
        return;
      }
      const details = (await res.json()) as {
        item: CatalogItem;
        episodes: CatalogEpisode[];
        characters: CatalogCharacter[];
      };
      if (reqId !== detailsReqIdRef.current) return;
      setSelectedDetails(details);
      const firstEp = details.episodes[0] || { number: 1, title: item.titleEn };
      setSeason(1);
      setSelectedEp(firstEp);
      void fetchEpisodeMedia(details.item, 1, firstEp.number);
    } catch {
      if (reqId === detailsReqIdRef.current) {
        onNotify('Ошибка сети при загрузке сериала. Попробуйте повторить выбор.');
      }
    } finally {
      if (reqId === detailsReqIdRef.current) {
        setLoadingDetails(false);
      }
    }
  };

  const chosenVideo = onlineVideos.find((v) => v.id === selectedVideoId) || onlineVideos[0] || null;
  const chosenAudio = selectedAudioId
    ? onlineAudioTracks.find((a) => a.id === selectedAudioId) || null
    : null;

  const handleLoadBestRuEn = async () => {
    if (!selectedDetails) return;
    if (subTracks.length === 0) {
      if (chosenAudio || chosenVideo) {
        onApplyOnlineEpisode({
          item: selectedDetails.item,
          season,
          episode: selectedEp.number,
          episodeTitle: selectedEp.title,
          characters: selectedDetails.characters,
          selectedVideo: chosenVideo,
          onlineVideos,
          selectedAudioTrack: chosenAudio,
          onlineAudioTracks,
          autoExtractFromAudio: true,
          customVideoUrl: customVideoUrl.trim() || undefined,
        });
        return;
      }
      onNotify('Для этой серии не найдено онлайн-субтитров RU/EN. Попробуйте другой эпизод.');
      return;
    }

    setDownloadingSubs(true);
    try {
      const res = await fetch('/api/subtitles/fetch-best', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tracks: subTracks }),
      });
      const data = await res.json();
      if (!res.ok || !data?.primaryText) {
        onNotify(data?.error || 'Не удалось скачать валидные онлайн-субтитры RU/EN.');
        return;
      }

      onApplyOnlineEpisode({
        item: selectedDetails.item,
        season,
        episode: selectedEp.number,
        episodeTitle: selectedEp.title,
        characters: selectedDetails.characters,
        primarySubText: data.primaryText,
        primaryLang: data.primaryLang === 'ru' ? 'ru' : 'en',
        secondarySubText: data.secondaryText,
        secondaryLang: data.secondaryLang,
        selectedVideo: chosenVideo,
        onlineVideos,
        selectedAudioTrack: chosenAudio,
        onlineAudioTracks,
        customVideoUrl: customVideoUrl.trim() || undefined,
      });
    } catch {
      onNotify('Ошибка сети при скачивании субтитров.');
    } finally {
      setDownloadingSubs(false);
    }
  };

  const handleLoadSingleTrack = async (track: OnlineSubtitleTrack) => {
    if (!selectedDetails) return;
    setDownloadingSubs(true);
    try {
      const res = await fetch('/api/subtitles/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: track.url }),
      });
      const data = await res.json();
      if (!res.ok || !data?.text) {
        onNotify(data?.error || 'В этой дорожке нет валидных таймингов — выберите соседнюю.');
        return;
      }

      onApplyOnlineEpisode({
        item: selectedDetails.item,
        season,
        episode: selectedEp.number,
        episodeTitle: selectedEp.title,
        characters: selectedDetails.characters,
        primarySubText: data.text,
        primaryLang: track.lang === 'ru' ? 'ru' : 'en',
        selectedVideo: chosenVideo,
        onlineVideos,
        selectedAudioTrack: chosenAudio,
        onlineAudioTracks,
        customVideoUrl: customVideoUrl.trim() || undefined,
      });
    } catch {
      onNotify('Ошибка скачивания дорожки субтитров.');
    } finally {
      setDownloadingSubs(false);
    }
  };

  const ruCount = subTracks.filter((t) => t.lang === 'ru').length;
  const enCount = subTracks.filter((t) => t.lang === 'en').length;

  return (
    <div className="max-w-[1440px] mx-auto w-full p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Search & Online Catalog Results */}
      <div className="lg:col-span-5 space-y-4">
        <div>
          <h2 className="font-display font-semibold text-base text-[#E6EAF2]">
            Онлайн-каталог аниме, сериалов и фильмов
          </h2>
          <p className="text-xs text-[#9BA4B5] mt-0.5">
            Приоритет видео (оригинал JP): 1) без субтитров → 2) RU субтитры → 3) EN субтитры. Внешние дорожки RU → EN.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query, category);
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#6C7486] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Название на русском или английском..."
              className="w-full bg-[#14171D] border border-[#323948] rounded pl-9 pr-3 py-2 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] text-xs font-semibold rounded transition-colors whitespace-nowrap"
          >
            Найти
          </button>
        </form>

        <div className="flex items-center gap-1 p-0.5 bg-[#14171D] border border-[#252A35] rounded text-xs">
          {([
            ['anime', 'Аниме'],
            ['series', 'Сериалы'],
            ['movie', 'Фильмы'],
            ['all', 'Все'],
          ] as const).map(([cat, label]) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                void runSearch(query, cat);
              }}
              className={`flex-1 py-1.5 rounded font-medium transition-colors whitespace-nowrap ${
                category === cat ? 'bg-[#252A35] text-amber-400' : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FEATURED_QUERIES.map((f) => (
            <button
              key={f.malId}
              type="button"
              onClick={() => void loadAnimeByMalId(f.malId)}
              className="px-2.5 py-1 bg-[#14171D] border border-[#252A35] hover:border-amber-500/60 text-[11px] text-[#9BA4B5] hover:text-[#E6EAF2] rounded transition-colors whitespace-nowrap"
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="border border-[#252A35] rounded bg-[#14171D] divide-y divide-[#252A35]/70 max-h-[480px] overflow-y-auto">
          {searching ? (
            <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#9BA4B5]">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Поиск в онлайн-базах...</span>
            </div>
          ) : results.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#6C7486]">
              Ничего не найдено. Введите название или выберите тайтл выше.
            </div>
          ) : (
            results.map((item) => {
              const isSelected = selectedDetails?.item.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void loadCatalogItem(item)}
                  className={`w-full p-3 flex items-center gap-3 text-left transition-colors ${
                    isSelected ? 'bg-[#1F2430]' : 'hover:bg-[#1B1F28]'
                  }`}
                >
                  {item.poster ? (
                    <img
                      src={item.poster}
                      alt={item.titleRu || item.titleEn}
                      referrerPolicy="no-referrer"
                      className="w-10 h-14 object-cover rounded border border-[#252A35] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-14 rounded bg-[#0D0F13] border border-[#252A35] flex items-center justify-center shrink-0">
                      <Film className="w-4 h-4 text-[#6C7486]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#E6EAF2] truncate">
                      {item.titleRu || item.titleEn}
                    </div>
                    {item.titleRu && (
                      <div className="text-[11px] text-[#9BA4B5] truncate">{item.titleEn}</div>
                    )}
                    <div className="text-[11px] text-[#6C7486] mt-1 flex items-center gap-1.5 font-mono-tabular">
                      <span>{item.year || '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.episodesCount ? `${item.episodesCount} сер.` : item.type}</span>
                      {item.score && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-400">★ {item.score}</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right: Episode Selector, Auto-Found Online Videos & RU/EN Subtitles */}
      <div className="lg:col-span-7">
        {loadingDetails || !selectedDetails ? (
          <div className="h-full min-h-[360px] bg-[#14171D] border border-[#252A35] rounded flex items-center justify-center gap-2 text-xs text-[#9BA4B5]">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
            <span>Загрузка серий и официального списка персонажей...</span>
          </div>
        ) : (
          <div className="p-5 bg-[#14171D] border border-[#252A35] rounded space-y-5">
            {/* Title Header */}
            <div className="flex gap-4 pb-4 border-b border-[#252A35]">
              {selectedDetails.item.poster && (
                <img
                  src={selectedDetails.item.poster}
                  alt={selectedDetails.item.titleRu || selectedDetails.item.titleEn}
                  referrerPolicy="no-referrer"
                  className="w-20 h-28 object-cover rounded border border-[#252A35] shrink-0"
                />
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <h3 className="font-display font-semibold text-base text-[#E6EAF2]">
                  {selectedDetails.item.titleRu || selectedDetails.item.titleEn}
                </h3>
                <div className="text-xs text-[#9BA4B5] flex flex-wrap items-center gap-2">
                  <span>{selectedDetails.item.titleEn}</span>
                  {selectedDetails.item.imdbId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular text-[#6C7486]">
                        {selectedDetails.item.imdbId}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs text-[#9BA4B5] pt-1">
                  <Users className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">
                    Персонажей ({selectedDetails.characters.length}):{' '}
                    {selectedDetails.characters
                      .slice(0, 4)
                      .map((c) => c.name)
                      .join(', ')}
                    {selectedDetails.characters.length > 4 ? '…' : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Episode Selector */}
            {selectedDetails.item.type !== 'movie' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#E6EAF2]">
                      Выберите серию ({selectedDetails.episodes.length})
                    </span>
                    {selectedEp.title && (
                      <span className="ml-2 text-[#9BA4B5] truncate">
                        · E{String(selectedEp.number).padStart(2, '0')}: {selectedEp.title}
                      </span>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-[#9BA4B5] shrink-0">
                    <span>Сезон:</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={season}
                      onChange={(e) => {
                        const s = Math.max(1, Number(e.target.value) || 1);
                        setSeason(s);
                        void fetchEpisodeMedia(selectedDetails.item, s, selectedEp.number);
                      }}
                      className="w-14 font-mono-tabular bg-[#0D0F13] border border-[#323948] rounded px-2 py-0.5 text-[#E6EAF2]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-1.5 max-h-[156px] overflow-y-auto pr-1">
                  {selectedDetails.episodes.map((ep) => {
                    const active = selectedEp.number === ep.number;
                    return (
                      <button
                        key={ep.number}
                        type="button"
                        onClick={() => {
                          setSelectedEp(ep);
                          void fetchEpisodeMedia(selectedDetails.item, season, ep.number);
                        }}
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

            {/* Auto-Resolved Online Video Streams (Priority 1: Exact Episode Online!) */}
            <div className="space-y-2 pt-2 border-t border-[#252A35]">
              <div className="flex items-center justify-between text-xs">
                <h4 className="font-display font-semibold text-sm text-[#E6EAF2] flex items-center gap-2">
                  <PlayCircle className="w-4 h-4 text-emerald-400" />
                  <span>
                    Онлайн-видео серии #{selectedEp.number}{' '}
                    {selectedDetails.item.type === 'anime' ? '(оригинальная озвучка JP)' : '(оригинал)'}
                  </span>
                </h4>
                <span className="font-mono-tabular text-[11px] text-[#6C7486]">
                  {loadingVideos
                    ? 'Проверка дорожек (JP / субтитры)...'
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
                <div className="space-y-1.5">
                  <select
                    value={selectedVideoId}
                    onChange={(e) => setSelectedVideoId(e.target.value)}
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
                </div>
              ) : (
                <p className="text-[11px] text-[#6C7486]">
                  Для серии #{selectedEp.number} не найден открытый поток с оригинальной озвучкой — укажите прямую ссылку ниже (.m3u8 / .mp4 / .mkv) или загрузите файл в редакторе.
                </p>
              )}

              <input
                type="url"
                value={customVideoUrl}
                onChange={(e) => setCustomVideoUrl(e.target.value)}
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
                  onChange={(e) => setSelectedAudioId(e.target.value)}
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
                  Отдельных онлайн-аудиофайлов не найдено — вы сможете вытащить аудио и тайминги прямо из видео в редакторе.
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
                  onClick={() => void handleLoadBestRuEn()}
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
                  <span>Поиск субтитров Anime365 / OpenSubtitles / SubtitleCat (RU / EN)...</span>
                </div>
              ) : subTracks.length === 0 ? (
                <div className="p-4 bg-[#0D0F13] border border-[#252A35] rounded text-xs text-[#9BA4B5]">
                  Для этого эпизода в открытых базах субтитры не нашлись. Выберите соседнюю серию или загрузите `.srt`/`.ass` в панели реплик.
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
                        onClick={() => void handleLoadSingleTrack(track)}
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
        )}
      </div>
    </div>
  );
};
