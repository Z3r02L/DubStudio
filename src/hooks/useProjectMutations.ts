import { useCallback, useMemo } from 'react';
import {
  Character,
  CueLine,
  DubProject,
  STUDIO_TRACK_COLORS,
  SessionAudioTrack,
  SubtitleStyle,
  VoiceActor,
  VoiceGender,
} from '../types/studio';
import { shiftCuesTiming } from '../utils/subtitles';
import { autoClassifyCharactersGender, smartAutoBalanceCast } from '../utils/workload';
import { deleteAudioBlob } from '../utils/audioDb';

interface UseProjectMutationsParams {
  latestProjectRef: React.RefObject<DubProject>;
  currentTimeRef: React.RefObject<number>;
  selectedCueRef: React.RefObject<CueLine | null>;
  setProject: React.Dispatch<React.SetStateAction<DubProject>>;
  setSelectedCueId: React.Dispatch<React.SetStateAction<string | null>>;
  onOpenCueInspector: () => void;
  invalidateAudioBuffer: (blobId: string) => void;
  notify: (message: string) => void;
}

export function useProjectMutations({
  latestProjectRef,
  currentTimeRef,
  selectedCueRef,
  setProject,
  setSelectedCueId,
  onOpenCueInspector,
  invalidateAudioBuffer,
  notify,
}: UseProjectMutationsParams) {
  const handleAutoClassifyGenders = useCallback(() => {
    const cur = latestProjectRef.current;
    const res = autoClassifyCharactersGender(cur.characters, cur.cues, true);
    const balanced =
      cur.actors.length > 0
        ? smartAutoBalanceCast(cur.cues, res.characters, cur.actors).characters
        : res.characters;
    setProject((prev) => ({ ...prev, characters: balanced }));
    notify(
      `Персонажи распределены по полу: М — ${res.maleCount}, Ж — ${res.femaleCount}${
        res.neutralCount > 0 ? `, Уни — ${res.neutralCount}` : ''
      }.`
    );
  }, [latestProjectRef, setProject, notify]);

  const handleAutoBalanceCast = useCallback(() => {
    const cur = latestProjectRef.current;
    if (cur.actors.length === 0) return;
    const classified = autoClassifyCharactersGender(cur.characters, cur.cues).characters;
    const {
      characters: assignedChars,
      exactGenderMatches,
      crossGenderMismatches,
    } = smartAutoBalanceCast(cur.cues, classified, cur.actors);

    setProject((prev) => ({ ...prev, characters: assignedChars }));
    if (crossGenderMismatches > 0) {
      notify(
        `Роли распределены (${exactGenderMatches} совпадений по полу). Для ${crossGenderMismatches} ролей не хватило актёров подходящего пола.`
      );
    } else {
      notify(
        `Роли умно распределены по мужским/женским голосам (${exactGenderMatches} точных совпадений) с минимизацией конфликтов.`
      );
    }
  }, [latestProjectRef, setProject, notify]);

  const handleShiftAllCues = useCallback(
    (deltaSec: number) => {
      if (latestProjectRef.current.cues.length === 0) return;
      setProject((prev) => {
        const shifted = shiftCuesTiming(prev.cues, deltaSec);
        return {
          ...prev,
          cues: shifted.cues,
          durationSec: Math.max(prev.durationSec, shifted.durationSec),
        };
      });
      const sign = deltaSec >= 0 ? '+' : '−';
      notify(`Субтитры сдвинуты на ${sign}${Math.abs(deltaSec).toFixed(2)} с.`);
    },
    [latestProjectRef, setProject, notify]
  );

  const handleSyncCuesToPlayhead = useCallback(() => {
    const anchor = selectedCueRef.current || latestProjectRef.current.cues[0];
    if (!anchor) return;
    const delta = Number((currentTimeRef.current - anchor.startTime).toFixed(2));
    if (Math.abs(delta) < 0.02) {
      notify('Выбранная реплика уже совпадает с текущей позицией плейхеда.');
      return;
    }
    setProject((prev) => {
      const shifted = shiftCuesTiming(prev.cues, delta);
      return {
        ...prev,
        cues: shifted.cues,
        durationSec: Math.max(prev.durationSec, shifted.durationSec),
      };
    });
    const sign = delta >= 0 ? '+' : '−';
    notify(`Дорожка субтитров синхронизирована к плейхеду (${sign}${Math.abs(delta).toFixed(2)} с).`);
  }, [selectedCueRef, latestProjectRef, currentTimeRef, setProject, notify]);

  const handleSwapLanguages = useCallback(() => {
    setProject((prev) => ({
      ...prev,
      meta: {
        ...prev.meta,
        activeSubLang: prev.meta.activeSubLang === 'ru' ? 'en' : 'ru',
        secondarySubLang: prev.meta.activeSubLang,
      },
      cues: prev.cues.map((c) =>
        c.secondaryText ? { ...c, text: c.secondaryText, secondaryText: c.text } : c
      ),
    }));
  }, [setProject]);

  const handleAssignCueCharacter = useCallback(
    (cueId: string, characterId: string) => {
      setProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => (c.id === cueId ? { ...c, characterId } : c)),
      }));
    },
    [setProject]
  );

  const handleAddCue = useCallback(() => {
    const start = Number(currentTimeRef.current.toFixed(2));
    const end = Number((start + 3.2).toFixed(2));
    const firstCharId = latestProjectRef.current.characters[0]?.id || 'char-1';
    const newCue: CueLine = {
      id: `cue-${Date.now()}`,
      characterId: firstCharId,
      startTime: start,
      endTime: end,
      text: 'Новая реплика для озвучки',
      status: 'pending',
      takes: [],
    };
    setProject((prev) => ({
      ...prev,
      durationSec: Math.max(prev.durationSec, Math.ceil(end + 3)),
      cues: [...prev.cues, newCue].sort((a, b) => a.startTime - b.startTime),
    }));
    setSelectedCueId(newCue.id);
    onOpenCueInspector();
  }, [currentTimeRef, latestProjectRef, setProject, setSelectedCueId, onOpenCueInspector]);

  const handleUpdateCue = useCallback(
    (cueId: string, patch: Partial<CueLine>) => {
      setProject((prev) => ({
        ...prev,
        cues: prev.cues
          .map((c) => (c.id === cueId ? { ...c, ...patch } : c))
          .sort((a, b) => a.startTime - b.startTime),
      }));
    },
    [setProject]
  );

  const handleUpdateCueTiming = useCallback(
    (cueId: string, startTime: number, endTime: number) => {
      setProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => (c.id === cueId ? { ...c, startTime, endTime } : c)),
      }));
    },
    [setProject]
  );

  const handleSelectActiveTake = useCallback(
    (cueId: string, takeId: string) => {
      setProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => (c.id === cueId ? { ...c, activeTakeId: takeId } : c)),
      }));
    },
    [setProject]
  );

  const handleUpdateSubtitleStyle = useCallback(
    (nextStyle: SubtitleStyle) => {
      setProject((prev) => ({ ...prev, subtitleStyle: nextStyle }));
    },
    [setProject]
  );

  const handleSaveSubtitlePreset = useCallback(
    (name: string) => {
      setProject((prev) => ({
        ...prev,
        presets: [
          ...prev.presets,
          { id: `preset-${Date.now()}`, name, style: { ...prev.subtitleStyle } },
        ],
      }));
      notify(`Пресет «${name}» сохранён.`);
    },
    [setProject, notify]
  );

  const handleDeleteSubtitlePreset = useCallback(
    (id: string) => {
      setProject((prev) => ({
        ...prev,
        presets: prev.presets.filter((p) => p.id !== id),
      }));
    },
    [setProject]
  );

  const handleLinkActorDiscord = useCallback(
    (actorId: string, discordUserId: string | undefined) => {
      setProject((prev) => ({
        ...prev,
        actors: prev.actors.map((a) => (a.id === actorId ? { ...a, discordUserId } : a)),
      }));
      notify('Участник Discord привязан к актёру.');
    },
    [setProject, notify]
  );

  const handleToggleCharacterMute = useCallback(
    (charId: string) => {
      setProject((prev) => ({
        ...prev,
        characters: prev.characters.map((c) => (c.id === charId ? { ...c, muted: !c.muted } : c)),
      }));
    },
    [setProject]
  );

  const handleToggleCharacterSolo = useCallback(
    (charId: string) => {
      setProject((prev) => ({
        ...prev,
        characters: prev.characters.map((c) => (c.id === charId ? { ...c, solo: !c.solo } : c)),
      }));
    },
    [setProject]
  );

  const handleUpdateAudioTrack = useCallback(
    (trackId: string, patch: Partial<SessionAudioTrack>) => {
      setProject((prev) => ({
        ...prev,
        audioTracks: prev.audioTracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
      }));
    },
    [setProject]
  );

  const handleDeleteAudioTrack = useCallback(
    (trackId: string) => {
      invalidateAudioBuffer(trackId);
      void deleteAudioBlob(trackId);
      setProject((prev) => ({
        ...prev,
        audioTracks: prev.audioTracks.filter((t) => t.id !== trackId),
      }));
    },
    [invalidateAudioBuffer, setProject]
  );

  const handleDeleteTake = useCallback(
    (cueId: string, takeId: string) => {
      invalidateAudioBuffer(takeId);
      void deleteAudioBlob(takeId);
      setProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId) return c;
          const nextTakes = c.takes.filter((t) => t.id !== takeId);
          return {
            ...c,
            takes: nextTakes,
            activeTakeId: c.activeTakeId === takeId ? nextTakes[0]?.id : c.activeTakeId,
            status: nextTakes.length === 0 ? 'pending' : c.status,
          };
        }),
      }));
    },
    [invalidateAudioBuffer, setProject]
  );

  const handleDeleteCue = useCallback(
    (cueId: string) => {
      setProject((prev) => ({
        ...prev,
        cues: prev.cues.filter((c) => c.id !== cueId),
      }));
      setSelectedCueId(null);
    },
    [setProject, setSelectedCueId]
  );

  const castingHandlers = useMemo(
    () => ({
      onAssignActor: (charId: string, actorId: string | null) =>
        setProject((prev) => ({
          ...prev,
          characters: prev.characters.map((c) => (c.id === charId ? { ...c, actorId } : c)),
        })),
      onCycleCharacterColor: (charId: string) =>
        setProject((prev) => ({
          ...prev,
          characters: prev.characters.map((c) => {
            if (c.id !== charId) return c;
            const idx = STUDIO_TRACK_COLORS.indexOf(
              c.color as (typeof STUDIO_TRACK_COLORS)[number]
            );
            return {
              ...c,
              color: STUDIO_TRACK_COLORS[(idx + 1) % STUDIO_TRACK_COLORS.length],
            };
          }),
        })),
      onUpdateCharacter: (charId: string, patch: Partial<Pick<Character, 'gender'>>) =>
        setProject((prev) => ({
          ...prev,
          characters: prev.characters.map((c) => (c.id === charId ? { ...c, ...patch } : c)),
        })),
      onAddCharacter: (
        name: string,
        note: string,
        gender?: VoiceGender,
        extra?: { role?: 'Main' | 'Supporting'; avatar?: string; aliases?: string[] }
      ) =>
        setProject((prev) => ({
          ...prev,
          characters: [
            ...prev.characters,
            {
              id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name,
              note,
              gender,
              role: extra?.role || 'Supporting',
              avatar: extra?.avatar,
              aliases: extra?.aliases,
              color: STUDIO_TRACK_COLORS[prev.characters.length % STUDIO_TRACK_COLORS.length],
              actorId: null,
              muted: false,
              solo: false,
            },
          ],
        })),
      onDeleteCharacter: (charId: string) =>
        setProject((prev) => {
          const remaining = prev.characters.filter((c) => c.id !== charId);
          const fallbackId = remaining[0]?.id || '';
          return {
            ...prev,
            characters: remaining,
            cues: prev.cues.map((q) =>
              q.characterId === charId ? { ...q, characterId: fallbackId } : q
            ),
          };
        }),
      onAddActor: (name: string, voiceType: string, gender?: VoiceGender) =>
        setProject((prev) => ({
          ...prev,
          actors: [
            ...prev.actors,
            {
              id: `actor-${Date.now()}`,
              name,
              voiceType,
              gender,
              color: STUDIO_TRACK_COLORS[(prev.actors.length + 3) % STUDIO_TRACK_COLORS.length],
            },
          ],
        })),
      onUpdateActor: (
        actorId: string,
        patch: Partial<Pick<VoiceActor, 'name' | 'voiceType' | 'color' | 'gender'>>
      ) =>
        setProject((prev) => ({
          ...prev,
          actors: prev.actors.map((a) => (a.id === actorId ? { ...a, ...patch } : a)),
        })),
      onDeleteActor: (actorId: string) =>
        setProject((prev) => ({
          ...prev,
          actors: prev.actors.filter((a) => a.id !== actorId),
          characters: prev.characters.map((c) =>
            c.actorId === actorId ? { ...c, actorId: null } : c
          ),
        })),
    }),
    [setProject]
  );

  return {
    castingHandlers,
    handleAutoClassifyGenders,
    handleAutoBalanceCast,
    handleShiftAllCues,
    handleSyncCuesToPlayhead,
    handleSwapLanguages,
    handleAssignCueCharacter,
    handleAddCue,
    handleUpdateCue,
    handleUpdateCueTiming,
    handleSelectActiveTake,
    handleUpdateSubtitleStyle,
    handleSaveSubtitlePreset,
    handleDeleteSubtitlePreset,
    handleLinkActorDiscord,
    handleToggleCharacterMute,
    handleToggleCharacterSolo,
    handleUpdateAudioTrack,
    handleDeleteAudioTrack,
    handleDeleteTake,
    handleDeleteCue,
  };
}
