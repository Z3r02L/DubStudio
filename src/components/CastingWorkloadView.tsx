import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  AlertTriangle,
  Wand2,
  ArrowUpRight,
  UserPlus,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import {
  ActorConflict,
  ActorWorkload,
  Character,
  CueLine,
  STUDIO_TRACK_COLORS,
  VoiceActor,
  VoiceGender,
} from '../types/studio';
import { formatShortDuration, formatTimecode } from '../utils/subtitles';
import { inferActorGender, inferCharacterGender } from '../utils/workload';

interface CastingWorkloadViewProps {
  compact?: boolean;
  characters: Character[];
  actors: VoiceActor[];
  cues: CueLine[];
  workloads: ActorWorkload[];
  conflicts: ActorConflict[];
  unassignedCueCount: number;
  onAssignActor: (characterId: string, actorId: string | null) => void;
  onCycleCharacterColor: (characterId: string) => void;
  onUpdateCharacter: (
    characterId: string,
    patch: Partial<Pick<Character, 'gender'>>
  ) => void;
  onAddCharacter: (name: string, note: string, gender?: VoiceGender) => void;
  onDeleteCharacter: (characterId: string) => void;
  onAddActor: (name: string, voiceType: string, gender?: VoiceGender) => void;
  onUpdateActor: (
    actorId: string,
    patch: Partial<Pick<VoiceActor, 'name' | 'voiceType' | 'color' | 'gender'>>
  ) => void;
  onDeleteActor: (actorId: string) => void;
  onAutoBalanceCast: () => void;
  onJumpToTime: (timeSec: number) => void;
}

const GENDER_CYCLE: VoiceGender[] = ['male', 'female', 'neutral'];

function nextGender(current: VoiceGender): VoiceGender {
  return GENDER_CYCLE[(GENDER_CYCLE.indexOf(current) + 1) % GENDER_CYCLE.length];
}

