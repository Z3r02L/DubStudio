/**
 * IndexedDB storage for microphone takes & Discord multi-track WAV stems,
 * plus Web Audio waveform extraction and offline multi-track WAV mixing.
 */

import { SessionAudioTrack } from '../types/studio';

const DB_NAME = 'dubdesk_audio_store_v1';
const STORE_NAME = 'blobs';

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAudioBlob(id: string, blob: Blob): Promise<void> {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadAudioBlob(id: string): Promise<Blob | null> {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as Blob) || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteAudioBlob(id: string): Promise<void> {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function decodeAudioBlobMeta(
  blob: Blob,
  peakBuckets = 90
): Promise<{ durationSec: number; peaks: number[] }> {
  const arrayBuf = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / peakBuckets));
    const peaks: number[] = [];
    for (let i = 0; i < peakBuckets; i++) {
      let maxAmp = 0;
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      for (let j = start; j < end; j += Math.max(1, Math.floor(blockSize / 64))) {
        const amp = Math.abs(channelData[j]);
        if (amp > maxAmp) maxAmp = amp;
      }
      peaks.push(Number(Math.min(1, maxAmp).toFixed(3)));
    }
    return {
      durationSec: Number(audioBuffer.duration.toFixed(2)),
      peaks,
    };
  } finally {
    await ctx.close();
  }
}

export function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;

  const wav = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wav);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wav], { type: 'audio/wav' });
}

export interface MixableAudioItem {
  blobId: string;
  startSec: number;
  volume: number;
}

export async function renderMixedWav(
  items: MixableAudioItem[],
  totalDurationSec: number
): Promise<Blob> {
  const sampleRate = 48000;
  const safeDuration = Math.max(1, Math.min(totalDurationSec, 30 * 60));
  const offlineCtx = new OfflineAudioContext(2, Math.ceil(safeDuration * sampleRate), sampleRate);

  for (const item of items) {
    const blob = await loadAudioBlob(item.blobId);
    if (!blob) continue;
    try {
      const arrayBuf = await blob.arrayBuffer();
      const decoded = await offlineCtx.decodeAudioData(arrayBuf.slice(0));
      const src = offlineCtx.createBufferSource();
      src.buffer = decoded;
      const gain = offlineCtx.createGain();
      gain.gain.value = Math.max(0, Math.min(2, item.volume));
      src.connect(gain);
      gain.connect(offlineCtx.destination);

      if (item.startSec >= 0) {
        src.start(item.startSec);
      } else {
        src.start(0, Math.abs(item.startSec));
      }
    } catch {
      // skip undecodable blob
    }
  }

  const rendered = await offlineCtx.startRendering();
  return encodeAudioBufferToWav(rendered);
}

export function getAudibleTracks(tracks: SessionAudioTrack[]): SessionAudioTrack[] {
  const hasSolo = tracks.some((t) => t.solo);
  return tracks.filter((t) => (hasSolo ? t.solo : !t.muted));
}
