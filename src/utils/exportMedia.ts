import JSZip from 'jszip';
import { DubProject, FALLBACK_STORYBOARD_FRAMES } from '../types/studio';
import { triggerFileDownload } from './subtitles';
import {
  getAudibleTracks,
  loadAudioBlob,
  MixableAudioItem,
  renderMixedWav,
} from './audioDb';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function buildProjectSlug(project: DubProject): string {
  return (project.meta.titleEn || project.meta.titleRu || 'dubdesk')
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '_')
    .slice(0, 40);
}

export function collectMixableAudioItems(
  project: DubProject,
  dubVolume: number
): MixableAudioItem[] {
  const items: MixableAudioItem[] = [];
  const audibleSessionTracks = getAudibleTracks(project.audioTracks);
  for (const tr of audibleSessionTracks) {
    items.push({
      blobId: tr.id,
      startSec: tr.startTime + tr.offsetMs / 1000,
      volume: tr.volume * dubVolume,
    });
  }
  const hasSoloChar = project.characters.some((c) => c.solo);
  const charMap = new Map(project.characters.map((c) => [c.id, c]));
  for (const cue of project.cues) {
    if (!cue.activeTakeId) continue;
    const ch = charMap.get(cue.characterId);
    if (ch && (hasSoloChar ? !ch.solo : ch.muted)) continue;
    items.push({
      blobId: cue.activeTakeId,
      startSec: cue.startTime,
      volume: dubVolume,
    });
  }
  return items;
}

export async function exportStemsZipArchive(project: DubProject, safeSlug: string): Promise<number> {
  const zip = new JSZip();
  let count = 0;

  for (const tr of project.audioTracks) {
    const blob = await loadAudioBlob(tr.id);
    if (!blob) continue;
    const ext = blob.type.includes('wav') ? 'wav' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    const cleanName = tr.speakerName.replace(/[^a-z0-9а-яё _-]+/gi, '_');
    zip.file(`discord_tracks/${cleanName}_offset_${tr.offsetMs}ms.${ext}`, blob);
    count++;
  }

  const charMap = new Map(project.characters.map((c) => [c.id, c]));
  for (let i = 0; i < project.cues.length; i++) {
    const cue = project.cues[i];
    if (!cue.activeTakeId) continue;
    const blob = await loadAudioBlob(cue.activeTakeId);
    if (!blob) continue;
    const chName = (charMap.get(cue.characterId)?.name || 'character').replace(
      /[^a-z0-9а-яё _-]+/gi,
      '_'
    );
    zip.file(`cue_takes/${String(i + 1).padStart(3, '0')}_${chName}.webm`, blob);
    count++;
  }

  if (count === 0) return 0;

  zip.file(
    'stems_manifest.json',
    JSON.stringify(
      {
        episode: project.meta,
        tracks: project.audioTracks.map((t) => ({
          speakerName: t.speakerName,
          startTimeSec: t.startTime,
          offsetMs: t.offsetMs,
          volume: t.volume,
          durationSec: t.durationSec,
        })),
      },
      null,
      2
    )
  );

  const content = await zip.generateAsync({ type: 'blob' });
  triggerFileDownload(content, `${safeSlug}_stems.zip`, 'application/zip');
  return count;
}

export async function exportMixedWavFile(
  project: DubProject,
  dubVolume: number,
  safeSlug: string
): Promise<boolean> {
  const items = collectMixableAudioItems(project, dubVolume);
  if (items.length === 0) return false;
  const wavBlob = await renderMixedWav(items, project.durationSec);
  triggerFileDownload(wavBlob, `${safeSlug}_dub_mix.wav`, 'audio/wav');
  return true;
}

