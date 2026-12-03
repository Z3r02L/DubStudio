import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { CueLine, DubProject, SubtitleStyle } from './types/studio';
import { computeActorWorkloads } from './utils/workload';
import { loadSavedProject, saveProjectToStorage } from './utils/projectStorage';
import { useDubPlayback } from './hooks/useDubPlayback';
import { useMicRecorder } from './hooks/useMicRecorder';
import { useDiscordSync } from './hooks/useDiscordSync';
import { useStudioHotkeys } from './hooks/useStudioHotkeys';
import { useProjectMedia } from './hooks/useProjectMedia';
import { useProjectMutations } from './hooks/useProjectMutations';
import { useEditorControls } from './hooks/useEditorControls';
import { EditorLayoutPreset } from './components/VideoMonitor';
import { EditorWorkspace, InspectorTab } from './components/EditorWorkspace';
import { CastingWorkloadView } from './components/CastingWorkloadView';

const DiscordVoiceRoom = lazy(() =>
  import('./components/DiscordVoiceRoom').then((m) => ({ default: m.DiscordVoiceRoom }))
);
const OnlineCatalogView = lazy(() =>
  import('./components/OnlineCatalogView').then((m) => ({ default: m.OnlineCatalogView }))
);
const ExportStudioModal = lazy(() =>
  import('./components/ExportStudioModal').then((m) => ({ default: m.ExportStudioModal }))
);
const AudioTimingsModal = lazy(() =>
  import('./components/AudioTimingsModal').then((m) => ({ default: m.AudioTimingsModal }))
);
const VideoUrlModal = lazy(() =>
  import('./components/VideoUrlModal').then((m) => ({ default: m.VideoUrlModal }))
);

type WorkspaceTab = 'editor' | 'casting' | 'discord' | 'catalog';

const WORKSPACE_TABS: Array<[WorkspaceTab, string]> = [
  ['editor', 'Монтаж'],
  ['casting', 'Кастинг и роли'],
  ['discord', 'Discord-комната'],
  ['catalog', 'Онлайн-каталог'],
];

const PanelFallback = () => (
  <div className="flex-1 flex items-center justify-center gap-2 p-8 text-xs text-[#9BA4B5]">
    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
    <span>Загрузка модуля...</span>
  </div>
);

