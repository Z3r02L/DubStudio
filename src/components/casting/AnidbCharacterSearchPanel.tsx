import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, Plus } from 'lucide-react';
import { CharacterSearchResult, VoiceGender } from '../../types/studio';
import { genderMeta } from './RoleAssignmentList';

interface AnidbCharacterSearchPanelProps {
  malId?: number;
  anidbId?: number;
  existingCharNames: Set<string>;
  onAddCharacter: (
    name: string,
    note: string,
    gender?: VoiceGender,
    extra?: { role?: 'Main' | 'Supporting'; avatar?: string; aliases?: string[] }
  ) => void;
}

export const AnidbCharacterSearchPanel: React.FC<AnidbCharacterSearchPanelProps> = ({
  malId,
  anidbId,
  existingCharNames,
  onAddCharacter,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CharacterSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchUrl, setSearchUrl] = useState('https://anidb.net/character');

  const runSearch = async (queryOverride?: string) => {
    const q = (queryOverride !== undefined ? queryOverride : query).trim();
    if (!q && !malId && !anidbId) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (malId) params.set('malId', String(malId));
      if (anidbId) params.set('anidbId', String(anidbId));
      const res = await fetch(`/api/characters/search?${params.toString()}`);
      if (!res.ok) {
        setError('Не удалось выполнить поиск персонажей. Попробуйте ещё раз.');
        return;
      }
      const data = (await res.json()) as {
        characters?: CharacterSearchResult[];
        anidbSearchUrl?: string;
      };
      setResults(data.characters || []);
      if (data.anidbSearchUrl && data.anidbSearchUrl.startsWith('https://anidb.net/')) {
        setSearchUrl(data.anidbSearchUrl);
      }
    } catch {
      setError('Ошибка соединения при поиске персонажей.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (malId || anidbId) {
      void runSearch('');
    }
    // Load current anime cast once on panel mount or title change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [malId, anidbId]);

  return (
    <div className="p-3 bg-[#0D0F13] border border-[#252A35] rounded space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-[#E6EAF2]">Поиск персонажей (AniDB)</span>
        <div className="flex items-center gap-2">
          {(malId || anidbId) && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setQuery('');
                void runSearch('');
              }}
              className="text-amber-400 hover:text-amber-300 disabled:opacity-50 whitespace-nowrap"
            >
              Каст этого аниме
            </button>
          )}
          <a
            href={searchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-[#9BA4B5] hover:text-[#E6EAF2] whitespace-nowrap"
          >
            <span>anidb.net</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Имя персонажа или ссылка anidb.net/anime/..."
          autoFocus
          className="flex-1 min-w-0 bg-[#14171D] border border-[#323948] rounded px-2.5 py-1.5 text-xs text-[#E6EAF2] placeholder:text-[#6C7486] focus:outline-none focus:border-amber-500"
        />
        <button
          type="submit"
          disabled={loading || (!query.trim() && !malId && !anidbId)}
          className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0D0F13] font-semibold text-xs rounded whitespace-nowrap"
        >
          Найти
        </button>
      </form>

      {error && <div className="text-[11px] text-red-400">{error}</div>}

      {loading ? (
        <div className="py-3 flex items-center justify-center gap-2 text-xs text-[#9BA4B5]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
          <span>Поиск персонажей...</span>
        </div>
      ) : results.length > 0 ? (
        <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#14171D] max-h-[220px] overflow-y-auto">
          {results.map((item) => {
            const alreadyAdded =
              existingCharNames.has(item.name.trim().toLowerCase()) ||
              (item.aliases || []).some((a) => existingCharNames.has(a.trim().toLowerCase()));
            const gm = genderMeta(item.gender || 'neutral');
            return (
              <div
                key={item.id}
                className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs hover:bg-[#1B1F28]/60"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {item.avatar && (
                    <img
                      src={item.avatar}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="w-7 h-7 rounded object-cover border border-[#252A35] shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-[#E6EAF2] truncate">{item.name}</span>
                      {item.gender && (
                        <span
                          className={`px-1 py-0.2 text-[10px] font-semibold rounded border shrink-0 ${gm.cls}`}
                        >
                          {gm.short}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[#6C7486] truncate">
                      {[item.animeTitle, item.source].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={alreadyAdded}
                  onClick={() =>
                    onAddCharacter(item.name, item.note || item.animeTitle || '', item.gender, {
                      role: item.role,
                      avatar: item.avatar,
                      aliases: item.aliases,
                    })
                  }
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded border whitespace-nowrap transition-colors ${
                    alreadyAdded
                      ? 'bg-[#0D0F13] border-[#252A35] text-emerald-400/80 cursor-default'
                      : 'bg-[#1B1F28] border-[#323948] hover:border-amber-500 text-[#E6EAF2]'
                  }`}
                >
                  {alreadyAdded ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>В списке</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3 h-3" />
                      <span>Добавить</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-[11px] text-[#6C7486]">
          Введите имя персонажа (например, «Фрирен» или «Spike») или вставьте ссылку на аниме с{' '}
          anidb.net.
        </div>
      )}
    </div>
  );
};
