import {
  Character,
  CueLine,
  DubProject,
  STUDIO_TRACK_COLORS,
  SessionAudioTrack,
} from '../types/studio';
import { autoClassifyCharactersGender, smartAutoBalanceCast } from './workload';
import {
  DetectedSpeechSegment,
  decodeMediaBlobToAudioBuffer,
  encodeMonoWavSlice,
  extractWaveformPeaksFromBuffer,
  fetchMediaBlobWithProgress,
} from './speechExtractor';
import type { ExtractedAudioPayload } from '../components/AudioTimingsModal';

/**
 * Pure state update builder merging extracted speech segments (and optional mounted audio track)
 * into a project without mutating prior characters.
 */
export function buildExtractedCuesProjectPatch(
  prev: DubProject,
  segments: DetectedSpeechSegment[],
  mode: 'replace' | 'append',
  mountedTrack: SessionAudioTrack | null,
  now: number
): DubProject {
  const updatedChars: Character[] = prev.characters.map((c) => ({ ...c }));

  const findOrCreateChar = (
    speakerName: string,
    gender?: 'male' | 'female' | 'neutral'
  ): string => {
    const clean = speakerName.trim() || 'Голос 1';
    const cleanLower = clean.toLowerCase();
    const existing = updatedChars.find(
      (c) =>
        c.name.toLowerCase() === cleanLower ||
        (c.aliases || []).some((a) => a.toLowerCase() === cleanLower)
    );
    if (existing) {
      if (!existing.gender && gender && gender !== 'neutral') {
        existing.gender = gender;
      }
      return existing.id;
    }

    const newId = `char-ext-${now}-${updatedChars.length}`;
    updatedChars.push({
      id: newId,
      name: clean,
      role: updatedChars.length < 3 ? 'Main' : 'Supporting',
      gender: gender && gender !== 'neutral' ? gender : undefined,
      color: STUDIO_TRACK_COLORS[updatedChars.length % STUDIO_TRACK_COLORS.length],
      actorId: null,
      muted: false,
      solo: false,
    });
    return newId;
  };

  const newCues: CueLine[] = segments.map((seg, idx) => ({
    id: `cue-ext-${now}-${idx}`,
    characterId: findOrCreateChar(seg.speaker, seg.gender),
    startTime: seg.startTime,
    endTime: seg.endTime,
    text: seg.text,
    status: 'pending',
    takes: [],
  }));

  const combinedCues =
    mode === 'replace'
      ? newCues
      : [...prev.cues, ...newCues].sort((a, b) => a.startTime - b.startTime);

  const classifiedChars = autoClassifyCharactersGender(updatedChars, combinedCues).characters;
  const balancedChars =
    prev.actors.length > 0
      ? smartAutoBalanceCast(combinedCues, classifiedChars, prev.actors).characters
      : classifiedChars;

  const maxEnd = Math.max(
    prev.durationSec,
    mountedTrack ? Math.ceil(mountedTrack.durationSec + 2) : 0,
    ...combinedCues.map((c) => Math.ceil(c.endTime + 3))
  );

  return {
    ...prev,
    characters: balancedChars,
    cues: combinedCues,
    audioTracks: mountedTrack ? [...prev.audioTracks, mountedTrack] : prev.audioTracks,
    durationSec: maxEnd,
  };
}

/**
 * Fetches an online audio/video URL, decodes it into Web Audio, extracts waveform peaks,
 * and down-encodes heavy blobs (>20MB or video containers) into compact mono WAV for IndexedDB storage.
 */
export async function fetchAndPrepareOnlineAudio(params: {
  url: string;
  label: string;
  kind: 'audio' | 'video-audio';
}): Promise<{ buffer: AudioBuffer; audioPayload: ExtractedAudioPayload }> {
  const blob = await fetchMediaBlobWithProgress(params.url);
  const buffer = await decodeMediaBlobToAudioBuffer(blob);
  const peaks = extractWaveformPeaksFromBuffer(buffer, 140);
  const storableBlob =
    params.kind === 'video-audio' || blob.size > 20 * 1024 * 1024
      ? await encodeMonoWavSlice(buffer, 0, Math.min(buffer.duration, 30 * 60), 22050)
      : blob;

  return {
    buffer,
    audioPayload: {
      audioBlob: storableBlob,
      audioLabel: params.label,
      audioSource: params.kind === 'video-audio' ? 'video-extract' : 'online',
      durationSec: Number(buffer.duration.toFixed(2)),
      waveformPeaks: peaks,
    },
  };
}
