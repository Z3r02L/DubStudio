import React, { useCallback, useState } from 'react';
import { ListVideo, SlidersHorizontal, X } from 'lucide-react';
import {
  ActorConflict,
  ActorWorkload,
  Character,
  CueLine,
  DiscordStatus,
  DubProject,
  OnlineVideoSource,
  SessionAudioTrack,
  SubtitleStyle,
  VoiceActor,
  VoiceGender,
} from '../types/studio';
import { EditorLayoutPreset, PlayerOsdState, VideoMonitor } from './VideoMonitor';
import { SubtitleStyler } from './SubtitleStyler';
import { CueScriptPanel } from './CueScriptPanel';
import { MultiTrackTimeline } from './MultiTrackTimeline';
import { CastingWorkloadView } from './CastingWorkloadView';
import { CueInspectorPanel } from './CueInspectorPanel';

export type InspectorTab = 'style' | 'roles' | 'cue';

const INSPECTOR_TABS: Array<[InspectorTab, string]> = [
  ['style', 'Субтитры'],
  ['roles', 'Роли'],
  ['cue', 'Реплика'],
];

interface CastingHandlers {
  onAssignActor: (characterId: string, actorId: string | null) => void;
  onCycleCharacterColor: (characterId: string) => void;
  onUpdateCharacter: (characterId: string, patch: Partial<Pick<Character, 'gender'>>) => void;
  onAddCharacter: (
    name: string,
    note: string,
    gender?: VoiceGender,
    extra?: { role?: 'Main' | 'Supporting'; avatar?: string; aliases?: string[] }
  ) => void;
  onDeleteCharacter: (characterId: string) => void;
  onAddActor: (name: string, voiceType: string, gender?: VoiceGender) => void;
  onUpdateActor: (
    actorId: string,
    patch: Partial<Pick<VoiceActor, 'name' | 'voiceType' | 'color' | 'gender'>>
  ) => void;
  onDeleteActor: (actorId: string) => void;
}

