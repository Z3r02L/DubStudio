import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorLayoutPreset, PlayerOsdState } from '../components/VideoMonitor';
import { loadSavedEditorLayout, saveEditorLayout } from '../utils/projectStorage';

const LAYOUT_NAMES: Record<EditorLayoutPreset, string> = {
  watch: 'Просмотр',
  balanced: 'Баланс',
  montage: 'Монтаж',
};

export function useEditorControls(
  fullscreenContainerRef: React.RefObject<HTMLDivElement | null>,
  youtubeIframeRef: React.RefObject<HTMLIFrameElement | null>
) {
  const [editorLayout, setEditorLayout] = useState<EditorLayoutPreset>(loadSavedEditorLayout);
  const [originalVolume, setOriginalVolume] = useState<number>(0.65);
  const [dubVolume, setDubVolume] = useState<number>(1.0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [osdFeedback, setOsdFeedback] = useState<PlayerOsdState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const lastOriginalVolRef = useRef<number>(0.65);
  const lastDubVolRef = useRef<number>(1.0);
  const osdTimerRef = useRef<number | null>(null);
  const osdSeqRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const showOsd = useCallback((label: string, detail?: string) => {
    osdSeqRef.current += 1;
    setOsdFeedback({ id: osdSeqRef.current, label, detail });
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => setOsdFeedback(null), 1150);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleEditorLayoutChange = useCallback(
    (layout: EditorLayoutPreset, withOsd = false) => {
      setEditorLayout(layout);
      saveEditorLayout(layout);
      if (withOsd) {
        showOsd('Режим экрана', LAYOUT_NAMES[layout]);
      }
    },
    [showOsd]
  );

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const el = fullscreenContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  }, [fullscreenContainerRef]);

  const handleOriginalVolumeChange = useCallback((next: number) => {
    const clamped = Number(Math.max(0, Math.min(1, next)).toFixed(2));
    if (clamped > 0.01) lastOriginalVolRef.current = clamped;
    setOriginalVolume(clamped);
  }, []);

  const handleDubVolumeChange = useCallback((next: number) => {
    const clamped = Number(Math.max(0, Math.min(1.5, next)).toFixed(2));
    if (clamped > 0.01) lastDubVolRef.current = clamped;
    setDubVolume(clamped);
  }, []);

  const handleToggleOriginalMute = useCallback(() => {
    setOriginalVolume((prev) => {
      if (prev > 0.01) {
        lastOriginalVolRef.current = prev;
        showOsd('Оригинал', 'Без звука');
        return 0;
      }
      const restored = lastOriginalVolRef.current > 0.01 ? lastOriginalVolRef.current : 0.65;
      showOsd('Оригинал', `${Math.round(restored * 100)}%`);
      return restored;
    });
  }, [showOsd]);

  const handleToggleDubMute = useCallback(() => {
    setDubVolume((prev) => {
      if (prev > 0.01) {
        lastDubVolRef.current = prev;
        showOsd('Озвучка', 'Без звука');
        return 0;
      }
      const restored = lastDubVolRef.current > 0.01 ? lastDubVolRef.current : 1.0;
      showOsd('Озвучка', `${Math.round(restored * 100)}%`);
      return restored;
    });
  }, [showOsd]);

  const postYoutubeCmd = useCallback(
    (func: string, args: unknown[] = []) => {
      try {
        youtubeIframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func, args }),
          '*'
        );
      } catch {
        // ignore cross-origin postMessage errors
      }
    },
    [youtubeIframeRef]
  );

  return {
    editorLayout,
    originalVolume,
    dubVolume,
    isFullscreen,
    osdFeedback,
    toast,
    showOsd,
    notify,
    dismissToast,
    handleEditorLayoutChange,
    handleToggleFullscreen,
    handleOriginalVolumeChange,
    handleDubVolumeChange,
    handleToggleOriginalMute,
    handleToggleDubMute,
    postYoutubeCmd,
  };
}
