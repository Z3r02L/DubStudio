import React, { useMemo, useRef, useState } from 'react';
import { Search, Plus, Upload, ArrowLeftRight } from 'lucide-react';
import { Character, CueLine, VoiceActor } from '../types/studio';
import { formatTimecode } from '../utils/subtitles';

interface CueScriptPanelProps {
  cues: CueLine[];
  characters: Character[];
  actors: VoiceActor[];
  selectedCueId: string | null;
  activeCueId: string | null;
  hasSecondaryLang: boolean;
  activeSubLang: 'ru' | 'en';
  onSelectCue: (cue: CueLine) => void;
  onAssignCueCharacter: (cueId: string, characterId: string) => void;
  onAddCue: () => void;
  onImportSubtitleFile: (file: File) => void;
  onSwapLanguages: () => void;
}

export const CueScriptPanel: React.FC<CueScriptPanelProps> = ({
  cues,
  characters,
  actors,
  selectedCueId,
  activeCueId,
  hasSecondaryLang,
  activeSubLang,
  onSelectCue,
  onAssignCueCharacter,
  onAddCue,
  onImportSubtitleFile,
  onSwapLanguages,
}) => {
  const [query, setQuery] = useState('');
  const [filterCharId, setFilterCharId] = useState<string>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const charMap = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
  const actorMap = useMemo(() => new Map(actors.map((a) => [a.id, a])), [actors]);

  const filteredCues = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cues.filter((cue) => {
      if (filterCharId === 'unassigned') {
        const ch = charMap.get(cue.characterId);
        if (ch?.actorId) return false;
      } else if (filterCharId !== 'all' && cue.characterId !== filterCharId) {
        return false;
      }
      if (!q) return true;
      const charName = charMap.get(cue.characterId)?.name.toLowerCase() || '';
      return (
        cue.text.toLowerCase().includes(q) ||
        (cue.secondaryText || '').toLowerCase().includes(q) ||
        charName.includes(q)
      );
    });
  }, [cues, query, filterCharId, charMap]);

  return (
    <div className="flex flex-col h-full bg-[#14171D] border-r border-[#252A35]">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[#252A35] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="font-display font-semibold text-[13px] text-[#E6EAF2]">Реплики</h2>
            <span className="font-mono-tabular text-[11px] text-[#6C7486]">
              {filteredCues.length}/{cues.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {hasSecondaryLang && (
              <button
                type="button"
                onClick={onSwapLanguages}
                className="flex items-center gap-1 px-2 py-1 text-[11px] text-amber-400 hover:bg-[#1B1F28] rounded transition-colors whitespace-nowrap"
                title="Переключить основной язык субтитров (RU / EN)"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span className="font-mono-tabular uppercase">{activeSubLang}</span>
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".srt,.vtt,.ass,.ssa"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportSubtitleFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-1.5 text-[#9BA4B5] hover:text-[#E6EAF2] hover:bg-[#1B1F28] rounded transition-colors"
              title="Импортировать локальные субтитры (SRT/ASS/VTT)"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onAddCue}
              className="p-1.5 text-[#9BA4B5] hover:text-amber-400 hover:bg-[#1B1F28] rounded transition-colors"
              title="Добавить реплику на текущем таймкоде"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Search & Character Filter */}
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#6C7486] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск текста или героя..."
              className="w-full bg-[#0D0F13] border border-[#252A35] rounded pl-7 pr-2 py-1 text-xs text-[#E6EAF2] placeholder:text-[#6C7486] focus:outline-none focus:border-amber-500"
            />
          </div>
          <select
            value={filterCharId}
            onChange={(e) => setFilterCharId(e.target.value)}
            className="max-w-[110px] bg-[#0D0F13] border border-[#252A35] rounded px-2 py-1 text-[11px] text-[#9BA4B5] focus:outline-none focus:border-amber-500"
            aria-label="Фильтр по персонажу"
          >
            <option value="all">Все роли</option>
            <option value="unassigned">Без актёра</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Dense Cue List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#252A35]/60">
        {filteredCues.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#6C7486] space-y-2">
            <p>Реплики по фильтру не найдены.</p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilterCharId('all');
              }}
              className="text-amber-400 hover:underline"
            >
              Сбросить фильтр
            </button>
          </div>
        ) : (
          filteredCues.map((cue) => {
            const char = charMap.get(cue.characterId);
            const actor = char?.actorId ? actorMap.get(char.actorId) : undefined;
            const isSelected = cue.id === selectedCueId;
            const isCurrent = cue.id === activeCueId;

            return (
              <div
                key={cue.id}
                onClick={() => onSelectCue(cue)}
                className={`px-3.5 py-2.5 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#1F2430]'
                    : isCurrent
                      ? 'bg-[#191D26]'
                      : 'hover:bg-[#181C24]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: char?.color || '#6C7486' }}
                    />
                    <select
                      value={cue.characterId}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => onAssignCueCharacter(cue.id, e.target.value)}
                      className="bg-transparent text-xs font-medium text-[#E6EAF2] focus:outline-none truncate max-w-[130px] cursor-pointer hover:text-amber-300"
                    >
                      {characters.map((c) => (
                        <option key={c.id} value={c.id} className="bg-[#14171D] text-[#E6EAF2]">
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <span className="font-mono-tabular text-[11px] text-[#6C7486] shrink-0">
                    {formatTimecode(cue.startTime)}
                  </span>
                </div>

                <p className="text-xs text-[#CBD5E1] leading-relaxed line-clamp-2">{cue.text}</p>

                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#6C7486]">
                  <span className="truncate">
                    {actor ? actor.name : 'Актёр не назначен'}
                  </span>
                  <span
                    className={
                      cue.status === 'approved'
                        ? 'text-emerald-400'
                        : cue.status === 'recorded' || cue.takes.length > 0
                          ? 'text-amber-400'
                          : 'text-[#6C7486]'
                    }
                  >
                    {cue.status === 'approved'
                      ? 'Утверждён'
                      : cue.takes.length > 0
                        ? `Дублей: ${cue.takes.length}`
                        : 'Ожидает'}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
