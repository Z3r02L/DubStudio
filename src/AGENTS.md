# src

## Purpose
DubDesk Studio frontend React 19 SPA: video/subtitle dubbing workspace, multi-track timeline, voice casting & workload balancing, Discord recording controls, online catalog import, and WebM/ASS export.

## Ownership
- `main.tsx`, `index.css`: React entry point and Tailwind v4 global styles.
- `App.tsx`: Top-level workspace shell, project state orchestration, keyboard shortcuts, and lazy-loaded modal/tab coordination.
- `types/studio.ts`, `types/studioDefaults.ts`: Core domain types (`DubProject`, `Character`, `VoiceActor`, `VoiceGender`, `CueLine`, `SubtitleStyle`, `SessionAudioTrack`, etc.), built-in subtitle presets, and fallback project factory (re-exported via `types/studio.ts`).
- `hooks/`: Reusable stateful domain hooks (`useDubPlayback.ts`, `useEditorControls.ts`, `useMicRecorder.ts`, `useDiscordSync.ts`, `useStudioHotkeys.ts`, `useProjectMedia.ts`, `useStartupHydration.ts`, `useProjectMutations.ts`).
- `components/`: Interactive studio panels and modals.
- `utils/`: Pure client engines, IndexedDB audio storage, subtitle parsers/exporters, speech VAD, project persistence, and casting workload logic.

## Local Contracts
- Persist project metadata in `localStorage` without `blob:` video URLs; store binary audio blobs in IndexedDB via `utils/audioDb.ts`.
- Keep keyboard shortcuts layout-independent using `KeyboardEvent.code` so RU and EN keyboard layouts behave identically.
- Clean up `AudioContext`, `MediaStream`, `requestAnimationFrame`, WebSocket, and `URL.createObjectURL` resources on stop/unmount.

## Work Guidance
- Use Tailwind CSS classes; avoid inline style sheets or separate CSS files.
- Keep `App.tsx` focused on orchestration; put stateful media/recording/WS lifecycles in `src/hooks/` and pure logic in `src/utils/`.

## Verification
- `npm run build` (`vite build`) and `npm run lint` (`tsc --noEmit`).

## Child DOX Index
- `components/AGENTS.md`: Workspace panels, modals, and modular subcomponent groups (`video/`, `timeline/`, `audio/`, `catalog/`, `casting/`, `discord/`, `subtitle/`).
- `utils/AGENTS.md`: Pure domain logic, media export helpers, storage helpers, and assert-based self-checks.