interface EditorWorkspaceProps {
  project: DubProject;
  editorLayout: EditorLayoutPreset;
  inspectorTab: InspectorTab;
  onInspectorTabChange: (tab: InspectorTab) => void;
  selectedCueId: string | null;
  selectedCue: CueLine | null;
  activeCue: CueLine | null;
  nextCue: CueLine | null;
  hasSecondaryLang: boolean;
  workloads: ActorWorkload[];
  allConflicts: ActorConflict[];
  unassignedCueCount: number;
  currentTime: number;
  getCurrentTime: () => number;
  isPlaying: boolean;
  playbackRate: number;
  originalVolume: number;
  dubVolume: number;
  isFullscreen: boolean;
  osdFeedback: PlayerOsdState | null;
  isMicRecording: boolean;
  preRollCount: number | null;
  micLevel: number;
  discordStatus: DiscordStatus | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  youtubeIframeRef: React.RefObject<HTMLIFrameElement | null>;
  fullscreenContainerRef: React.RefObject<HTMLDivElement | null>;
  castingHandlers: CastingHandlers;
  onSelectCueAndSeek: (cue: CueLine) => void;
  onEditCue: (cue: CueLine) => void;
  onAssignCueCharacter: (cueId: string, characterId: string) => void;
  onAddCue: () => void;
  onImportSubtitleFile: (file: File) => void;
  onSwapLanguages: () => void;
  onSelectOnlineVideo: (source: OnlineVideoSource) => void;
  onVideoPlaybackError: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onStepCue: (direction: -1 | 1) => void;
  onOriginalVolumeChange: (v: number) => void;
  onDubVolumeChange: (v: number) => void;
  onToggleOriginalMute: () => void;
  onToggleDubMute: () => void;
  onUploadVideoFile: (file: File) => void;
  onOpenVideoUrlPrompt: () => void;
  onOpenAudioTimingsModal: (tab: 'extract' | 'online') => void;
  onEditorLayoutChange: (layout: EditorLayoutPreset) => void;
  onToggleFullscreen: () => void;
  onToggleMicRecord: () => void;
  onUpdateSubtitleStyle: (next: SubtitleStyle) => void;
  onSaveSubtitlePreset: (name: string) => void;
  onDeleteSubtitlePreset: (id: string) => void;
  onAutoBalanceCast: () => void;
  onAutoClassifyGenders: () => void;
  onUpdateCue: (cueId: string, patch: Partial<CueLine>) => void;
  onDeleteCue: (cueId: string) => void;
  onRecordForCue: (cue: CueLine) => void;
  onPlayTake: (takeId: string) => void;
  onSelectActiveTake: (cueId: string, takeId: string) => void;
  onDeleteTake: (cueId: string, takeId: string) => void;
  onUpdateCueTiming: (cueId: string, startTime: number, endTime: number) => void;
  onShiftAllCues: (deltaSec: number) => void;
  onSyncCuesToPlayhead: () => void;
  onToggleCharacterMute: (charId: string) => void;
  onToggleCharacterSolo: (charId: string) => void;
  onUpdateAudioTrack: (trackId: string, patch: Partial<SessionAudioTrack>) => void;
  onDeleteAudioTrack: (trackId: string) => void;
  onImportAudioTracks: (files: FileList) => void;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  project,
  editorLayout,
  inspectorTab,
  onInspectorTabChange,
  selectedCueId,
  selectedCue,
  activeCue,
  nextCue,
  hasSecondaryLang,
  workloads,
  allConflicts,
  unassignedCueCount,
  currentTime,
  getCurrentTime,
  isPlaying,
  playbackRate,
  originalVolume,
  dubVolume,
  isFullscreen,
  osdFeedback,
  isMicRecording,
  preRollCount,
  micLevel,
  discordStatus,
  videoRef,
  youtubeIframeRef,
  fullscreenContainerRef,
  castingHandlers,
  onSelectCueAndSeek,
  onEditCue,
  onAssignCueCharacter,
  onAddCue,
  onImportSubtitleFile,
  onSwapLanguages,
  onSelectOnlineVideo,
  onVideoPlaybackError,
  onPlaybackRateChange,
  onTogglePlay,
  onSeek,
  onStepCue,
  onOriginalVolumeChange,
  onDubVolumeChange,
  onToggleOriginalMute,
  onToggleDubMute,
  onUploadVideoFile,
  onOpenVideoUrlPrompt,
  onOpenAudioTimingsModal,
  onEditorLayoutChange,
  onToggleFullscreen,
  onToggleMicRecord,
  onUpdateSubtitleStyle,
  onSaveSubtitlePreset,
  onDeleteSubtitlePreset,
  onAutoBalanceCast,
  onAutoClassifyGenders,
  onUpdateCue,
  onDeleteCue,
  onRecordForCue,
  onPlayTake,
  onSelectActiveTake,
  onDeleteTake,
  onUpdateCueTiming,
  onShiftAllCues,
  onSyncCuesToPlayhead,
  onToggleCharacterMute,
  onToggleCharacterSolo,
  onUpdateAudioTrack,
  onDeleteAudioTrack,
  onImportAudioTracks,
}) => {
  const [compactDrawer, setCompactDrawer] = useState<'script' | 'inspector' | null>(null);

  const handleOpenExtractTimings = useCallback(
    () => onOpenAudioTimingsModal('extract'),
    [onOpenAudioTimingsModal]
  );

  const renderInspectorBody = () => (
    <>
      <div className="flex border-b border-[#252A35] text-xs shrink-0">
        {INSPECTOR_TABS.map(([t, label]) => (
          <button
            key={t}
            type="button"
            onClick={() => onInspectorTabChange(t)}
            className={`flex-1 py-2.5 font-medium border-b-2 transition-colors whitespace-nowrap ${
              inspectorTab === t
                ? 'border-amber-400 text-[#E6EAF2] bg-[#181C24]'
                : 'border-transparent text-[#9BA4B5] hover:text-[#E6EAF2]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto">
        {inspectorTab === 'style' && (
          <SubtitleStyler
            style={project.subtitleStyle}
            presets={project.presets}
            onChange={onUpdateSubtitleStyle}
            onSavePreset={onSaveSubtitlePreset}
            onDeletePreset={onDeleteSubtitlePreset}
          />
        )}

        {inspectorTab === 'roles' && (
          <CastingWorkloadView
            compact
            malId={project.meta.malId}
            anidbId={project.meta.anidbId}
            characters={project.characters}
            actors={project.actors}
            cues={project.cues}
            workloads={workloads}
            conflicts={allConflicts}
            unassignedCueCount={unassignedCueCount}
            {...castingHandlers}
            onAutoBalanceCast={onAutoBalanceCast}
            onAutoClassifyGenders={onAutoClassifyGenders}
            onJumpToTime={onSeek}
          />
        )}

        {inspectorTab === 'cue' && (
          <CueInspectorPanel
            cue={selectedCue}
            characters={project.characters}
            getCurrentTime={getCurrentTime}
            onUpdateCue={onUpdateCue}
            onDeleteCue={onDeleteCue}
            onRecordForCue={onRecordForCue}
            onPlayTake={onPlayTake}
            onSelectActiveTake={onSelectActiveTake}
            onDeleteTake={onDeleteTake}
          />
        )}
      </div>
    </>
  );

  return (
    <>
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {editorLayout === 'montage' && (
          <aside className="hidden md:flex flex-col w-[290px] xl:w-[310px] shrink-0 min-h-0">
            <CueScriptPanel
              cues={project.cues}
              characters={project.characters}
              actors={project.actors}
              selectedCueId={selectedCueId}
              activeCueId={activeCue?.id || null}
              hasSecondaryLang={hasSecondaryLang}
              activeSubLang={project.meta.activeSubLang}
              onSelectCue={onSelectCueAndSeek}
              onEditCue={onEditCue}
              onAssignCueCharacter={onAssignCueCharacter}
              onAddCue={onAddCue}
              onImportSubtitleFile={onImportSubtitleFile}
              onSwapLanguages={onSwapLanguages}
            />
          </aside>
        )}

        <section className="flex-1 min-w-0 min-h-0 flex flex-col relative">
          {/* Compact Viewport Drawer Triggers when side panels are hidden (<1024px) */}
          {editorLayout === 'montage' && !isFullscreen && (
            <div className="lg:hidden flex items-center justify-between gap-2 px-3 py-1 bg-[#111318] border-b border-[#252A35] text-[11px]">
              <button
                type="button"
                onClick={() => setCompactDrawer((v) => (v === 'script' ? null : 'script'))}
                className="md:hidden flex items-center gap-1.5 px-2 py-1 bg-[#1B1F28] border border-[#252A35] hover:border-amber-500/50 text-[#E6EAF2] rounded whitespace-nowrap"
              >
                <ListVideo className="w-3.5 h-3.5 text-amber-400" />
                <span>Реплики ({project.cues.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setCompactDrawer((v) => (v === 'inspector' ? null : 'inspector'))}
                className="ml-auto flex items-center gap-1.5 px-2 py-1 bg-[#1B1F28] border border-[#252A35] hover:border-amber-500/50 text-[#E6EAF2] rounded whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                <span>Инспектор (Субтитры / Роли / Реплика)</span>
              </button>
            </div>
          )}

          <VideoMonitor
            videoRef={videoRef}
            youtubeIframeRef={youtubeIframeRef}
            fullscreenContainerRef={fullscreenContainerRef}
            videoUrl={project.videoUrl}
            videoSourceKind={project.videoSourceKind}
            videoLabel={project.videoLabel}
            onlineVideos={project.onlineVideos}
            onSelectOnlineVideo={onSelectOnlineVideo}
            onVideoPlaybackError={onVideoPlaybackError}
            meta={project.meta}
            currentTime={currentTime}
            durationSec={project.durationSec}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            onPlaybackRateChange={onPlaybackRateChange}
            onTogglePlay={onTogglePlay}
            onSeek={onSeek}
            onStepCue={onStepCue}
            cues={project.cues}
            activeCue={activeCue}
            nextCue={nextCue}
            characters={project.characters}
            actors={project.actors}
            subtitleStyle={project.subtitleStyle}
            originalVolume={originalVolume}
            dubVolume={dubVolume}
            onOriginalVolumeChange={onOriginalVolumeChange}
            onDubVolumeChange={onDubVolumeChange}
            onToggleOriginalMute={onToggleOriginalMute}
            onToggleDubMute={onToggleDubMute}
            onUploadVideoFile={onUploadVideoFile}
            onOpenVideoUrlPrompt={onOpenVideoUrlPrompt}
            onOpenExtractTimings={handleOpenExtractTimings}
            editorLayout={editorLayout}
            onEditorLayoutChange={onEditorLayoutChange}
            isFullscreen={isFullscreen}
            onToggleFullscreen={onToggleFullscreen}
            osdFeedback={osdFeedback}
            isMicRecording={isMicRecording}
            preRollCount={preRollCount}
            micLevel={micLevel}
            onToggleMicRecord={onToggleMicRecord}
            isDiscordRecording={Boolean(discordStatus?.recording)}
            discordChannelName={discordStatus?.connectedChannelName || null}
          />
        </section>

        {editorLayout === 'montage' && (
          <aside className="hidden lg:flex flex-col w-[330px] xl:w-[350px] shrink-0 min-h-0 bg-[#14171D] border-l border-[#252A35]">
            {renderInspectorBody()}
          </aside>
        )}

        {/* Responsive Slide-Over Drawer for narrow viewports */}
        {editorLayout === 'montage' && compactDrawer && (
          <div
            onClick={() => setCompactDrawer(null)}
            className="lg:hidden absolute inset-0 z-40 bg-black/60 flex justify-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[360px] h-full bg-[#14171D] border-l border-[#323948] flex flex-col shadow-2xl"
            >
              <div className="px-3.5 py-2 border-b border-[#252A35] flex items-center justify-between text-xs shrink-0">
                <span className="font-display font-semibold text-[#E6EAF2]">
                  {compactDrawer === 'script' ? 'Список реплик' : 'Инспектор студии'}
                </span>
                <button
                  type="button"
                  onClick={() => setCompactDrawer(null)}
                  className="p-1 text-[#9BA4B5] hover:text-[#E6EAF2] rounded"
                  aria-label="Закрыть панель"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0 flex flex-col">
                {compactDrawer === 'script' ? (
                  <CueScriptPanel
                    cues={project.cues}
                    characters={project.characters}
                    actors={project.actors}
                    selectedCueId={selectedCueId}
                    activeCueId={activeCue?.id || null}
                    hasSecondaryLang={hasSecondaryLang}
                    activeSubLang={project.meta.activeSubLang}
                    onSelectCue={(cue) => {
                      onSelectCueAndSeek(cue);
                      setCompactDrawer(null);
                    }}
                    onEditCue={(cue) => {
                      onEditCue(cue);
                      setCompactDrawer('inspector');
                    }}
                    onAssignCueCharacter={onAssignCueCharacter}
                    onAddCue={onAddCue}
                    onImportSubtitleFile={onImportSubtitleFile}
                    onSwapLanguages={onSwapLanguages}
                  />
                ) : (
                  renderInspectorBody()
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {editorLayout !== 'watch' && (
        <div
          className={
            editorLayout === 'balanced'
              ? 'h-[168px] xl:h-[188px] shrink-0'
              : 'h-[260px] xl:h-[290px] shrink-0'
          }
        >
          <MultiTrackTimeline
            compact={editorLayout === 'balanced'}
            durationSec={project.durationSec}
            currentTime={currentTime}
            isPlaying={isPlaying}
            characters={project.characters}
            actors={project.actors}
            cues={project.cues}
            audioTracks={project.audioTracks}
            conflicts={allConflicts}
            selectedCueId={selectedCueId}
            onSeek={onSeek}
            onSelectCue={onSelectCueAndSeek}
            onUpdateCueTiming={onUpdateCueTiming}
            onShiftAllCues={onShiftAllCues}
            onSyncCuesToPlayhead={onSyncCuesToPlayhead}
            onToggleCharacterMute={onToggleCharacterMute}
            onToggleCharacterSolo={onToggleCharacterSolo}
            onUpdateAudioTrack={onUpdateAudioTrack}
            onDeleteAudioTrack={onDeleteAudioTrack}
            onImportAudioTracks={onImportAudioTracks}
            onOpenAudioTimingsModal={onOpenAudioTimingsModal}
          />
        </div>
      )}
    </>
  );
};
