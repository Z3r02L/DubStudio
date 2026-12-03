# server

## Purpose
Backend services mounted by `/server.ts` for online catalog/subtitle/video/audio discovery, media proxying with Gemini speech timing analysis, and Discord voice channel multi-track recording.

## Ownership
- `onlineCatalog.ts`: Public barrel re-exporting catalog, subtitle, video, and audio discovery APIs consumed by `/server.ts`.
- `catalog/`: Domain modules backing `onlineCatalog.ts` (`types.ts`, `shared.ts` with bounded cache + `fetchJsonWithTimeout`/`fetchTextWithTimeout`, `catalogSearch.ts` for catalog search & IMDb resolution, `catalogDetails.ts` for MAL/AniLibria/IMDb details + Shikimori/AniList character enrichment, `subtitles.ts` for AniSub.tv/Anime365/OpenSubtitles/SubtitleCat search, `subtitleDownload.ts` for allowlisted download/decoding/quality scoring, `videoProviders.ts` barrel over `providers/mediaClassifier.ts`, `providers/rutube.ts`, `providers/kodikJoy.ts`, `providers/anisubTv.ts`, `mediaDiscovery.ts` for video discovery, and `audioDiscovery.ts` for online audio discovery).
- `audioAnalysis.ts`: Streaming HTTP proxy (`/api/media/proxy`) and Gemini-based speech timing & speaker gender extraction (`extractTimingsWithGemini`).
- `discordVoice.ts`: `DiscordVoiceManager` managing guild discovery, voice channel join/leave, multi-user PCM/WAV capture, and WebSocket status broadcasts.

## Local Contracts
- `server.ts` imports all catalog/media functions exclusively from `./server/onlineCatalog.ts`; preserve exported function signatures and return shapes.
- Keep strict URL/host allowlisting (`watchflix.tech`, `anisub.tv`, etc.) and private-address/timeout guards intact when editing subtitle downloads (`subtitleDownload.ts`) or media proxy (`audioAnalysis.ts`).
- Bound in-memory caches (`shared.ts`) so long-running server processes do not leak memory.

## Work Guidance
- Use explicit `.ts` import extensions in Node ESM server modules (`tsx server.ts`).
- Prefer graceful fallbacks (returning empty arrays or `null`) on upstream catalog/mirror failures rather than throwing unhandled rejections.

## Verification
- `npm run lint` (`tsc --noEmit`) validates server TypeScript types alongside client code.

## Child DOX Index
- None (all `server/catalog/` modules are governed directly by this doc).
