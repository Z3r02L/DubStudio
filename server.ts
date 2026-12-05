import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  searchOnlineCatalog,
  getAnimeDetails,
  getAnilibriaDetails,
  getImdbDetails,
  searchOnlineSubtitles,
  downloadOnlineSubtitle,
  fetchBestOnlineSubtitles,
  searchOnlineVideos,
  searchOnlineAudioTracks,
  searchOnlineCharacters,
  resolveImdbIdByTitle,
  OnlineSubtitleTrack,
} from './server/onlineCatalog.ts';
import {
  proxyOnlineMediaStream,
  extractTimingsWithGemini,
} from './server/audioAnalysis.ts';
import { DiscordVoiceManager } from './server/discordVoice.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  app.use(express.json({ limit: '4mb' }));

  const clients = new Set<WebSocket>();
  const broadcast = (event: string, payload: unknown) => {
    const message = JSON.stringify({ event, payload });
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  };

  const discordManager = new DiscordVoiceManager(broadcast);
  void discordManager.init();

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ event: 'discord:status', payload: discordManager.getStatus() }));
    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  // --- Online Anime / Series / Movie Catalog Proxy Routes ---

  app.get('/api/catalog/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const rawType = typeof req.query.type === 'string' ? req.query.type : 'all';
      const category =
        rawType === 'anime' || rawType === 'series' || rawType === 'movie' ? rawType : 'all';
      const items = await searchOnlineCatalog(q, category);
      res.json({ items });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка поиска в онлайн-каталоге.' });
    }
  });

  app.get('/api/catalog/anime/:malId', async (req, res) => {
    const malId = Number(req.params.malId);
    if (!Number.isInteger(malId) || malId <= 0) {
      res.status(400).json({ error: 'Некорректный идентификатор аниме.' });
      return;
    }
    try {
      const details = await getAnimeDetails(malId);
      if (!details) {
        res.status(404).json({ error: 'Данные об аниме временно недоступны.' });
        return;
      }
      res.json(details);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка загрузки эпизодов и персонажей.' });
    }
  });

  app.get('/api/catalog/anilibria/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Некорректный идентификатор релиза AniLibria.' });
      return;
    }
    try {
      const details = await getAnilibriaDetails(id);
      if (!details) {
        res.status(404).json({ error: 'Релиз AniLibria не найден.' });
        return;
      }
      res.json(details);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка загрузки релиза AniLibria.' });
    }
  });

  app.get('/api/catalog/imdb/:imdbId', async (req, res) => {
    const imdbId = req.params.imdbId;
    if (!/^tt\d{5,12}$/.test(imdbId)) {
      res.status(400).json({ error: 'Некорректный IMDb ID.' });
      return;
    }
    const type = req.query.type === 'movie' ? 'movie' : 'series';
    try {
      const details = await getImdbDetails(imdbId, type);
      if (!details) {
        res.status(404).json({ error: 'Сериал или фильм не найден.' });
        return;
      }
      res.json(details);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка загрузки данных.' });
    }
  });

  app.get('/api/characters/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
      const rawMal = Number(req.query.malId);
      const rawAnidb = Number(req.query.anidbId);
      const malId = Number.isInteger(rawMal) && rawMal > 0 ? rawMal : undefined;
      const anidbId = Number.isInteger(rawAnidb) && rawAnidb > 0 ? rawAnidb : undefined;
      if (!q && !malId && !anidbId) {
        res.json({ characters: [], anidbSearchUrl: 'https://anidb.net/character' });
        return;
      }
      const data = await searchOnlineCharacters({ query: q, malId, anidbId });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Ошибка поиска персонажей в AniDB.',
      });
    }
  });

  app.get('/api/subtitles/search', async (req, res) => {
    try {
      let imdbId = typeof req.query.imdbId === 'string' ? req.query.imdbId.trim() : '';
      const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
      const titleRomaji = typeof req.query.titleRomaji === 'string' ? req.query.titleRomaji.trim() : undefined;
      const titleRu = typeof req.query.titleRu === 'string' ? req.query.titleRu.trim() : undefined;
      const titleJa = typeof req.query.titleJa === 'string' ? req.query.titleJa.trim() : undefined;
      const malId = req.query.malId ? Number(req.query.malId) || undefined : undefined;
      const season = Math.max(1, Number(req.query.season) || 1);
      const episode = Math.max(1, Number(req.query.episode) || 1);
      const type = req.query.type === 'movie' ? 'movie' : 'series';

      if (!imdbId && title) {
        imdbId = (await resolveImdbIdByTitle(title, type)) || '';
      }
      if (!imdbId && !title && !malId) {
        res.json({ imdbId: null, tracks: [] });
        return;
      }

      const tracks = await searchOnlineSubtitles({
        imdbId,
        malId,
        season,
        episode,
        type,
        title,
        titleRomaji,
        titleRu,
        titleJa,
      });
      res.json({ imdbId: imdbId || null, tracks });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка поиска субтитров.' });
    }
  });

  app.post('/api/subtitles/download', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    if (!url) {
      res.status(400).json({ error: 'Не указан URL субтитров.' });
      return;
    }
    try {
      const text = await downloadOnlineSubtitle(url);
      if (!text) {
        res.status(502).json({ error: 'В выбранной дорожке нет валидных субтитров — выберите соседнюю.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Недопустимый источник субтитров.' });
    }
  });

  app.post('/api/subtitles/fetch-best', async (req, res) => {
    const tracks = Array.isArray(req.body?.tracks) ? (req.body.tracks as OnlineSubtitleTrack[]) : [];
    if (tracks.length === 0) {
      res.status(400).json({ error: 'Список дорожек субтитров пуст.' });
      return;
    }
    try {
      const best = await fetchBestOnlineSubtitles(tracks);
      if (!best) {
        res.status(404).json({ error: 'Не удалось получить рабочие субтитры RU/EN ни с одного зеркала.' });
        return;
      }
      res.json(best);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка загрузки субтитров.' });
    }
  });

  app.get('/api/videos/search', async (req, res) => {
    try {
      const titleEn = typeof req.query.titleEn === 'string' ? req.query.titleEn : '';
      const titleRomaji = typeof req.query.titleRomaji === 'string' ? req.query.titleRomaji : undefined;
      const titleRu = typeof req.query.titleRu === 'string' ? req.query.titleRu : undefined;
      const titleJa = typeof req.query.titleJa === 'string' ? req.query.titleJa : undefined;
      const malId = req.query.malId ? Number(req.query.malId) || undefined : undefined;
      const anilibriaId = req.query.anilibriaId ? Number(req.query.anilibriaId) || undefined : undefined;
      const season = Math.max(1, Number(req.query.season) || 1);
      const episode = Math.max(1, Number(req.query.episode) || 1);
      const rawType = typeof req.query.type === 'string' ? req.query.type : '';
      const contentType =
        rawType === 'anime' || rawType === 'series' || rawType === 'movie' ? rawType : undefined;
      const videos = await searchOnlineVideos({
        titleEn,
        titleRomaji,
        titleRu,
        titleJa,
        malId,
        anilibriaId,
        season,
        episode,
        contentType,
      });
      res.json({ videos });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка поиска онлайн-видео.' });
    }
  });

  app.get('/api/audio/search', async (req, res) => {
    try {
      const titleEn = typeof req.query.titleEn === 'string' ? req.query.titleEn : '';
      const titleRomaji = typeof req.query.titleRomaji === 'string' ? req.query.titleRomaji : undefined;
      const titleRu = typeof req.query.titleRu === 'string' ? req.query.titleRu : undefined;
      const anilibriaId = req.query.anilibriaId ? Number(req.query.anilibriaId) || undefined : undefined;
      const season = Math.max(1, Number(req.query.season) || 1);
      const episode = Math.max(1, Number(req.query.episode) || 1);
      const tracks = await searchOnlineAudioTracks({
        titleEn,
        titleRomaji,
        titleRu,
        anilibriaId,
        season,
        episode,
      });
      res.json({ tracks });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Ошибка поиска онлайн-аудиодорожек.' });
    }
  });

  app.get('/api/media/proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Не указан URL онлайн-медиа.' });
      return;
    }
    const extractAudioOnly = req.query.mode === 'audio';
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    await proxyOnlineMediaStream(rawUrl, rangeHeader, res, extractAudioOnly);
  });

  app.post('/api/audio/extract-timings', express.json({ limit: '18mb' }), async (req, res) => {
    const base64Audio = typeof req.body?.base64Audio === 'string' ? req.body.base64Audio : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/wav';
    const offsetSec = Number.isFinite(Number(req.body?.offsetSec)) ? Math.max(0, Number(req.body.offsetSec)) : 0;
    const rawLang = req.body?.language;
    const language: 'auto' | 'ru' | 'en' = rawLang === 'ru' || rawLang === 'en' ? rawLang : 'auto';
    const characterNames = Array.isArray(req.body?.characterNames)
      ? req.body.characterNames.filter((x: unknown): x is string => typeof x === 'string').slice(0, 15)
      : [];

    if (!base64Audio || base64Audio.length < 100) {
      res.status(400).json({ error: 'Не переданы аудиоданные для извлечения таймингов.' });
      return;
    }

    try {
      const cues = await extractTimingsWithGemini({
        base64Audio,
        mimeType,
        offsetSec,
        language,
        characterNames,
      });
      res.json({ cues });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка распознавания таймингов речи.';
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 502;
      res.status(status).json({ error: msg });
    }
  });

  // --- Discord Voice Channel Multi-Track Recording Routes ---

  app.get('/api/discord/status', (_req, res) => {
    res.json({
      ...discordManager.getStatus(),
      appUrl: process.env.APP_URL || '',
    });
  });

  app.get('/api/discord/guilds', (_req, res) => {
    res.json({ guilds: discordManager.listGuilds() });
  });

  app.post('/api/discord/join', async (req, res) => {
    const guildId = typeof req.body?.guildId === 'string' ? req.body.guildId : '';
    const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId : '';
    if (!guildId || !channelId) {
      res.status(400).json({ error: 'Выберите сервер и голосовой канал Discord.' });
      return;
    }
    try {
      const status = await discordManager.joinChannel(guildId, channelId);
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Не удалось подключиться к каналу.' });
    }
  });

  app.post('/api/discord/leave', async (_req, res) => {
    const status = await discordManager.leaveChannel();
    res.json(status);
  });

  app.post('/api/discord/record/start', (req, res) => {
    const videoStartTime = Number(req.body?.videoStartTime) || 0;
    try {
      const status = discordManager.startRecording(videoStartTime);
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Не удалось начать запись.' });
    }
  });

  app.post('/api/discord/record/stop', async (_req, res) => {
    try {
      const session = await discordManager.stopRecording();
      res.json({ session, status: discordManager.getStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Ошибка финализации записи.' });
    }
  });

  app.get('/api/discord/sessions/:sessionId/tracks/:userId.wav', (req, res) => {
    const wav = discordManager.getTrackWav(req.params.sessionId, req.params.userId);
    if (!wav) {
      res.status(404).json({ error: 'Аудиодорожка не найдена или истекла.' });
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="discord-${req.params.userId}.wav"`
    );
    res.send(wav);
  });

  // --- Vite Dev Middleware / Static Production Assets ---

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DubDesk Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