export default function App() {
  const initialRef = useRef(loadSavedProject());
  const [project, setProject] = useState<DubProject>(initialRef.current.project);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('style');
  const [selectedCueId, setSelectedCueId] = useState<string | null>(
    initialRef.current.project.cues[0]?.id || null
  );

  // Playback state
  const [currentTime, setCurrentTime] = useState<number>(
    initialRef.current.project.cues[0]?.startTime || 0
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  // Modals
  const [showExportModal, setShowExportModal] = useState(false);
  const [showVideoUrlModal, setShowVideoUrlModal] = useState(false);
  const [audioTimingsModalTab, setAudioTimingsModalTab] = useState<'extract' | 'online' | null>(
    null
  );

  // Media & latest-value refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const fullscreenContainerRef = useRef<HTMLDivElement | null>(null);
  const latestProjectRef = useRef<DubProject>(project);
  latestProjectRef.current = project;
  const currentTimeRef = useRef<number>(currentTime);
  currentTimeRef.current = currentTime;

  const {
    editorLayout,
    originalVolume,
    dubVolume,
    isFullscreen,
    osdFeedback,
    toast,
    showOsd,
    notify,
    dismissToast,
    handleEditorLayoutChange,
    handleToggleFullscreen,
    handleOriginalVolumeChange,
    handleDubVolumeChange,
    handleToggleOriginalMute,
    handleToggleDubMute,
    postYoutubeCmd,
  } = useEditorControls(fullscreenContainerRef, youtubeIframeRef);

  // Debounced localStorage persistence
  useEffect(() => {
    const timer = window.setTimeout(() => saveProjectToStorage(project), 350);
    return () => window.clearTimeout(timer);
  }, [project]);

  useEffect(() => {
    const flush = () => saveProjectToStorage(latestProjectRef.current);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const switchToEditor = useCallback(() => setActiveTab('editor'), []);
  const getCurrentTime = useCallback(() => currentTimeRef.current, []);

  const {
    discordStatus,
    refreshDiscordStatus,
    mountDiscordSessionTracks,
    handleStartSyncedDiscordRecord,
    handleStopDiscordRecordAndMount,
  } = useDiscordSync({
    actors: project.actors,
    audioTracksCount: project.audioTracks.length,
    currentTime,
    setProject,
    setIsPlaying,
    onSwitchToEditor: switchToEditor,
    notify,
  });

  const { workloads, allConflicts, unassignedCueCount } = useMemo(
    () => computeActorWorkloads(project.cues, project.characters, project.actors),
    [project.cues, project.characters, project.actors]
  );

  const selectedCue = useMemo(
    () => project.cues.find((c) => c.id === selectedCueId) || null,
    [project.cues, selectedCueId]
  );
  const selectedCueRef = useRef<CueLine | null>(selectedCue);
  selectedCueRef.current = selectedCue;

  // Amortized O(1) active/next cue resolution during sequential playback
  const lastCueIdxRef = useRef<number>(0);
  const { activeCue, nextCue } = useMemo(() => {
    const cues = project.cues;
    const len = cues.length;
    if (len === 0) return { activeCue: null, nextCue: null };

    let idx = Math.min(Math.max(0, lastCueIdxRef.current), len - 1);
    const prev = idx > 0 ? cues[idx - 1] : null;
    const cur = cues[idx];

    let exact: CueLine | null = null;
    if (
      cur &&
      currentTime >= cur.startTime &&
      currentTime <= cur.endTime &&
      (!prev || currentTime > prev.endTime)
    ) {
      exact = cur;
    } else if (
      idx + 1 < len &&
      currentTime >= cues[idx + 1].startTime &&
      currentTime <= cues[idx + 1].endTime &&
      currentTime > cur.endTime
    ) {
      idx = idx + 1;
      exact = cues[idx];
    } else {
      for (let i = 0; i < len; i++) {
        const c = cues[i];
        if (currentTime >= c.startTime && currentTime <= c.endTime) {
          exact = c;
          idx = i;
          break;
        }
        if (c.startTime > currentTime) {
          idx = Math.max(0, i - 1);
          break;
        }
      }
    }

    lastCueIdxRef.current = idx;

    let next: CueLine | null = null;
    for (let i = Math.max(0, idx); i < len; i++) {
      if (cues[i].startTime > currentTime) {
        next = cues[i];
        break;
      }
    }
    if (!next && idx > 0 && cues[0].startTime > currentTime) {
      next = cues[0];
    }

    const resolvedActive = exact || (!isPlaying ? selectedCue : null);
    return { activeCue: resolvedActive, nextCue: next };
  }, [project.cues, currentTime, isPlaying, selectedCue]);

  const {
    handleSeek,
    handleTogglePlay,
    handleStepCue,
    handlePlaybackRateChange,
    handlePlaySingleTake,
    invalidateAudioBuffer,
  } = useDubPlayback({
    project,
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    playbackRate,
    setPlaybackRate,
    originalVolume,
    dubVolume,
    selectedCueId,
    setSelectedCueId,
    videoRef,
    postYoutubeCmd,
    showOsd,
    notify,
  });

  const {
    isMicRecording,
    preRollCount,
    micLevel,
    startMicRecordingForCue,
    handleToggleMicRecord,
  } = useMicRecorder({
    cues: project.cues,
    selectedCue,
    setSelectedCueId,
    setProject,
    setIsPlaying,
    handleSeek,
    notify,
  });

  useStudioHotkeys({
    disabled: showExportModal || showVideoUrlModal || audioTimingsModalTab !== null,
    activeTab,
    isPlaying,
    currentTime,
    playbackRate,
    originalVolume,
    dubVolume,
    selectedCueId,
    characters: project.characters,
    setIsPlaying,
    setProject,
    handleTogglePlay,
    handleSeek,
    handleStepCue,
    handlePlaybackRateChange,
    handleOriginalVolumeChange,
    handleDubVolumeChange,
    handleToggleOriginalMute,
    handleToggleDubMute,
    handleToggleFullscreen,
    handleToggleMicRecord,
    handleEditorLayoutChange,
    showOsd,
    notify,
  });

  const {
    revokeLocalVideoUrl,
    handleImportAudioTracks,
    handleSelectOnlineVideo,
    handleVideoPlaybackError,
    handleUploadVideoFile,
    handleImportSubtitleFile,
    handleMountExtractedAudioTrack,
    handleApplyExtractedCues,
    handleApplyOnlineEpisode,
  } = useProjectMedia({
    initialProject: initialRef.current.project,
    wasSaved: initialRef.current.wasSaved,
    latestProjectRef,
    setProject,
    setIsPlaying,
    setSelectedCueId,
    setCurrentTime,
    handleSeek,
    onSwitchToEditor: switchToEditor,
    notify,
  });

  const {
    castingHandlers,
    handleAutoClassifyGenders,
    handleAutoBalanceCast,
    handleShiftAllCues,
    handleSyncCuesToPlayhead,
    handleSwapLanguages,
    handleUpdateCueTiming,
    handleToggleCharacterMute,
    handleToggleCharacterSolo,
    handleUpdateAudioTrack,
    handleDeleteAudioTrack,
    handleDeleteTake,
    handleDeleteCue,
  } = useProjectMutations({
    latestProjectRef,
    currentTimeRef,
    selectedCueRef,
    setProject,
    setSelectedCueId,
    invalidateAudioBuffer,
    notify,
  });

  const hasSecondaryLang = useMemo(
    () => project.cues.some((c) => Boolean(c.secondaryText?.trim())),
    [project.cues]
  );

  // Stable callbacks so React.memo panels do not re-render on 60fps currentTime ticks
  const handleSelectCueAndSeek = useCallback(
    (cue: CueLine) => {
      setSelectedCueId(cue.id);
      handleSeek(cue.startTime);
    },
    [handleSeek]
  );

  const handleEditCue = useCallback(
    (cue: CueLine) => {
      setSelectedCueId(cue.id);
      handleSeek(cue.startTime);
      setInspectorTab('cue');
    },
    [handleSeek]
  );

  const handleAssignCueCharacter = useCallback((cueId: string, characterId: string) => {
    setProject((prev) => ({
      ...prev,
      cues: prev.cues.map((c) => (c.id === cueId ? { ...c, characterId } : c)),
    }));
  }, []);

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
    setInspectorTab('cue');
  }, []);

  const handleImportSubFileCb = useCallback(
    (file: File) => {
      void handleImportSubtitleFile(file);
    },
    [handleImportSubtitleFile]
  );

  const handleUpdateSubtitleStyle = useCallback((nextStyle: SubtitleStyle) => {
    setProject((prev) => ({ ...prev, subtitleStyle: nextStyle }));
  }, []);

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
    [notify]
  );

  const handleDeleteSubtitlePreset = useCallback((id: string) => {
    setProject((prev) => ({
      ...prev,
      presets: prev.presets.filter((p) => p.id !== id),
    }));
  }, []);

  const handleUpdateCue = useCallback((cueId: string, patch: Partial<CueLine>) => {
    setProject((prev) => ({
      ...prev,
      cues: prev.cues
        .map((c) => (c.id === cueId ? { ...c, ...patch } : c))
        .sort((a, b) => a.startTime - b.startTime),
    }));
  }, []);

  const handleRecordForCue = useCallback(
    (cue: CueLine) => {
      void startMicRecordingForCue(cue);
    },
    [startMicRecordingForCue]
  );

  const handlePlayTakeCb = useCallback(
    (takeId: string) => {
      void handlePlaySingleTake(takeId);
    },
    [handlePlaySingleTake]
  );

  const handleSelectActiveTake = useCallback((cueId: string, takeId: string) => {
    setProject((prev) => ({
      ...prev,
      cues: prev.cues.map((c) => (c.id === cueId ? { ...c, activeTakeId: takeId } : c)),
    }));
  }, []);

  const handleOpenVideoUrlPrompt = useCallback(() => setShowVideoUrlModal(true), []);
  const handleOpenAudioTimingsModal = useCallback((tab: 'extract' | 'online') => {
    setAudioTimingsModalTab(tab);
  }, []);

  const handleImportAudioFiles = useCallback(
    (files: FileList) => {
      void handleImportAudioTracks(files);
    },
    [handleImportAudioTracks]
  );

  const handleEditorLayoutNoOsd = useCallback(
    (next: EditorLayoutPreset) => handleEditorLayoutChange(next, false),
    [handleEditorLayoutChange]
  );

  return (
    <div className="h-screen flex flex-col bg-[#0D0F13] text-[#E6EAF2] overflow-hidden">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-12 px-5 bg-[#14171D] border-b border-[#252A35] flex items-center justify-between gap-8 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('editor')}
          className="font-display text-[15px] font-bold tracking-tight text-[#E6EAF2] whitespace-nowrap shrink-0"
        >
          DubDesk Studio
        </button>

        <nav className="flex items-center gap-6 text-xs font-medium overflow-x-auto">
          {WORKSPACE_TABS.map(([tab, label]) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`py-3.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-amber-400 text-[#E6EAF2]'
                    : 'border-transparent text-[#9BA4B5] hover:text-[#E6EAF2]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0"
          >
            Экспорт
          </button>
        </div>
      </header>

      {/* Main Active Workspace */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'editor' && (
          <EditorWorkspace
            project={project}
            editorLayout={editorLayout}
            inspectorTab={inspectorTab}
            onInspectorTabChange={setInspectorTab}
            selectedCueId={selectedCueId}
            selectedCue={selectedCue}
            activeCue={activeCue}
            nextCue={nextCue}
            hasSecondaryLang={hasSecondaryLang}
            workloads={workloads}
            allConflicts={allConflicts}
            unassignedCueCount={unassignedCueCount}
            currentTime={currentTime}
            getCurrentTime={getCurrentTime}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            originalVolume={originalVolume}
            dubVolume={dubVolume}
            isFullscreen={isFullscreen}
            osdFeedback={osdFeedback}
            isMicRecording={isMicRecording}
            preRollCount={preRollCount}
            micLevel={micLevel}
            discordStatus={discordStatus}
            videoRef={videoRef}
            youtubeIframeRef={youtubeIframeRef}
            fullscreenContainerRef={fullscreenContainerRef}
            castingHandlers={castingHandlers}
            onSelectCueAndSeek={handleSelectCueAndSeek}
            onEditCue={handleEditCue}
            onAssignCueCharacter={handleAssignCueCharacter}
            onAddCue={handleAddCue}
            onImportSubtitleFile={handleImportSubFileCb}
            onSwapLanguages={handleSwapLanguages}
            onSelectOnlineVideo={handleSelectOnlineVideo}
            onVideoPlaybackError={handleVideoPlaybackError}
            onPlaybackRateChange={handlePlaybackRateChange}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onStepCue={handleStepCue}
            onOriginalVolumeChange={handleOriginalVolumeChange}
            onDubVolumeChange={handleDubVolumeChange}
            onToggleOriginalMute={handleToggleOriginalMute}
            onToggleDubMute={handleToggleDubMute}
            onUploadVideoFile={handleUploadVideoFile}
            onOpenVideoUrlPrompt={handleOpenVideoUrlPrompt}
            onOpenAudioTimingsModal={handleOpenAudioTimingsModal}
            onEditorLayoutChange={handleEditorLayoutNoOsd}
            onToggleFullscreen={handleToggleFullscreen}
            onToggleMicRecord={handleToggleMicRecord}
            onUpdateSubtitleStyle={handleUpdateSubtitleStyle}
            onSaveSubtitlePreset={handleSaveSubtitlePreset}
            onDeleteSubtitlePreset={handleDeleteSubtitlePreset}
            onAutoBalanceCast={handleAutoBalanceCast}
            onAutoClassifyGenders={handleAutoClassifyGenders}
            onUpdateCue={handleUpdateCue}
            onDeleteCue={handleDeleteCue}
            onRecordForCue={handleRecordForCue}
            onPlayTake={handlePlayTakeCb}
            onSelectActiveTake={handleSelectActiveTake}
            onDeleteTake={handleDeleteTake}
            onUpdateCueTiming={handleUpdateCueTiming}
            onShiftAllCues={handleShiftAllCues}
            onSyncCuesToPlayhead={handleSyncCuesToPlayhead}
            onToggleCharacterMute={handleToggleCharacterMute}
            onToggleCharacterSolo={handleToggleCharacterSolo}
            onUpdateAudioTrack={handleUpdateAudioTrack}
            onDeleteAudioTrack={handleDeleteAudioTrack}
            onImportAudioTracks={handleImportAudioFiles}
          />
        )}

        {activeTab === 'casting' && (
          <div className="flex-1 overflow-y-auto">
            <CastingWorkloadView
              characters={project.characters}
              actors={project.actors}
              cues={project.cues}
              workloads={workloads}
              conflicts={allConflicts}
              unassignedCueCount={unassignedCueCount}
              {...castingHandlers}
              onAutoBalanceCast={handleAutoBalanceCast}
              onAutoClassifyGenders={handleAutoClassifyGenders}
              onJumpToTime={(sec) => {
                setActiveTab('editor');
                handleSeek(sec);
              }}
            />
          </div>
        )}

        {activeTab === 'discord' && (
          <div className="flex-1 overflow-y-auto flex flex-col">
            <Suspense fallback={<PanelFallback />}>
              <DiscordVoiceRoom
                status={discordStatus}
                currentTime={currentTime}
                actors={project.actors}
                audioTracks={project.audioTracks}
                onRefreshStatus={refreshDiscordStatus}
                onStartSyncedDiscordRecord={handleStartSyncedDiscordRecord}
                onStopDiscordRecordAndMount={handleStopDiscordRecordAndMount}
                onMountDiscordSession={mountDiscordSessionTracks}
                onImportAudioTracks={handleImportAudioTracks}
                onUpdateAudioTrack={handleUpdateAudioTrack}
                onDeleteAudioTrack={handleDeleteAudioTrack}
                onLinkActorDiscord={(actorId, discordUserId) => {
                  setProject((prev) => ({
                    ...prev,
                    actors: prev.actors.map((a) =>
                      a.id === actorId ? { ...a, discordUserId } : a
                    ),
                  }));
                  notify('Участник Discord привязан к актёру.');
                }}
                onNotify={notify}
              />
            </Suspense>
          </div>
        )}

        {activeTab === 'catalog' && (
          <div className="flex-1 overflow-y-auto flex flex-col">
            <Suspense fallback={<PanelFallback />}>
              <OnlineCatalogView
                currentMalId={project.meta.malId}
                currentImdbId={project.meta.imdbId}
                onApplyOnlineEpisode={handleApplyOnlineEpisode}
                onNotify={notify}
              />
            </Suspense>
          </div>
        )}
      </main>

      <Suspense fallback={null}>
        {showVideoUrlModal && (
          <VideoUrlModal
            initialUrl={
              project.videoUrl && !project.videoUrl.startsWith('blob:') ? project.videoUrl : ''
            }
            onClose={() => setShowVideoUrlModal(false)}
            onApply={(parsed) => {
              revokeLocalVideoUrl();
              if (!parsed) {
                setProject((prev) => ({
                  ...prev,
                  videoUrl: null,
                  videoSourceKind: null,
                  videoLabel: undefined,
                }));
                setShowVideoUrlModal(false);
                notify('Включён режим раскадровки серии.');
                return;
              }
              setIsPlaying(false);
              setProject((prev) => ({
                ...prev,
                videoUrl: parsed.url,
                videoSourceKind: parsed.kind,
                videoLabel: parsed.label,
              }));
              setShowVideoUrlModal(false);
              notify(
                `Онлайн-видео подключено (${parsed.kind === 'youtube' ? 'YouTube' : 'поток URL'}).`
              );
            }}
          />
        )}

        {audioTimingsModalTab && (
          <AudioTimingsModal
            meta={project.meta}
            videoUrl={project.videoUrl}
            videoSourceKind={project.videoSourceKind}
            videoLabel={project.videoLabel}
            characters={project.characters}
            existingAudioTracks={project.audioTracks}
            initialTab={audioTimingsModalTab}
            initialOnlineTracks={project.onlineAudioTracks || []}
            onClose={() => setAudioTimingsModalTab(null)}
            onMountAudioTrack={handleMountExtractedAudioTrack}
            onApplyExtractedCues={handleApplyExtractedCues}
            onNotify={notify}
          />
        )}

        {showExportModal && (
          <ExportStudioModal
            project={project}
            videoRef={videoRef}
            originalVolume={originalVolume}
            dubVolume={dubVolume}
            onClose={() => setShowExportModal(false)}
            onImportProjectJson={(imported) => {
              setProject(imported);
              setSelectedCueId(imported.cues[0]?.id || null);
              setCurrentTime(imported.cues[0]?.startTime || 0);
              notify('Проект восстановлен из JSON.');
            }}
            onNotify={notify}
          />
        )}
      </Suspense>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 pl-4 pr-2.5 py-2.5 bg-[#1B1F28] border border-amber-500/50 text-xs text-[#E6EAF2] rounded shadow-xl max-w-md flex items-center gap-3"
        >
          <span className="leading-snug">{toast}</span>
          <button
            type="button"
            onClick={dismissToast}
            className="p-1 text-[#9BA4B5] hover:text-[#E6EAF2] rounded shrink-0"
            aria-label="Скрыть уведомление"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
