import React, { useMemo, useState } from 'react';
import { Globe, Plus, Search, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { Character, CueLine, VoiceActor, VoiceGender } from '../../types/studio';
import { formatShortDuration } from '../../utils/subtitles';
import { inferActorGender, inferCharacterGender } from '../../utils/workload';
import { AnidbCharacterSearchPanel } from './AnidbCharacterSearchPanel';

export const GENDER_CYCLE: VoiceGender[] = ['male', 'female', 'neutral'];

export function nextGender(current: VoiceGender): VoiceGender {
  return GENDER_CYCLE[(GENDER_CYCLE.indexOf(current) + 1) % GENDER_CYCLE.length];
}

export function genderMeta(g: VoiceGender) {
  if (g === 'male') {
    return {
      short: 'М',
      label: 'Мужской',
      cls: 'text-sky-400 border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20',
    };
  }
  if (g === 'female') {
    return {
      short: 'Ж',
      label: 'Женский',
      cls: 'text-pink-400 border-pink-500/40 bg-pink-500/10 hover:bg-pink-500/20',
    };
  }
  return {
    short: 'Уни',
    label: 'Любой / нейтральный',
    cls: 'text-[#9BA4B5] border-[#323948] bg-[#0D0F13] hover:text-[#E6EAF2]',
  };
}

interface RoleAssignmentListProps {
  compact: boolean;
  malId?: number;
  anidbId?: number;
  characters: Character[];
  actors: VoiceActor[];
  cues: CueLine[];
  unassignedCueCount: number;
  onAssignActor: (characterId: string, actorId: string | null) => void;
  onCycleCharacterColor: (characterId: string) => void;
  onUpdateCharacter: (characterId: string, patch: Partial<Pick<Character, 'gender'>>) => void;
  onAddCharacter: (
    name: string,
    note: string,
    gender?: VoiceGender,
    extra?: { role?: 'Main' | 'Supporting'; avatar?: string; aliases?: string[] }
  ) => void;
  onDeleteCharacter: (characterId: string) => void;
  onAutoBalanceCast: () => void;
  onAutoClassifyGenders?: () => void;
}

export const RoleAssignmentList: React.FC<RoleAssignmentListProps> = ({
  compact,
  malId,
  anidbId,
  characters,
  actors,
  cues,
  unassignedCueCount,
  onAssignActor,
  onCycleCharacterColor,
  onUpdateCharacter,
  onAddCharacter,
  onDeleteCharacter,
  onAutoBalanceCast,
  onAutoClassifyGenders,
}) => {
  const [newCharName, setNewCharName] = useState('');
  const [newCharNote, setNewCharNote] = useState('');
  const [newCharGender, setNewCharGender] = useState<VoiceGender | undefined>(undefined);
  const [showAddChar, setShowAddChar] = useState(false);
  const [showAnidbSearch, setShowAnidbSearch] = useState(false);
  const [groupByGender, setGroupByGender] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');

  const handleCreateChar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCharName.trim()) return;
    onAddCharacter(newCharName.trim(), newCharNote.trim(), newCharGender);
    setNewCharName('');
    setNewCharNote('');
    setNewCharGender(undefined);
    setShowAddChar(false);
  };

  const existingCharNames = useMemo(() => {
    const set = new Set<string>();
    for (const c of characters) {
      set.add(c.name.trim().toLowerCase());
      for (const a of c.aliases || []) set.add(a.trim().toLowerCase());
    }
    return set;
  }, [characters]);

  const charStatsMap = useMemo(() => {
    const map = new Map<string, { count: number; sec: number }>();
    for (const c of cues) {
      const prev = map.get(c.characterId);
      const dur = Math.max(0.1, c.endTime - c.startTime);
      if (prev) {
        prev.count += 1;
        prev.sec += dur;
      } else {
        map.set(c.characterId, { count: 1, sec: dur });
      }
    }
    return map;
  }, [cues]);

  // Precompute actor gender labels once instead of O(characters * actors) per render
  const actorOptions = useMemo(
    () =>
      actors.map((a) => {
        const ag = inferActorGender(a);
        const tag = ag === 'male' ? 'М' : ag === 'female' ? 'Ж' : 'Уни';
        return { id: a.id, label: `${a.name} (${tag})` };
      }),
    [actors]
  );

  // Precompute character genders once instead of re-running regex heuristics inside render loops
  const charGenderMap = useMemo(() => {
    const map = new Map<string, VoiceGender>();
    for (const ch of characters) {
      map.set(ch.id, inferCharacterGender(ch, cues));
    }
    return map;
  }, [characters, cues]);

  const filteredCharacters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return characters;
    return characters.filter((ch) => ch.name.toLowerCase().includes(q));
  }, [characters, searchQuery]);

  const characterGenderGroups = useMemo(() => {
    const groups: Record<VoiceGender, Character[]> = { male: [], female: [], neutral: [] };
    for (const ch of filteredCharacters) {
      const g = charGenderMap.get(ch.id) || 'neutral';
      groups[g].push(ch);
    }
    return groups;
  }, [filteredCharacters, charGenderMap]);

  const sections = groupByGender
    ? (
        [
          {
            key: 'male' as const,
            title: 'Мужские роли',
            accent: 'text-sky-400',
            items: characterGenderGroups.male,
          },
          {
            key: 'female' as const,
            title: 'Женские роли',
            accent: 'text-pink-400',
            items: characterGenderGroups.female,
          },
          {
            key: 'neutral' as const,
            title: 'Универсальные / не определены',
            accent: 'text-[#9BA4B5]',
            items: characterGenderGroups.neutral,
          },
        ] as const
      ).filter((s) => s.items.length > 0)
    : [{ key: 'all' as const, title: null, accent: '', items: filteredCharacters }];

  return (
    <div className={compact ? 'p-4 space-y-3' : 'lg:col-span-7 space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display font-semibold text-[#E6EAF2] text-sm">
            Распределение ролей
          </h3>
          <p className="text-[11px] text-[#6C7486] mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>Персонажей: {characters.length}</span>
            <span aria-hidden="true">·</span>
            <span className="text-sky-400 font-mono-tabular">
              М: {characterGenderGroups.male.length}
            </span>
            <span className="text-pink-400 font-mono-tabular">
              Ж: {characterGenderGroups.female.length}
            </span>
            {characterGenderGroups.neutral.length > 0 && (
              <span className="text-[#9BA4B5] font-mono-tabular">
                Уни: {characterGenderGroups.neutral.length}
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span>Без актёра: {unassignedCueCount}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setGroupByGender((v) => !v)}
            className={`px-2 py-1.5 border text-[11px] rounded transition-colors whitespace-nowrap ${
              groupByGender
                ? 'bg-[#252A35] border-sky-500/40 text-[#E6EAF2]'
                : 'bg-[#1B1F28] border-[#252A35] text-[#9BA4B5] hover:text-[#E6EAF2]'
            }`}
            title="Группировать персонажей на мужские и женские роли"
          >
            {groupByGender ? 'Группы М/Ж' : 'Списком'}
          </button>
          {onAutoClassifyGenders && (
            <button
              type="button"
              onClick={onAutoClassifyGenders}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1B1F28] border border-[#323948] hover:border-sky-400/70 text-sky-300 text-[11px] font-medium rounded transition-colors whitespace-nowrap"
              title="Автоматически определить мужские и женские роли по именам и репликам"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Авто М/Ж</span>
            </button>
          )}
          <button
            type="button"
            onClick={onAutoBalanceCast}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#1B1F28] border border-[#323948] hover:border-amber-500/70 text-amber-400 text-[11px] font-medium rounded transition-colors whitespace-nowrap"
            title="Умное авто-распределение ролей по мужским/женским голосам, конфликтам и нагрузке"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Авто-баланс</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !showAnidbSearch;
              setShowAnidbSearch(next);
              if (next) setShowAddChar(false);
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 border text-[11px] rounded transition-colors whitespace-nowrap ${
              showAnidbSearch
                ? 'bg-[#252A35] border-amber-500/60 text-amber-300'
                : 'bg-[#1B1F28] border-[#252A35] hover:border-amber-500/50 hover:text-[#E6EAF2] text-[#9BA4B5]'
            }`}
            title="Найти и добавить персонажей из AniDB"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>AniDB</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddChar((v) => !v);
              setShowAnidbSearch(false);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1B1F28] border border-[#252A35] hover:text-[#E6EAF2] text-[#9BA4B5] text-[11px] rounded transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Персонаж</span>
          </button>
        </div>
      </div>

      {characters.length > 6 && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#6C7486] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Быстрый фильтр персонажей..."
            className="w-full bg-[#0D0F13] border border-[#252A35] rounded pl-8 pr-7 py-1.5 text-xs text-[#E6EAF2] placeholder:text-[#6C7486] focus:outline-none focus:border-amber-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-[#6C7486] hover:text-[#E6EAF2]"
              aria-label="Сбросить фильтр персонажей"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {showAnidbSearch && (
        <AnidbCharacterSearchPanel
          malId={malId}
          anidbId={anidbId}
          existingCharNames={existingCharNames}
          onAddCharacter={onAddCharacter}
        />
      )}

      {showAddChar && (
        <form
          onSubmit={handleCreateChar}
          className="flex flex-wrap items-center gap-2 p-3 bg-[#0D0F13] border border-[#252A35] rounded"
        >
          <input
            type="text"
            value={newCharName}
            onChange={(e) => setNewCharName(e.target.value)}
            placeholder="Имя персонажа..."
            autoFocus
            className="flex-1 min-w-[130px] bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
          />
          <input
            type="text"
            value={newCharNote}
            onChange={(e) => setNewCharNote(e.target.value)}
            placeholder="Характер / тембр..."
            className="flex-1 min-w-[130px] bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
          />
          <div className="flex items-center rounded border border-[#323948] overflow-hidden text-[11px] shrink-0">
            {(
              [
                { id: undefined, label: 'Авто' },
                { id: 'male' as const, label: 'М' },
                { id: 'female' as const, label: 'Ж' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setNewCharGender(opt.id)}
                className={`px-2 py-1.5 transition-colors whitespace-nowrap ${
                  newCharGender === opt.id
                    ? 'bg-amber-500/20 text-amber-300 font-semibold'
                    : 'bg-[#14171D] text-[#9BA4B5] hover:text-[#E6EAF2]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="submit"
            className="px-3 py-1.5 bg-amber-500 text-[#0D0F13] font-semibold text-xs rounded hover:bg-amber-400"
          >
            Добавить
          </button>
        </form>
      )}

      <div className="border border-[#252A35] rounded overflow-hidden bg-[#14171D]">
        {sections.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#6C7486]">
            Персонажи по запросу не найдены.
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.key} className="divide-y divide-[#252A35]/70">
              {section.title && (
                <div className="px-3 py-1.5 bg-[#0D0F13] border-y first:border-t-0 border-[#252A35] flex items-center justify-between text-[11px]">
                  <span className={`font-semibold ${section.accent}`}>{section.title}</span>
                  <span className="font-mono-tabular text-[#6C7486]">{section.items.length}</span>
                </div>
              )}
              {section.items.map((char) => {
                const stats = charStatsMap.get(char.id) || { count: 0, sec: 0 };
                const resolvedGender = charGenderMap.get(char.id) || 'neutral';
                const gm = genderMeta(resolvedGender);
                return (
                  <div
                    key={char.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-2.5 hover:bg-[#1B1F28]/60 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onCycleCharacterColor(char.id)}
                        className="w-3.5 h-7 rounded-[2px] shrink-0 cursor-pointer hover:scale-105 transition-transform"
                        style={{ backgroundColor: char.color }}
                        title="Нажмите, чтобы сменить цвет дорожки"
                      />
                      {char.avatar && !compact && (
                        <img
                          src={char.avatar}
                          alt={char.name}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-7 h-7 rounded object-cover border border-[#252A35] shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#E6EAF2] truncate">
                          {char.name}
                        </div>
                        <div className="text-[11px] text-[#6C7486] flex items-center gap-1.5">
                          <span className="font-mono-tabular">{stats.count} репл.</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{formatShortDuration(stats.sec)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCharacter(char.id, { gender: nextGender(resolvedGender) })
                        }
                        className={`px-1.5 py-1 text-[10px] font-semibold rounded border transition-colors whitespace-nowrap ${gm.cls}`}
                        title={`Пол роли: ${gm.label}${char.gender ? '' : ' (определён автоматически)'}. Нажмите для смены`}
                      >
                        {gm.short}
                      </button>

                      <select
                        value={char.actorId || ''}
                        onChange={(e) => onAssignActor(char.id, e.target.value || null)}
                        className={`bg-[#0D0F13] border rounded px-2 py-1 text-xs focus:outline-none focus:border-amber-500 max-w-[140px] ${
                          char.actorId
                            ? 'border-[#323948] text-[#E6EAF2]'
                            : 'border-amber-500/40 text-amber-300'
                        }`}
                      >
                        <option value="">Не назначен</option>
                        {actorOptions.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label}
                          </option>
                        ))}
                      </select>

                      {characters.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteCharacter(char.id)}
                          className="p-1 text-[#6C7486] hover:text-red-400 transition-colors"
                          title="Удалить персонажа"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
