import React, { useEffect, useRef, useState } from 'react';
import {
  CatalogCharacter,
  CatalogEpisode,
  CatalogItem,
  OnlineAudioTrack,
  OnlineSubtitleTrack,
  OnlineVideoSource,
} from '../types/studio';
import { CatalogCategory, CatalogSearchPane } from './catalog/CatalogSearchPane';
import { CatalogSelectedDetails, EpisodeDetailsPane } from './catalog/EpisodeDetailsPane';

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

export const OnlineCatalogView: React.FC<OnlineCatalogViewProps> = ({
  currentMalId,
  onApplyOnlineEpisode,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CatalogCategory>('anime');
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [searching, setSearching] = useState(false);

  const [selectedDetails, setSelectedDetails] = useState<CatalogSelectedDetails | null>(null);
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
    void loadDetailsEndpoint(
      `/api/catalog/anime/${currentMalId || 1}`,
      'Не удалось загрузить метаданные аниме с Jikan/Shikimori.'
    );
  }, []);

  const fetchEpisodeMedia = async (item: CatalogItem, s: number, ep: number) => {
    const reqId = ++mediaReqIdRef.current;
    setLoadingSubs(true);
    setLoadingVideos(true);
    setLoadingAudio(true);
    setSubTracks([]);
    setOnlineVideos([]);
    setSelectedVideoId('');
    setOnlineAudioTracks([]);
    setSelectedAudioId('');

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
        if (item.titleRu) params.set('titleRu', item.titleRu);
        if (item.titleJa) params.set('titleJa', item.titleJa);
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
          if (list.length > 0) setSelectedVideoId(list[0].id);
        }
      } catch {
        // non-blocking
      } finally {
        if (reqId === mediaReqIdRef.current) setLoadingVideos(false);
      }
    })();

    const audioPromise = (async () => {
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
          setOnlineAudioTracks(data.tracks || []);
        }
      } catch {
        // non-blocking
      } finally {
        if (reqId === mediaReqIdRef.current) setLoadingAudio(false);
      }
    })();

    await Promise.all([subPromise, videoPromise, audioPromise]);
  };

  const loadDetailsEndpoint = async (
    url: string,
    errorMessage: string,
    fallbackTitle = 'Эпизод 1'
  ) => {
    const reqId = ++detailsReqIdRef.current;
    setLoadingDetails(true);
    try {
      const res = await fetch(url);
      if (reqId !== detailsReqIdRef.current) return;
      if (!res.ok) {
        onNotify(errorMessage);
        return;
      }
      const details = (await res.json()) as CatalogSelectedDetails;
      if (reqId !== detailsReqIdRef.current) return;
      setSelectedDetails(details);
      const firstEp = details.episodes[0] || { number: 1, title: fallbackTitle };
      setSeason(1);
      setSelectedEp(firstEp);
      void fetchEpisodeMedia(details.item, 1, firstEp.number);
    } catch {
      if (reqId === detailsReqIdRef.current) {
        onNotify('Соединение с сервером прервалось при загрузке тайтла. Попробуйте ещё раз.');
      }
    } finally {
      if (reqId === detailsReqIdRef.current) setLoadingDetails(false);
    }
  };

  const loadCatalogItem = async (item: CatalogItem) => {
    if (item.malId) {
      await loadDetailsEndpoint(
        `/api/catalog/anime/${item.malId}`,
        'Не удалось загрузить метаданные аниме с Jikan/Shikimori.'
      );
      return;
    }
    if (item.anilibriaId) {
      await loadDetailsEndpoint(
        `/api/catalog/anilibria/${item.anilibriaId}`,
        'Не удалось загрузить релиз с AniLibria.',
        'Серия 1'
      );
      return;
    }
    if (!item.imdbId) return;
    await loadDetailsEndpoint(
      `/api/catalog/imdb/${encodeURIComponent(item.imdbId)}?type=${item.type === 'movie' ? 'movie' : 'series'}`,
      'Не удалось загрузить данные сериала или фильма.',
      item.titleEn
    );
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

  return (
    <div className="max-w-[1440px] mx-auto w-full p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
      <CatalogSearchPane
        query={query}
        category={category}
        results={results}
        searching={searching}
        selectedItemId={selectedDetails?.item.id}
        onQueryChange={setQuery}
        onSearchSubmit={() => void runSearch(query, category)}
        onCategoryChange={(cat) => {
          setCategory(cat);
          void runSearch(query, cat);
        }}
        onSelectFeatured={(malId) =>
          void loadDetailsEndpoint(
            `/api/catalog/anime/${malId}`,
            'Не удалось загрузить метаданные аниме с Jikan/Shikimori.'
          )
        }
        onSelectItem={(item) => void loadCatalogItem(item)}
      />

      <EpisodeDetailsPane
        details={selectedDetails}
        loadingDetails={loadingDetails}
        season={season}
        selectedEp={selectedEp}
        subTracks={subTracks}
        loadingSubs={loadingSubs}
        onlineVideos={onlineVideos}
        selectedVideoId={selectedVideoId}
        loadingVideos={loadingVideos}
        onlineAudioTracks={onlineAudioTracks}
        selectedAudioId={selectedAudioId}
        loadingAudio={loadingAudio}
        downloadingSubs={downloadingSubs}
        customVideoUrl={customVideoUrl}
        onSeasonChange={(s) => {
          setSeason(s);
          if (selectedDetails) void fetchEpisodeMedia(selectedDetails.item, s, selectedEp.number);
        }}
        onSelectEpisode={(ep) => {
          setSelectedEp(ep);
          if (selectedDetails) void fetchEpisodeMedia(selectedDetails.item, season, ep.number);
        }}
        onSelectVideoId={setSelectedVideoId}
        onSelectAudioId={setSelectedAudioId}
        onCustomVideoUrlChange={setCustomVideoUrl}
        onLoadBestRuEn={() => void handleLoadBestRuEn()}
        onLoadSingleTrack={(track) => void handleLoadSingleTrack(track)}
      />
    </div>
  );
};
