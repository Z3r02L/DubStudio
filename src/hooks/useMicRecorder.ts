import { useCallback, useEffect, useRef, useState } from 'react';
import { CueLine, DubProject } from '../types/studio';
import { saveAudioBlob } from '../utils/audioDb';

interface UseMicRecorderParams {
  cues: CueLine[];
  selectedCue: CueLine | null;
  setSelectedCueId: React.Dispatch<React.SetStateAction<string | null>>;
  setProject: React.Dispatch<React.SetStateAction<DubProject>>;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  handleSeek: (timeSec: number) => void;
  notify: (message: string) => void;
}

export function useMicRecorder({
  cues,
  selectedCue,
  setSelectedCueId,
  setProject,
  setIsPlaying,
  handleSeek,
  notify,
}: UseMicRecorderParams) {
  const [isMicRecording, setIsMicRecording] = useState(false);
  const [preRollCount, setPreRollCount] = useState<number | null>(null);
  const [micLevel, setMicLevel] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRafRef = useRef<number | null>(null);
  const meterCtxRef = useRef<AudioContext | null>(null);
  const micRecordCueIdRef = useRef<string | null>(null);
  const micRecordStartMsRef = useRef<number>(0);
  const preRollTimerRef = useRef<number | null>(null);

  const closeMeterContext = useCallback(() => {
    if (micAnalyserRafRef.current) {
      cancelAnimationFrame(micAnalyserRafRef.current);
      micAnalyserRafRef.current = null;
    }
    if (meterCtxRef.current && meterCtxRef.current.state !== 'closed') {
      void meterCtxRef.current.close().catch(() => {});
    }
    meterCtxRef.current = null;
  }, []);

  const stopMicRecording = useCallback(() => {
    if (preRollTimerRef.current) {
      window.clearInterval(preRollTimerRef.current);
      preRollTimerRef.current = null;
      setPreRollCount(null);
    }
    closeMeterContext();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    setIsMicRecording(false);
    setMicLevel(0);
    setIsPlaying(false);
  }, [closeMeterContext, setIsPlaying]);

  useEffect(() => {
    return () => {
      if (preRollTimerRef.current) window.clearInterval(preRollTimerRef.current);
      closeMeterContext();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [closeMeterContext]);

  const startMicRecordingForCue = useCallback(
    async (cue: CueLine | null) => {
      const targetCue = cue || selectedCue || cues[0];
      if (!targetCue) {
        notify('Сначала выберите реплику для записи дубля.');
        return;
      }

      setSelectedCueId(targetCue.id);
      micRecordCueIdRef.current = targetCue.id;
      handleSeek(targetCue.startTime);

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        notify('Нет доступа к микрофону. Разрешите микрофон в настройках браузера.');
        return;
      }
      micStreamRef.current = stream;

      // 3-second studio pre-roll
      let count = 3;
      setPreRollCount(count);
      preRollTimerRef.current = window.setInterval(() => {
        count -= 1;
        if (count > 0) {
          setPreRollCount(count);
        } else {
          if (preRollTimerRef.current) window.clearInterval(preRollTimerRef.current);
          preRollTimerRef.current = null;
          setPreRollCount(null);

          const chunks: BlobPart[] = [];
          const recorder = new MediaRecorder(stream);
          mediaRecorderRef.current = recorder;
          micRecordStartMsRef.current = performance.now();

          recorder.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunks.push(ev.data);
          };

          recorder.onstop = async () => {
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const durationSec = Math.max(
              0.3,
              (performance.now() - micRecordStartMsRef.current) / 1000
            );
            const takeId = `take-${Date.now()}`;
            await saveAudioBlob(takeId, blob);

            const targetId = micRecordCueIdRef.current;
            if (targetId) {
              setProject((prev) => ({
                ...prev,
                cues: prev.cues.map((c) => {
                  if (c.id !== targetId) return c;
                  const nextTakes = [
                    ...c.takes,
                    {
                      id: takeId,
                      createdAt: Date.now(),
                      durationSec: Number(durationSec.toFixed(2)),
                      label: `Дубль #${c.takes.length + 1}`,
                    },
                  ];
                  return {
                    ...c,
                    takes: nextTakes,
                    activeTakeId: takeId,
                    status: 'recorded',
                  };
                }),
              }));
              notify('Дубль записан и привязан к реплике.');
            }
          };

          // Live VU meter via Web Audio AnalyserNode (properly closed on stop/unmount)
          try {
            closeMeterContext();
            const AudioCtx =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const meterCtx = new AudioCtx();
            meterCtxRef.current = meterCtx;
            const source = meterCtx.createMediaStreamSource(stream);
            const analyser = meterCtx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);

            const pollLevel = () => {
              analyser.getByteTimeDomainData(data);
              let maxDev = 0;
              for (let i = 0; i < data.length; i++) {
                const dev = Math.abs(data[i] - 128) / 128;
                if (dev > maxDev) maxDev = dev;
              }
              setMicLevel(Math.min(1, maxDev * 2.4));
              micAnalyserRafRef.current = requestAnimationFrame(pollLevel);
            };
            pollLevel();
          } catch {
            // ignore VU error
          }

          recorder.start();
          setIsMicRecording(true);
          setIsPlaying(true);
        }
      }, 800);
    },
    [cues, selectedCue, setSelectedCueId, setProject, setIsPlaying, handleSeek, notify, closeMeterContext]
  );

  const handleToggleMicRecord = useCallback(() => {
    if (isMicRecording || preRollCount !== null) {
      stopMicRecording();
    } else {
      void startMicRecordingForCue(selectedCue);
    }
  }, [isMicRecording, preRollCount, stopMicRecording, startMicRecordingForCue, selectedCue]);

  return {
    isMicRecording,
    preRollCount,
    micLevel,
    startMicRecordingForCue,
    stopMicRecording,
    handleToggleMicRecord,
  };
}
