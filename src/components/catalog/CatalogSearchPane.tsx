import React from 'react';
import { Search, Film, X } from 'lucide-react';
import { CatalogItem } from '../../types/studio';

export const FEATURED_QUERIES = [
  { label: 'Ковбой Бибоп', malId: 1 },
  { label: 'Тетрадь смерти', malId: 1535 },
  { label: 'Фрирен', malId: 52991 },
  { label: 'Атака титанов', malId: 16498 },
  { label: 'Магическая битва', malId: 40748 },
  { label: 'Киберпанк: Бегущие по краю', malId: 42310 },
  { label: 'Врата Штейна', malId: 9253 },
  { label: 'Стальной алхимик', malId: 5114 },
];

export type CatalogCategory = 'all' | 'anime' | 'series' | 'movie';

interface CatalogSearchPaneProps {
  query: string;
  category: CatalogCategory;
  results: CatalogItem[];
  searching: boolean;
  selectedItemId?: string;
  onQueryChange: (q: string) => void;
  onSearchSubmit: () => void;
  onCategoryChange: (cat: CatalogCategory) => void;
  onSelectFeatured: (malId: number) => void;
  onSelectItem: (item: CatalogItem) => void;
}

export const CatalogSearchPane: React.FC<CatalogSearchPaneProps> = ({
  query,
  category,
  results,
  searching,
  selectedItemId,
  onQueryChange,
  onSearchSubmit,
  onCategoryChange,
  onSelectFeatured,
  onSelectItem,
}) => (
  <div className="lg:col-span-5 space-y-4">
    <div>
      <h2 className="font-display font-semibold text-base text-[#E6EAF2]">
        Онлайн-каталог аниме, сериалов и фильмов
      </h2>
      <p className="text-xs text-[#9BA4B5] mt-0.5">
        Приоритет видео (оригинал JP): 1) без субтитров → 2) RU субтитры → 3) EN субтитры. Внешние
        дорожки RU → EN.
      </p>
    </div>

    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSearchSubmit();
      }}
      className="flex gap-2"
    >
      <div className="relative flex-1">
        <Search className="w-4 h-4 text-[#6C7486] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Название на русском или английском..."
          className="w-full bg-[#14171D] border border-[#323948] rounded pl-9 pr-8 py-2 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#6C7486] hover:text-[#E6EAF2]"
            aria-label="Очистить поиск"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <button
        type="submit"
        disabled={searching}
        className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0D0F13] text-xs font-semibold rounded transition-colors whitespace-nowrap"
      >
        Найти
      </button>
    </form>

    <div className="flex items-center gap-1 p-0.5 bg-[#14171D] border border-[#252A35] rounded text-xs">
      {(
        [
          ['anime', 'Аниме'],
          ['series', 'Сериалы'],
          ['movie', 'Фильмы'],
          ['all', 'Все'],
        ] as const
      ).map(([cat, label]) => (
        <button
          key={cat}
          type="button"
          onClick={() => onCategoryChange(cat)}
          className={`flex-1 py-1.5 rounded font-medium transition-colors whitespace-nowrap ${
            category === cat
              ? 'bg-[#252A35] text-amber-400'
              : 'text-[#9BA4B5] hover:text-[#E6EAF2]'
          }`}
        >
          {label}
        </button>
      ))}
    </div>

    <div className="flex flex-wrap gap-1.5">
      {FEATURED_QUERIES.map((f) => (
        <button
          key={f.malId}
          type="button"
          onClick={() => onSelectFeatured(f.malId)}
          className="px-2.5 py-1 bg-[#14171D] border border-[#252A35] hover:border-amber-500/60 text-[11px] text-[#9BA4B5] hover:text-[#E6EAF2] rounded transition-colors whitespace-nowrap"
        >
          {f.label}
        </button>
      ))}
    </div>

    <div className="border border-[#252A35] rounded bg-[#14171D] divide-y divide-[#252A35]/70 max-h-[500px] overflow-y-auto">
      {searching ? (
        <div className="divide-y divide-[#252A35]/70">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="p-3 flex items-center gap-3 animate-pulse">
              <div className="w-10 h-14 rounded bg-[#1B1F28] shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3 bg-[#1B1F28] rounded w-3/4" />
                <div className="h-2.5 bg-[#1B1F28] rounded w-1/2" />
                <div className="h-2.5 bg-[#1B1F28] rounded w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="p-6 text-center text-xs text-[#6C7486]">
          Ничего не найдено. Введите название или выберите тайтл выше.
        </div>
      ) : (
        results.map((item) => {
          const isSelected = selectedItemId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectItem(item)}
              className={`w-full p-3 flex items-center gap-3 text-left transition-colors ${
                isSelected ? 'bg-[#1F2430]' : 'hover:bg-[#1B1F28]'
              }`}
            >
              {item.poster ? (
                <img
                  src={item.poster}
                  alt={item.titleRu || item.titleEn}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-10 h-14 object-cover rounded border border-[#252A35] shrink-0"
                />
              ) : (
                <div className="w-10 h-14 rounded bg-[#0D0F13] border border-[#252A35] flex items-center justify-center shrink-0">
                  <Film className="w-4 h-4 text-[#6C7486]" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#E6EAF2] truncate">
                  {item.titleRu || item.titleEn}
                </div>
                {item.titleRu && (
                  <div className="text-[11px] text-[#9BA4B5] truncate">{item.titleEn}</div>
                )}
                <div className="text-[11px] text-[#6C7486] mt-1 flex items-center gap-1.5 font-mono-tabular">
                  <span>{item.year || '—'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.episodesCount ? `${item.episodesCount} сер.` : item.type}</span>
                  {item.score && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-400">★ {item.score}</span>
                    </>
                  )}
                </div>
              </div>
            </button>
          );
        })
      )}
    </div>
  </div>
);
