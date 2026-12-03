import { useEffect } from 'react';
import {
  CatalogCharacter,
  CatalogItem,
  Character,
  DubProject,
  OnlineSubtitleTrack,
  OnlineVideoSource,
  STUDIO_TRACK_COLORS,
} from '../types/studio';
import { buildCuesFromParsedSubtitles, parseSubtitleFile } from '../utils/subtitles';
import { autoClassifyCharactersGender, smartAutoBalanceCast } from '../utils/workload';

export function mapCatalogCharacters(list: CatalogCharacter[], limit: number): Character[] {
  return list.slice(0, limit).map((ch, idx) => ({
    id: ch.id,
    name: ch.name,
    role: ch.role,
    gender: ch.gender,
    aliases: ch.aliases,
    avatar: ch.avatar,
    color: STUDIO_TRACK_COLORS[idx % STUDIO_TRACK_COLORS.length],
    actorId: null,
    muted: false,
    solo: false,
  }));
}

interface UseStartupHydrationParams {
  initialProject: DubProject;
  wasSaved: boolean;
  setProject: React.Dispatch<React.SetStateAction<DubProject>>;
  setSelectedCueId: React.Dispatch<React.SetStateAction<string | null>>;
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>;
  notify: (message: string) => void;
}

export function useStartupHydration({
  initialProject,
  wasSaved,
  setProject,
  setSelectedCueId,
  setCurrentTime,
  notify,
}: UseStartupHydrationParams) {
  useEffect(() => {
    let cancelled = false;

    const hydrateOnlineVideoOnly = async () => {
      const meta = initialProject.meta;
      if (initialProject.videoUrl && initialProject.videoSourceKind !== 'local') {
        return;
      }
      try {
        const params = new URLSearchParams({
          titleEn: meta.titleEn || 'Cowboy Bebop',
          titleRu: meta.titleRu || '',
          season: String(meta.season || 1),
          episode: String(meta.episode || 1),
          type: 'anime',
        });
        if (meta.malId) params.set('malId', String(meta.malId));
        const vidRes = await fetch(`/api/videos/search?${params.toString()}`);
        if (!vidRes.ok || cancelled) return;
        const vidData = (await vidRes.json()) as { videos?: OnlineVideoSource[] };
        const videos = vidData.videos || [];
        if (videos.length === 0 || cancelled) return;
        const best = videos[0];
        setProject((prev) => {
          if (prev.videoUrl && prev.videoSourceKind !== 'local') return prev;
          return {
            ...prev,
            videoUrl: best.url,
            videoSourceKind: best.kind,
            videoLabel: best.label,
            onlineVideos: videos,
            durationSec: best.durationSec
              ? Math.max(prev.durationSec, Math.ceil(best.durationSec))
              : prev.durationSec,
          };
        });
        notify(`Автоматически подключён онлайн-поток видео: ${best.source}`);
      } catch {
        // ignore silently
      }
    };

    const hydrateDefaultOnlineEpisode = async () => {
      try {
        const [detailsRes, vidRes] = await Promise.all([
          fetch('/api/catalog/anime/1'),
          fetch(
            '/api/videos/search?titleEn=Cowboy+Bebop&titleRu=%D0%9A%D0%BE%D0%B2%D0%B1%D0%BE%D0%B9+%D0%91%D0%B8%D0%B1%D0%BE%D0%BF&malId=1&season=1&episode=1&type=anime'
          ),
        ]);
        if (cancelled) return;

        const videos: OnlineVideoSource[] = vidRes.ok
          ? ((await vidRes.json()) as { videos?: OnlineVideoSource[] }).videos || []
          : [];
        const bestVideo = videos[0] || null;

        if (bestVideo) {
          setProject((prev) => ({
            ...prev,
            videoUrl: bestVideo.url,
            videoSourceKind: bestVideo.kind,
            videoLabel: bestVideo.label,
            onlineVideos: videos,
            durationSec: bestVideo.durationSec
              ? Math.max(prev.durationSec, Math.ceil(bestVideo.durationSec))
              : prev.durationSec,
          }));
        }

        if (!detailsRes.ok || cancelled) return;
        const details = (await detailsRes.json()) as {
          item: CatalogItem;
          episodes: Array<{ number: number; title: string }>;
          characters: CatalogCharacter[];
        };

        const subParams = new URLSearchParams({
          imdbId: details.item.imdbId || 'tt0213338',
          season: '1',
          episode: '1',
          type: 'series',
          title: details.item.titleEn || 'Cowboy Bebop',
        });
        if (details.item.malId) subParams.set('malId', String(details.item.malId));
        if (details.item.titleRu) subParams.set('titleRu', details.item.titleRu);
        if (details.item.titleRomaji) subParams.set('titleRomaji', details.item.titleRomaji);
        if (details.item.titleJa) subParams.set('titleJa', details.item.titleJa);
        const subsRes = await fetch(`/api/subtitles/search?${subParams.toString()}`);
        if (!subsRes.ok || cancelled) return;
        const subsData = (await subsRes.json()) as { tracks: OnlineSubtitleTrack[] };
        const tracks = subsData.tracks || [];
        if (tracks.length === 0) return;

        const bestSubsRes = await fetch('/api/subtitles/fetch-best', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tracks }),
        });
        if (!bestSubsRes.ok || cancelled) return;
        const bestSubs = (await bestSubsRes.json()) as {
          primaryText?: string;
          primaryLang?: 'ru' | 'en';
          secondaryText?: string;
          secondaryLang?: 'ru' | 'en';
        };
        if (!bestSubs.primaryText || cancelled) return;

        const primaryParsed = parseSubtitleFile(bestSubs.primaryText);
        if (primaryParsed.length < 3 || cancelled) return;
        const secondaryParsed = bestSubs.secondaryText
          ? parseSubtitleFile(bestSubs.secondaryText)
          : undefined;
        const primaryLang: 'ru' | 'en' = bestSubs.primaryLang === 'ru' ? 'ru' : 'en';

        const nextChars = mapCatalogCharacters(details.characters, 10);
        const built = buildCuesFromParsedSubtitles(primaryParsed, nextChars, secondaryParsed);
        const classifiedChars = autoClassifyCharactersGender(
          built.characters,
          built.cues
        ).characters;

        setProject((prev) => {
          const balancedChars =
            prev.actors.length > 0
              ? smartAutoBalanceCast(built.cues, classifiedChars, prev.actors).characters
              : classifiedChars;
          const finalDuration = Math.max(
            built.durationSec,
            bestVideo?.durationSec ? Math.ceil(bestVideo.durationSec) : 0
          );

          return {
            ...prev,
            meta: {
              titleRu: details.item.titleRu || details.item.titleEn,
              titleEn: details.item.titleEn,
              malId: details.item.malId,
              imdbId: details.item.imdbId,
              season: 1,
              episode: 1,
              episodeTitle: details.episodes[0]?.title || 'Asteroid Blues',
              poster: details.item.poster,
              sourceLabel: bestVideo
                ? `Онлайн: ${bestVideo.source} + OpenSubtitles`
                : 'Онлайн: Shikimori + OpenSubtitles',
              activeSubLang: primaryLang,
              secondarySubLang: bestSubs.secondaryLang,
            },
            videoUrl: bestVideo ? bestVideo.url : prev.videoUrl,
            videoSourceKind: bestVideo ? bestVideo.kind : prev.videoSourceKind,
            videoLabel: bestVideo ? bestVideo.label : prev.videoLabel,
            onlineVideos: videos.length > 0 ? videos : prev.onlineVideos,
            characters: balancedChars,
            cues: built.cues,
            durationSec: finalDuration,
          };
        });

        if (built.cues[0]) {
          setSelectedCueId(built.cues[0].id);
          setCurrentTime(built.cues[0].startTime);
        }

        notify(
          `Подгружены онлайн-субтитры (${primaryLang.toUpperCase()}${
            bestSubs.secondaryLang ? ' + ' + bestSubs.secondaryLang.toUpperCase() : ''
          })${bestVideo ? ` и видеопоток (${bestVideo.source})` : ''}.`
        );
      } catch {
        // Keep clean fallback scene silently if offline
      }
    };

    if (wasSaved) {
      void hydrateOnlineVideoOnly();
    } else {
      void hydrateDefaultOnlineEpisode();
    }

    return () => {
      cancelled = true;
    };
  }, [initialProject, wasSaved, setProject, setSelectedCueId, setCurrentTime, notify]);
}