function genderMeta(g: VoiceGender) {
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

export const CastingWorkloadView: React.FC<CastingWorkloadViewProps> = ({
  compact = false,
  characters,
  actors,
  cues,
  workloads,
  conflicts,
  unassignedCueCount,
  onAssignActor,
  onCycleCharacterColor,
  onUpdateCharacter,
  onAddCharacter,
  onDeleteCharacter,
  onAddActor,
  onUpdateActor,
  onDeleteActor,
  onAutoBalanceCast,
  onJumpToTime,
}) => {
  const [newCharName, setNewCharName] = useState('');
  const [newCharNote, setNewCharNote] = useState('');
  const [newCharGender, setNewCharGender] = useState<VoiceGender | undefined>(undefined);
  const [newActorName, setNewActorName] = useState('');
  const [newActorVoice, setNewActorVoice] = useState('');
  const [newActorGender, setNewActorGender] = useState<VoiceGender | undefined>(undefined);
  const [showAddChar, setShowAddChar] = useState(false);
  const [showAddActor, setShowAddActor] = useState(false);
  const [editingActorId, setEditingActorId] = useState<string | null>(null);
  const [editActorName, setEditActorName] = useState('');
  const [editActorVoice, setEditActorVoice] = useState('');
  const [editActorColor, setEditActorColor] = useState<string>(STUDIO_TRACK_COLORS[0]);
  const [editActorGender, setEditActorGender] = useState<VoiceGender>('neutral');

  const handleCreateChar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCharName.trim()) return;
    onAddCharacter(newCharName.trim(), newCharNote.trim(), newCharGender);
    setNewCharName('');
    setNewCharNote('');
    setNewCharGender(undefined);
    setShowAddChar(false);
  };

  const handleCreateActor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActorName.trim()) return;
    onAddActor(
      newActorName.trim(),
      newActorVoice.trim() || 'Универсальный тембр',
      newActorGender
    );
    setNewActorName('');
    setNewActorVoice('');
    setNewActorGender(undefined);
    setShowAddActor(false);
  };

  const startEditingActor = (actor: VoiceActor) => {
    setEditingActorId(actor.id);
    setEditActorName(actor.name);
    setEditActorVoice(actor.voiceType);
    setEditActorColor(actor.color || STUDIO_TRACK_COLORS[0]);
    setEditActorGender(inferActorGender(actor));
  };

  const handleSaveActorEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingActorId || !editActorName.trim()) return;
    onUpdateActor(editingActorId, {
      name: editActorName.trim(),
      voiceType: editActorVoice.trim() || 'Универсальный тембр',
      color: editActorColor,
      gender: editActorGender,
    });
    setEditingActorId(null);
  };

  const getCharStats = (charId: string) => {
    const list = cues.filter((c) => c.characterId === charId);
    const sec = list.reduce((sum, c) => sum + Math.max(0.1, c.endTime - c.startTime), 0);
    return { count: list.length, sec };
  };

  return (
    <div
      className={
        compact
          ? 'flex flex-col divide-y divide-[#252A35] text-xs'
          : 'grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 max-w-[1440px] mx-auto w-full'
      }
    >
      {/* Role Assignment Table */}
      <div className={compact ? 'p-4 space-y-3' : 'lg:col-span-7 space-y-4'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-semibold text-[#E6EAF2] text-sm">
              Распределение ролей
            </h3>
            <p className="text-[11px] text-[#6C7486] mt-0.5">
              Персонажей: {characters.length} · Без актёра реплик: {unassignedCueCount}
            </p>
          </div>

          <div className="flex items-center gap-2">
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
              onClick={() => setShowAddChar((v) => !v)}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1B1F28] border border-[#252A35] hover:text-[#E6EAF2] text-[#9BA4B5] text-[11px] rounded transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Персонаж</span>
            </button>
          </div>
        </div>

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

        {/* High-Density Casting Grid */}
        <div className="border border-[#252A35] rounded overflow-hidden bg-[#14171D]">
          <div className="divide-y divide-[#252A35]/70">
            {characters.map((char) => {
              const stats = getCharStats(char.id);
              const resolvedGender = inferCharacterGender(char, cues);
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
                        className="w-7 h-7 rounded object-cover border border-[#252A35] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#E6EAF2] truncate">{char.name}</div>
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
                      {actors.map((a) => {
                        const ag = inferActorGender(a);
                        const tag = ag === 'male' ? 'М' : ag === 'female' ? 'Ж' : 'Уни';
                        return (
                          <option key={a.id} value={a.id}>
                            {a.name} ({tag})
                          </option>
                        );
                      })}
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
        </div>
      </div>

      {/* Actor Workload & Timing Conflicts */}
      <div className={compact ? 'p-4 space-y-4' : 'lg:col-span-5 space-y-5'}>
        {/* Actor Load Balance */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-semibold text-[#E6EAF2] text-sm">
                Нагрузка актёров
              </h3>
              <p className="text-[11px] text-[#6C7486] mt-0.5">
                Доля экранного времени речи по составу
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddActor((v) => !v)}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1B1F28] border border-[#252A35] hover:text-[#E6EAF2] text-[#9BA4B5] text-[11px] rounded transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Актёр</span>
            </button>
          </div>

          {showAddActor && (
            <form
              onSubmit={handleCreateActor}
              className="flex flex-wrap items-center gap-2 p-3 bg-[#0D0F13] border border-[#252A35] rounded"
            >
              <input
                type="text"
                value={newActorName}
                onChange={(e) => setNewActorName(e.target.value)}
                placeholder="Имя актёра / друга..."
                className="flex-1 min-w-[120px] bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
              />
              <input
                type="text"
                value={newActorVoice}
                onChange={(e) => setNewActorVoice(e.target.value)}
                placeholder="Голос (баритон, сопрано)..."
                className="flex-1 min-w-[120px] bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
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
                    onClick={() => setNewActorGender(opt.id)}
                    className={`px-2 py-1.5 transition-colors whitespace-nowrap ${
                      newActorGender === opt.id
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

          <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#14171D]">
            {workloads.map((w) => {
              const statusText =
                w.conflicts.length > 0
                  ? `Конфликтов: ${w.conflicts.length}`
                  : w.loadStatus === 'heavy'
                    ? 'Высокая нагрузка'
                    : w.loadStatus === 'free'
                      ? 'Свободен'
                      : 'Сбалансировано';
              const statusColor =
                w.conflicts.length > 0
                  ? 'text-red-400'
                  : w.loadStatus === 'heavy'
                    ? 'text-amber-400'
                    : w.loadStatus === 'free'
                      ? 'text-[#6C7486]'
                      : 'text-emerald-400';

              const isEditing = editingActorId === w.actor.id;
              const actorGender = inferActorGender(w.actor);
              const agm = genderMeta(actorGender);

              return (
                <div key={w.actor.id} className="p-3 space-y-2">
                  {isEditing ? (
                    <form
                      onSubmit={handleSaveActorEdit}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingActorId(null);
                      }}
                      className="space-y-2.5 bg-[#0D0F13] border border-amber-500/40 rounded p-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editActorName}
                          onChange={(e) => setEditActorName(e.target.value)}
                          placeholder="Имя актёра / друга..."
                          autoFocus
                          className="bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
                        />
                        <input
                          type="text"
                          value={editActorVoice}
                          onChange={(e) => setEditActorVoice(e.target.value)}
                          placeholder="Голос / тембр..."
                          className="bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center rounded border border-[#323948] overflow-hidden text-[11px]">
                            {(
                              [
                                { id: 'male' as const, label: 'М' },
                                { id: 'female' as const, label: 'Ж' },
                                { id: 'neutral' as const, label: 'Уни' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setEditActorGender(opt.id)}
                                className={`px-2 py-1 transition-colors whitespace-nowrap ${
                                  editActorGender === opt.id
                                    ? 'bg-amber-500/20 text-amber-300 font-semibold'
                                    : 'bg-[#14171D] text-[#9BA4B5] hover:text-[#E6EAF2]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {STUDIO_TRACK_COLORS.map((color) => (
                              <button
                                key={color}
                                type="button"
                                onClick={() => setEditActorColor(color)}
                                className={`w-4 h-4 rounded-[2px] transition-transform ${
                                  editActorColor === color
                                    ? 'ring-2 ring-white scale-110'
                                    : 'opacity-70 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: color }}
                                title="Выбрать цвет актёра"
                              />
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingActorId(null)}
                            className="flex items-center gap-1 px-2 py-1 text-[11px] text-[#9BA4B5] hover:text-[#E6EAF2]"
                          >
                            <X className="w-3 h-3" />
                            <span>Отмена</span>
                          </button>
                          <button
                            type="submit"
                            className="flex items-center gap-1 px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] font-semibold text-[11px] rounded"
                          >
                            <Check className="w-3 h-3" />
                            <span>Сохранить</span>
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                            style={{ backgroundColor: w.actor.color || STUDIO_TRACK_COLORS[0] }}
                          />
                          <span className="text-xs font-semibold text-[#E6EAF2] truncate">
                            {w.actor.name}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateActor(w.actor.id, { gender: nextGender(actorGender) })
                            }
                            className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border transition-colors whitespace-nowrap ${agm.cls}`}
                            title={`Голос: ${agm.label}. Нажмите для переключения М / Ж / Уни`}
                          >
                            {agm.short}
                          </button>
                        </div>
                        <div className="text-[11px] text-[#6C7486] mt-0.5 truncate">
                          {w.actor.voiceType} · {statusText}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`font-mono-tabular text-xs font-semibold ${statusColor}`}>
                          {w.sharePercent}%
                        </span>
                        <button
                          type="button"
                          onClick={() => startEditingActor(w.actor)}
                          className="text-[#6C7486] hover:text-amber-400 transition-colors"
                          title="Редактировать актёра"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {actors.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteActor(w.actor.id)}
                            className="text-[#6C7486] hover:text-red-400 transition-colors"
                            title="Удалить актёра"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Proportional Workload Bar */}
                  <div className="h-2 bg-[#0D0F13] rounded overflow-hidden border border-[#252A35]">
                    <div
                      className="h-full transition-all duration-200"
                      style={{
                        width: `${Math.min(100, w.sharePercent)}%`,
                        backgroundColor:
                          w.conflicts.length > 0
                            ? '#DC2626'
                            : w.loadStatus === 'heavy'
                              ? '#F59E0B'
                              : w.actor.color,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#9BA4B5]">
                    <span className="truncate">
                      {w.characters.length > 0
                        ? w.characters.map((c) => c.name).join(', ')
                        : 'Нет назначенных ролей'}
                    </span>
                    <span className="font-mono-tabular text-[#6C7486] shrink-0 ml-2">
                      {w.cueCount} репл. · {formatShortDuration(w.totalDurationSec)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Conflict Detector Panel */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-[#E6EAF2] text-sm">
              Детектор конфликтов ({conflicts.length})
            </h3>
            <span className="text-[11px] text-[#6C7486]">Пауза &lt; 0.8 с</span>
          </div>

          {conflicts.length === 0 ? (
            <div className="p-3.5 bg-[#14171D] border border-[#252A35] rounded text-xs text-emerald-400">
              Пересечений ролей у актёров не обнаружено — распределение чистое.
            </div>
          ) : (
            <div className="border border-red-500/35 rounded divide-y divide-[#252A35] bg-[#14171D] max-h-[260px] overflow-y-auto">
              {conflicts.map((cf) => (
                <div key={cf.id} className="p-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-red-400 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{cf.actorName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToTime(cf.timeSec)}
                      className="flex items-center gap-1 font-mono-tabular text-[11px] text-amber-400 hover:text-amber-300"
                    >
                      <span>{formatTimecode(cf.timeSec)}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[11px] text-[#9BA4B5]">
                    Озвучивает <strong className="text-[#E6EAF2]">{cf.charAName}</strong> и{' '}
                    <strong className="text-[#E6EAF2]">{cf.charBName}</strong> —{' '}
                    {cf.gapSec < 0
                      ? `одновременная накладка ${Math.abs(cf.gapSec).toFixed(2)} с`
                      : `переход за ${cf.gapSec.toFixed(2)} с`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
