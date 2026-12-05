# server

## Purpose
Backend services mounted by `/server.ts` for online catalog/subtitle/video/audio discovery, media proxying with Gemini speech timing analysis, and Discord voice channel multi-track recording.

## Ownership
- `onlineCatalog.ts`: Public barrel re-exporting catalog, character, subtitle, video, and audio discovery APIs consumed by `/server.ts`.
- `catalog/`: Domain modules backing `onlineCatalog.ts` (`types.ts`, `shared.ts` with bounded cache + `fetchJsonWithTimeout`/`fetchTextWithTimeout`, `catalogSearch.ts` for Shikimori/AniLibria/Jikan/Old YummyAnime/Cinemeta search & IMDb resolution, `catalogDetails.ts` for MAL/AniLibria/IMDb details + Shikimori/AniList/AniDB character enrichment, `anilistCharacters.ts` for shared AniList GraphQL character queries + Shikimori role mapping, `anidbCharacters.ts` for AniDB XML/URL character lookup & multi-source character search, `subtitles.ts` & `subtitleProviders.ts` for AniSub.tv/Anime365/OpenSubtitles/SubtitleCat search, `subtitleDownload.ts` for allowlisted download/decoding/quality scoring, `videoProviders.ts` barrel over `providers/mediaClassifier.ts`, `providers/rutube.ts`, `providers/kodikCore.ts`, `providers/yummyAnime.ts`, `providers/joySites.ts`, `providers/internetArchive.ts`, `providers/anisubTv.ts`, `mediaDiscovery.ts` for video discovery, `audioDiscovery.ts` for online audio discovery, and `sources.check.ts` self-check).
- `audioAnalysis.ts`: Streaming HTTP proxy (`/api/media/proxy`) and Gemini-based speech timing & speaker gender extraction (`extractTimingsWithGemini`).
- `discordVoice.ts`: `DiscordVoiceManager` managing guild discovery, voice channel join/leave, multi-user PCM/WAV capture, and WebSocket status broadcasts.

## Local Contracts
- `server.ts` imports all catalog/media/character functions exclusively from `./server/onlineCatalog.ts`; preserve exported function signatures and return shapes.
- Keep strict URL/host allowlisting (`watchflix.tech`, `anisub.tv`, `yummyanime.tv`, `old.yummyani.me`, `solodcdn.com`, `kodik-cdn.com`, etc.) and private-address/timeout guards intact when editing subtitle downloads (`subtitleDownload.ts`) or media proxy (`audioAnalysis.ts`).
- Never fetch arbitrary user-supplied URLs in `anidbCharacters.ts`; only parse numeric AniDB IDs and query allowlisted hosts (`api.anidb.net:9001`, `api.ani.zip`, `shikimori.io`, `graphql.anilist.co`).
- Bound in-memory caches (`shared.ts`) so long-running server processes do not leak memory.

## Work Guidance
- Use explicit `.ts` import extensions in Node ESM server modules (`tsx server.ts`).
- Prefer graceful fallbacks (returning empty arrays or `null`) on upstream catalog/mirror failures rather than throwing unhandled rejections.

## Verification
- `npx tsx server/catalog/sources.check.ts`
- `npm run lint` (`tsc --noEmit`) validates server TypeScript types alongside client code.

## Child DOX Index
- None (all `server/catalog/` modules are governed directly by this doc).
