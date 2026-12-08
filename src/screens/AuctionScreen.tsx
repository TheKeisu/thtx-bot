import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { AuctionLot, CatalogItem, EnhancementFilter, LotListing, LotSort } from '../types';
import { searchItems, matchesEnhancement, lotEnhancement } from '../lib/catalog';
import { LotCard } from '../components/LotCard';

interface AuctionScreenProps {
  catalog: CatalogItem[];
  catalogLoading: boolean;
  selectedItem: CatalogItem | null;
  onSelectItem: (item: CatalogItem) => void;
  listing: LotListing | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onWatch: () => void;
  enhancement: EnhancementFilter;
  setEnhancement: (value: EnhancementFilter) => void;
  sort: LotSort;
  setSort: (value: LotSort) => void;
}

const FILTERS: Array<{ label: string; value: EnhancementFilter }> = [
  { label: 'ВСЕ', value: 'all' },
  ...Array.from({ length: 15 }, (_, index) => {
    const level = index + 1;
    return { label: `+${level}`, value: level };
  }),
];

const SORTS: Array<{ label: string; value: LotSort }> = [
  { label: 'ВЫКУП ↑', value: 'buyout' },
  { label: 'СТАВКА ↑', value: 'bid' },
  { label: 'ВРЕМЯ ↓', value: 'time' },
];

