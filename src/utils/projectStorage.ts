import { DubProject, createInitialFallbackProject } from '../types/studio';
import type { EditorLayoutPreset } from '../components/VideoMonitor';

export const STORAGE_KEY = 'dubdesk_studio_project_v1';
export const LAYOUT_STORAGE_KEY = 'dubdesk_editor_layout_v1';

export function loadSavedEditorLayout(): EditorLayoutPreset {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (raw === 'watch' || raw === 'balanced' || raw === 'montage') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'montage';
}

export function saveEditorLayout(preset: EditorLayoutPreset): void {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, preset);
  } catch {
    // ignore storage errors
  }
}

export function parseCustomVideoUrl(raw: string): {
  url: string;
  kind: 'hls' | 'mp4' | 'youtube';
  label: string;
} {
  const trimmed = raw.trim();
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
  );
  if (ytMatch) {
    return {
      url: `https://www.youtube.com/embed/${ytMatch[1]}?enablejsapi=1&rel=0&modestbranding=1&playsinline=1`,
      kind: 'youtube',
      label: 'YouTube URL',
    };
  }
  if (/\.m3u8(\?|$)/i.test(trimmed)) {
    return {
      url: trimmed,
      kind: 'hls',
      label: 'HLS поток (.m3u8)',
    };
  }
  return {
    url: trimmed,
    kind: 'mp4',
    label: 'Онлайн-поток URL',
  };
}

export function loadSavedProject(): { project: DubProject; wasSaved: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DubProject;
      if (parsed && Array.isArray(parsed.cues) && Array.isArray(parsed.characters)) {
        const isBlob = Boolean(parsed.videoUrl?.startsWith('blob:'));
        const inferredKind = parsed.videoUrl
          ? /\.m3u8(\?|$)/i.test(parsed.videoUrl)
            ? 'hls'
            : 'mp4'
          : null;
        return {
          project: {
            ...parsed,
            videoUrl: isBlob ? null : parsed.videoUrl,
            videoSourceKind: isBlob ? null : parsed.videoSourceKind ?? inferredKind,
          },
          wasSaved: true,
        };
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return { project: createInitialFallbackProject(), wasSaved: false };
}

export function saveProjectToStorage(project: DubProject): void {
  try {
    const toSave: DubProject = {
      ...project,
      videoUrl: project.videoUrl?.startsWith('blob:') ? null : project.videoUrl,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch {
    // storage quota full
  }
}
