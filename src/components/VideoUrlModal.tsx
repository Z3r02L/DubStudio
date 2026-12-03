import React, { useEffect, useState } from 'react';
import { parseCustomVideoUrl } from '../utils/projectStorage';

interface VideoUrlModalProps {
  initialUrl: string;
  onClose: () => void;
  onApply: (
    parsed: { url: string; kind: 'hls' | 'mp4' | 'youtube'; label: string } | null
  ) => void;
}

export const VideoUrlModal: React.FC<VideoUrlModalProps> = ({
  initialUrl,
  onClose,
  onApply,
}) => {
  const [draft, setDraft] = useState(initialUrl);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Подключить онлайн-видеопоток по URL"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          const clean = draft.trim();
          onApply(clean ? parseCustomVideoUrl(clean) : null);
        }}
        className="w-full max-w-[480px] bg-[#14171D] border border-[#323948] rounded p-5 space-y-4 text-xs shadow-2xl"
      >
        <div>
          <h3 className="font-display font-semibold text-sm text-[#E6EAF2]">
            Подключить онлайн-видеопоток по URL
          </h3>
          <p className="text-[#9BA4B5] mt-1">
            Укажите прямую ссылку на .m3u8 (HLS), .mp4/.webm или ссылку YouTube. Оставьте пустым, чтобы вернуться к раскадровке.
          </p>
        </div>
        <input
          type="url"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="https://.../playlist.m3u8, https://.../episode.mp4 или https://youtu.be/..."
          className="w-full bg-[#0D0F13] border border-[#323948] rounded px-3 py-2 text-[#E6EAF2] focus:outline-none focus:border-amber-500"
          autoFocus
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-[#9BA4B5] hover:text-[#E6EAF2]"
          >
            Отмена
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] font-semibold rounded"
          >
            Применить
          </button>
        </div>
      </form>
    </div>
  );
};
