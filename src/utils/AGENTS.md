# src/utils

## Purpose
Client-side pure domain logic, IndexedDB audio blob storage, project `localStorage` persistence, subtitle parsing/exporting, client VAD speech extraction, and casting workload/gender-balancing algorithms.

## Ownership
- `workload.ts`: Actor conflict detection, workload stats, actor/character gender inference (`inferActorGender`, `inferCharacterGender`, `autoClassifyCharactersGender`), and `smartAutoBalanceCast`.
- `workload.check.ts`: Assert-based self-check covering gender inference, conflict detection, and smart auto-balancing.
- `projectStorage.ts`: `localStorage` project/layout serialization and video URL parsing (`parseVideoUrlInput`).
- `audioDb.ts`: IndexedDB binary blob persistence, waveform peak decoding, and audible track filtering.
- `subtitles.ts`: Public barrel re-exporting `subtitleParser.ts` (SRT/VTT/ASS/MicroDVD parsing, sign/drawing/OP-ED filtering, dual-speaker splitting, timecodes), `subtitleAlignment.ts` (pre-indexed alias/translit character matching, median-offset secondary alignment, `shiftCuesTiming`, `buildCuesFromParsedSubtitles`), and `subtitleExporter.ts` (SRT/ASS/CSV export & download).
- `subtitles.check.ts`: Assert-based self-check covering ASS filtering, dual-speaker splitting, character alias matching, median-offset secondary alignment, M/F classification, timeline shift, and `cueNavigation.ts`.
- `cueNavigation.ts`: Amortized O(1) active/next cue resolution (`resolveActiveAndNextCue`) during sequential playback with seek fallback.
- `projectMediaHelpers.ts`: Pure project patch builder for extracted cue timings (`buildExtractedCuesProjectPatch`) and proxied online audio preparation (`fetchAndPrepareOnlineAudio`).
- `speechExtractor.ts`: Media fetch with progress, AudioBuffer decoding, client-side VAD segmentation, and mono WAV slice encoding.
- `exportMedia.ts`: Client-side dub export pipelines (`exportStemsZipArchive`, `exportMixedWavFile`, `exportDubbedVideoWebmFile`, and audible cue/track collection).

## Local Contracts
- Pure utilities must not depend on React component state.
- `smartAutoBalanceCast` must prioritize exact gender match (`male`/`female`), fall back to universal (`neutral`) actors before cross-gender assignments, minimize actor timing conflicts (`CONFLICT_MIN_GAP_SEC = 0.8`), and balance speech duration.

## Work Guidance
- Keep non-trivial algorithms accompanied by a small runnable assert-based `.check.ts` script (`npx tsx`).

## Verification
- `npx tsx src/utils/workload.check.ts`
- `npx tsx src/utils/subtitles.check.ts`
- `npm run lint`

## Child DOX Index
- None.