export async function exportDubbedVideoWebmFile(params: {
  project: DubProject;
  videoEl: HTMLVideoElement | null;
  originalVolume: number;
  dubVolume: number;
  safeSlug: string;
  onProgress: (percent: number) => void;
}): Promise<void> {
  const { project, videoEl, originalVolume, dubVolume, safeSlug, onProgress } = params;
  const renderLen = Math.min(project.durationSec, 90);
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const loadedFrames: HTMLImageElement[] = [];
  if (!project.videoUrl) {
    for (const src of FALLBACK_STORYBOARD_FRAMES) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = src;
      await new Promise<void>((res) => {
        img.onload = () => res();
        img.onerror = () => res();
      });
      loadedFrames.push(img);
    }
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  const dest = audioCtx.createMediaStreamDestination();

  try {
    const items = collectMixableAudioItems(project, dubVolume);
    const mixStartCtxTime = audioCtx.currentTime + 0.1;

    for (const item of items) {
      const blob = await loadAudioBlob(item.blobId);
      if (!blob) continue;
      try {
        const decoded = await audioCtx.decodeAudioData((await blob.arrayBuffer()).slice(0));
        const src = audioCtx.createBufferSource();
        src.buffer = decoded;
        const gain = audioCtx.createGain();
        gain.gain.value = item.volume;
        src.connect(gain);
        gain.connect(dest);
        if (item.startSec >= 0) {
          src.start(mixStartCtxTime + item.startSec);
        } else {
          src.start(mixStartCtxTime, Math.abs(item.startSec));
        }
      } catch {
        // ignore unplayable clip
      }
    }

    const canvasStream = canvas.captureStream(24);
    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';
    const recorder = new MediaRecorder(combinedStream, { mimeType });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    if (videoEl && project.videoUrl) {
      videoEl.currentTime = 0;
      videoEl.volume = originalVolume;
      try {
        await videoEl.play();
      } catch {
        // ignore autoplay restriction
      }
    }

    recorder.start(250);
    const startedAt = performance.now();
    const charMap = new Map(project.characters.map((c) => [c.id, c]));
    const actorMap = new Map(project.actors.map((a) => [a.id, a]));
    const style = project.subtitleStyle;

    await new Promise<void>((resolve) => {
      const drawFrame = () => {
        const elapsed = (performance.now() - startedAt) / 1000;
        onProgress(Math.min(100, Math.round((elapsed / renderLen) * 100)));

        ctx.fillStyle = '#07080B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        if (videoEl && project.videoUrl && videoEl.readyState >= 2) {
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        } else if (loadedFrames.length > 0) {
          const frame = loadedFrames[Math.floor(elapsed / 24) % loadedFrames.length];
          if (frame.complete && frame.naturalWidth > 0) {
            ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
          }
        }

        const grad = ctx.createLinearGradient(0, canvas.height * 0.65, 0, canvas.height);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.72)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, canvas.height * 0.65, canvas.width, canvas.height * 0.35);

        const activeCue = project.cues.find((c) => elapsed >= c.startTime && elapsed <= c.endTime);
        if (activeCue) {
          const ch = charMap.get(activeCue.characterId);
          const actor = ch?.actorId ? actorMap.get(ch.actorId) : undefined;
          const yBase = canvas.height * (1 - style.bottomOffset / 100);
          const fontPx = Math.round(style.fontSize * 1.15);
          ctx.font = `${style.fontWeight} ${fontPx}px ${style.fontFamily}`;
          ctx.textAlign = style.textAlign;
          const xAnchor =
            style.textAlign === 'left'
              ? 80
              : style.textAlign === 'right'
                ? canvas.width - 80
                : canvas.width / 2;

          const lines = activeCue.text.split('\n');
          const lineH = fontPx * style.lineHeight;
          const totalH = lines.length * lineH;

          if (style.bgMode !== 'none') {
            const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
            const boxW = maxW + style.bgPaddingX * 2;
            const boxH = totalH + style.bgPaddingY * 2;
            const boxX =
              style.textAlign === 'left'
                ? xAnchor - style.bgPaddingX
                : style.textAlign === 'right'
                  ? xAnchor - maxW - style.bgPaddingX
                  : xAnchor - boxW / 2;
            ctx.fillStyle = hexToRgba(style.bgColor, style.bgOpacity);
            ctx.beginPath();
            ctx.roundRect(boxX, yBase - totalH - style.bgPaddingY, boxW, boxH, style.bgRadius);
            ctx.fill();
          }

          if (style.showSpeakerName && ch) {
            ctx.font = `600 ${Math.round(fontPx * 0.55)}px ${style.fontFamily}`;
            ctx.fillStyle = style.speakerColorFromTrack ? actor?.color || ch.color : '#E6EAF2';
            ctx.fillText(ch.name, xAnchor, yBase - totalH - style.bgPaddingY - 8);
            ctx.font = `${style.fontWeight} ${fontPx}px ${style.fontFamily}`;
          }

          const cueTextColor =
            (style.textColorFromActor ?? true) && actor ? actor.color : style.textColor;
          const useActorShadow = (style.shadowColorFromActor ?? false) && Boolean(actor);
          const cueShadowColor = useActorShadow && actor ? actor.color : style.shadowColor;
          const cueShadowBlur = useActorShadow
            ? Math.max(style.shadowBlur, (style.outlineEnabled ? style.outlineWidth * 2 : 0) + 8)
            : style.shadowBlur;

          lines.forEach((line, idx) => {
            const ly = yBase - (lines.length - 1 - idx) * lineH;
            if (style.shadowEnabled) {
              ctx.shadowColor = hexToRgba(
                cueShadowColor,
                useActorShadow ? Math.max(0.75, style.shadowOpacity) : style.shadowOpacity
              );
              ctx.shadowBlur = cueShadowBlur;
              ctx.shadowOffsetX = style.shadowOffsetX;
              ctx.shadowOffsetY = style.shadowOffsetY;
            } else {
              ctx.shadowColor = 'transparent';
              ctx.shadowBlur = 0;
            }
            if (style.outlineEnabled && style.outlineWidth > 0) {
              ctx.strokeStyle = style.outlineColor;
              ctx.lineWidth = style.outlineWidth * 2;
              ctx.lineJoin = 'round';
              ctx.strokeText(line, xAnchor, ly);
            }
            ctx.fillStyle = cueTextColor;
            ctx.fillText(line, xAnchor, ly);
          });
          ctx.shadowColor = 'transparent';
        }

        if (elapsed >= renderLen) {
          recorder.stop();
          resolve();
          return;
        }
        requestAnimationFrame(drawFrame);
      };
      requestAnimationFrame(drawFrame);
    });

    if (videoEl && project.videoUrl) videoEl.pause();
    await new Promise<void>((res) => {
      recorder.onstop = () => res();
      if (recorder.state === 'inactive') res();
    });

    const webmBlob = new Blob(chunks, { type: 'video/webm' });
    triggerFileDownload(webmBlob, `${safeSlug}_dubbed_memory.webm`, 'video/webm');
  } finally {
    await audioCtx.close().catch(() => {});
  }
}