export function AuctionScreen({
  catalog, catalogLoading, selectedItem, onSelectItem, listing, loading, error,
  onRefresh, onWatch, enhancement, setEnhancement, sort, setSort,
}: AuctionScreenProps) {
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const matches = useMemo(() => searchItems(catalog, query), [catalog, query]);
  const enhancementCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const lot of listing?.lots ?? []) {
      const level = lotEnhancement(lot);
      if (level !== null) counts.set(level, (counts.get(level) ?? 0) + 1);
    }
    return counts;
  }, [listing]);
  const visibleLots = useMemo(() => {
    const source = listing?.lots ?? [];
    const filtered = source.filter((lot) => matchesEnhancement(lot, enhancement === 'all' ? 'all' : enhancement));
    if (sort === 'time') return [...filtered].sort((a, b) => new Date(a.endTime).getTime() - new Date(b.endTime).getTime());
    if (sort === 'buyout') return [...filtered].sort((a, b) => a.buyoutPrice - b.buyoutPrice);
    return [...filtered].sort((a, b) => (a.currentPrice ?? a.startPrice) - (b.currentPrice ?? b.startPrice));
  }, [listing, enhancement, sort]);

  function choose(item: CatalogItem) {
    onSelectItem(item);
    setQuery('');
    setSearchFocused(false);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const exact = catalog.find((item) => item.id.toLocaleLowerCase() === query.trim().toLocaleLowerCase());
    if (exact) return choose(exact);
    const match = matches[0];
    if (match) return choose(match);
    const typedId = query.trim();
    if (/^[A-Za-z0-9_-]{3,32}$/.test(typedId)) {
      choose({ id: typedId, name: `ID ${typedId}`, nameEn: `ID ${typedId}`, color: 'DEFAULT', category: '' });
    }
  }

  const selectedDisplay = selectedItem?.name ?? 'ВЫБРАТЬ ПРЕДМЕТ';

  return (
    <section className="screen screen-auction">
      <div className="screen-heading">
        <div><p className="eyebrow">01 / РЫНОК</p><h1>ПОИСК И АУКЦИОН</h1></div>
        <button className="brutal-button button-quiet refresh-button" disabled={!selectedItem || loading} onClick={onRefresh} type="button">{loading ? 'ЗАГРУЗКА…' : 'ОБНОВИТЬ'}</button>
      </div>

      <form className="search-panel" onSubmit={submitSearch}>
        <label className="sr-only" htmlFor="item-search">Поиск предмета</label>
        <span className="search-prefix">&gt;_</span>
        <input
          autoComplete="off"
          id="item-search"
          onBlur={() => window.setTimeout(() => setSearchFocused(false), 120)}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setSearchFocused(true)}
          placeholder={catalogLoading ? 'ЗАГРУЗКА СПРАВОЧНИКА…' : 'ПОИСК ПО НАЗВАНИЮ ИЛИ ID'}
          value={query}
        />
        <button className="search-submit" type="submit">НАЙТИ</button>
        {searchFocused && query.trim() && (
          <div className="suggestion-list" role="listbox">
            {matches.length > 0 ? matches.map((item) => (
              <button className="suggestion-row" key={item.id} onMouseDown={() => choose(item)} role="option" type="button">
                <span className="suggestion-name">{item.name}</span>
                <span className="suggestion-meta tabular">{item.id} / {item.category}</span>
              </button>
            )) : <div className="suggestion-empty">НЕТ СОВПАДЕНИЙ — ENTER ДЛЯ ПОИСКА ПО ID</div>}
          </div>
        )}
      </form>

      <div className="selected-item-bar">
        <span className="micro-label">АКТИВНЫЙ ПРЕДМЕТ</span>
        <strong>{selectedDisplay}</strong>
        {selectedItem && <span className="selected-item-id tabular">{selectedItem.id}</span>}
      </div>

      <div className="filter-section">
        <div className="filter-heading"><span className="micro-label">ФИЛЬТР ПО ЗАТОЧКЕ</span><span className="micro-label">{listing ? `${visibleLots.length} В ВЫДАЧЕ` : '—'}</span></div>
        <div className="enhancement-filter-row">
          {FILTERS.map((filter) => (
            <button
              aria-label={filter.value === 'all' ? 'Показать все уровни заточки' : `Заточка плюс ${filter.value}: ${enhancementCounts.get(filter.value) ?? 0} лотов`}
              aria-pressed={enhancement === filter.value}
              className={`enhancement-filter ${enhancement === filter.value ? 'is-active' : ''}`}
              key={filter.label}
              onClick={() => setEnhancement(filter.value)}
              title={filter.value === 'all' ? 'Все уровни' : `${enhancementCounts.get(filter.value) ?? 0} в загруженных лотах`}
              type="button"
            >
              <span>{filter.label}</span>
              {filter.value !== 'all' && <small>{enhancementCounts.get(filter.value) ?? 0}</small>}
            </button>
          ))}
        </div>
        <p className="enhancement-note">УРОВНИ +1—+15 · ЧИСЛО НА КНОПКЕ — СКОЛЬКО ЛОТОВ НАЙДЕНО В ТЕКУЩЕЙ ЗАГРУЗКЕ</p>
      </div>

      <div className="filter-section sort-section">
        <span className="micro-label">СОРТИРОВКА</span>
        <div className="chip-row">
          {SORTS.map((option) => (
            <button aria-pressed={sort === option.value} className={`filter-chip sort-chip ${sort === option.value ? 'is-active' : ''}`} key={option.value} onClick={() => setSort(option.value)} type="button">{option.label}</button>
          ))}
        </div>
      </div>

      {error && <div className="inline-error" role="alert"><span>{error}</span><button className="text-button" onClick={onRefresh} type="button">ПОВТОРИТЬ ЗАПРОС</button></div>}
      {loading && <div className="loading-line"><span className="status-dot" /> ЗАПРОС К АУКЦИОНУ…</div>}
      {!selectedItem && !loading && <div className="empty-state"><strong>НЕТ ВЫБРАННОГО ПРЕДМЕТА</strong><span>Введите название из справочника или точный ID предмета.</span></div>}
      {selectedItem && !loading && !error && visibleLots.length === 0 && (
        <div className="empty-state"><strong>АКТИВНЫХ ЛОТОВ НЕТ</strong><span>{listing?.total ? 'Смените фильтр заточки или сортировку.' : 'Для этого предмета API не вернул активные лоты.'}</span></div>
      )}
      <div className="lot-list">
        {visibleLots.map((lot: AuctionLot, index) => (
          <LotCard key={`${lot.itemId}-${lot.startTime}-${index}`} item={selectedItem!} lot={lot} onWatch={onWatch} />
        ))}
      </div>
      <p className="screen-footnote">ЦЕНЫ И ЛОТЫ ОБНОВЛЯЮТСЯ ЧЕРЕЗ SERVER-SIDE CACHE</p>
    </section>
  );
}
