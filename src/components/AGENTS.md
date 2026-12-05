# src/components

## Purpose
UI components for the DubDesk Studio editor, casting, Discord room, online catalog, subtitle styling, audio timing extraction, and export modals.

## Ownership
- `EditorWorkspace.tsx`: Editor tab layout combining video monitor, timeline, script panel, and inspector with responsive slide-over drawers on `<1024px` viewports.
- `VideoMonitor.tsx` & `video/`: Video/HLS (lazy-loaded `hls.js`)/YouTube stage coordinating `video/MonitorHeaderBar.tsx`, `video/SubtitleOverlay.tsx`, `video/TransportBar.tsx`, `video/VerticalVolumeControl.tsx`, `video/VideoScrubber.tsx`, and `video/HotkeysPopover.tsx`.
- `MultiTrackTimeline.tsx` & `timeline/`: Multi-track cue & audio waveform timeline with playhead follow toggle and Ctrl/Alt wheel zoom, isolating memoized `timeline/TimelineToolbar.tsx`, `timeline/TimelineTrackHeaders.tsx`, and `timeline/TimelineTrackGrid.tsx` from 60fps playhead updates.
- `CastingWorkloadView.tsx` & `casting/`: Role-to-actor assignment (`casting/RoleAssignmentList.tsx`), isolated online AniDB search/import (`casting/AnidbCharacterSearchPanel.tsx`), and workload/conflict panel (`casting/ActorWorkloadPanel.tsx`) with automatic Male/Female/Neutral grouping, `Авто М/Ж` and `Авто-баланс` triggers, and local character filter.
- `CueScriptPanel.tsx`, `CueInspectorPanel.tsx`, `SubtitleStyler.tsx` & `subtitle/`: Memoized script list (status filter, search, auto-scroll), selected cue takes/timing inspector (playhead snap, live reading pace), and subtitle appearance controls backed by `subtitle/SubtitleStylePrimitives.tsx`.
- `AudioTimingsModal.tsx` & `audio/`: Modal shell coordinating `audio/ExtractTimingsTab.tsx` (using `audio/ExtractionMethodPanel.tsx` and `audio/ExtractedTimingsPreview.tsx`) and `audio/OnlineAudioTab.tsx`.
- `OnlineCatalogView.tsx` & `catalog/`: Online catalog browser coordinating `catalog/CatalogSearchPane.tsx` and `catalog/EpisodeDetailsPane.tsx`.
- `DiscordVoiceRoom.tsx` & `discord/`: Discord recording workspace coordinating `discord/BotConnectionPanel.tsx` and `discord/MultiTrackMixerPanel.tsx`.
- `ExportStudioModal.tsx`, `VideoUrlModal.tsx`: Export dialog (delegating ZIP/WAV/WebM generation to `utils/exportMedia.ts`) and external video URL modal.

## Local Contracts
- `VideoMonitor.tsx` exports `EditorLayoutPreset`, `PLAYBACK_RATES`, `PlayerOsdState`, and `buildSubtitleTextShadow` (re-exported from `video/SubtitleOverlay.tsx` and `video/TransportBar.tsx`, consumed by `App.tsx`, `EditorWorkspace.tsx`, `useEditorControls.ts`, and `utils/exportMedia.ts`).
- Subtitle color/shadow bindings (`textColorFromActor`, `shadowColorFromActor`) must stay consistent across `SubtitleStyler.tsx`, `video/SubtitleOverlay.tsx`, and `utils/exportMedia.ts`.
- Pre-index cue collections with `useMemo` rather than filtering all cues per character/actor inside render loops; keep `MultiTrackTimeline` memoized grid and memoized side panels (`CueScriptPanel`, `CueInspectorPanel`, `SubtitleStyler`) free of 60fps `currentTime` props.
- Modals support Escape key and backdrop dismissal (guarded while long-running operations are active) and carry `role="dialog" aria-modal="true"`.

## Work Guidance
- Maintain dark studio palette (`#0D0F13`, `#14171D`, `#252A35`, amber accents), tabular numerals (`font-mono-tabular`), and `whitespace-nowrap` on toolbar buttons.

## Verification
- `npm run build` and `npm run lint`.

## Child DOX Index
- None (`video/`, `timeline/`, `audio/`, `catalog/`, `casting/`, `discord/`, and `subtitle/` subcomponents are governed directly by this doc).
