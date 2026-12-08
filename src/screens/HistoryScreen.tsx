import { useMemo, useState } from 'react';
import type { CatalogItem, PriceEntry, PricesListing } from '../types';
import { formatPrice } from '../lib/format';
import { PriceChart } from '../components/PriceChart';

interface HistoryScreenProps {
  item: CatalogItem | null;
  listing: PricesListing | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function HistoryScreen({ item, listing, loading, error, onRefresh }: HistoryScreenProps) {
  const [range, setRange] = useState<24 | 168>(24);
  const entries = useMemo(() => {
    const cutoff = Date.now() - range * 60 * 60 * 1_000;
    return (listing?.prices ?? []).filter((entry: PriceEntry) => new Date(entry.time).getTime() >= cutoff);
  }, [listing, range]);
  const values = entries.map((entry) => Number(entry.price)).filter(Number.isFinite);
  const min = values.length ? Math.min(...values) : null;
  const max = values.length ? Math.max(...values) : null;
  const average = values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

  return (
    <section className="screen">
      <div className="screen-heading">
        <div><p className="eyebrow">03 / АНАЛИТИКА</p><h1>ИСТОРИЯ ЦЕН</h1></div>
        <button className="brutal-button button-quiet refresh-button" disabled={!item || loading} onClick={onRefresh} type="button">{loading ? 'ЗАГРУЗКА…' : 'ОБНОВИТЬ'}</button>
      </div>
      <div className="selected-item-bar">
        <span className="micro-label">ПРЕДМЕТ</span>
        <strong>{item?.name ?? 'ВЫБЕРИТЕ ПРЕДМЕТ В АУКЦИОНЕ'}</strong>
        {item && <span className="selected-item-id tabular">{item.id}</span>}
      </div>
      <div className="range-switch" role="group" aria-label="Период истории">
        <button aria-pressed={range === 24} className={range === 24 ? 'is-active' : ''} onClick={() => setRange(24)} type="button">24 ЧАСА</button>
        <button aria-pressed={range === 168} className={range === 168 ? 'is-active' : ''} onClick={() => setRange(168)} type="button">7 ДНЕЙ</button>
      </div>
      {error && <div className="inline-error" role="alert">{error}</div>}
      {loading && <div className="loading-line"><span className="status-dot" /> ЗАПРОС ИСТОРИИ…</div>}
      {!item && <div className="empty-state"><strong>НЕТ ПРЕДМЕТА</strong><span>Сначала выберите предмет на экране аукциона.</span></div>}
      {item && !loading && !error && (
        <>
          <PriceChart entries={entries} />
          <div className="stats-grid">
            <div className="stat-card"><span className="micro-label">МИН</span><strong className="tabular">{min === null ? '—' : `${formatPrice(min)} ₽`}</strong></div>
            <div className="stat-card"><span className="micro-label">СРЕДНЯЯ</span><strong className="tabular">{average === null ? '—' : `${formatPrice(average)} ₽`}</strong></div>
            <div className="stat-card"><span className="micro-label">МАКС</span><strong className="tabular">{max === null ? '—' : `${formatPrice(max)} ₽`}</strong></div>
          </div>
          <div className="history-meta">ВЫБОРКА: {entries.length} ИЗ ДОСТУПНЫХ {listing?.total ?? 0} ПРОДАЖ / МАКСИМУМ 200 ЗАПИСЕЙ ЗА ЗАПРОС</div>
          <div className="history-table">
            <div className="history-row history-head"><span>ВРЕМЯ</span><span>КОЛ-ВО</span><span>ЦЕНА</span></div>
            {entries.slice(0, 12).map((entry, index) => (
              <div className="history-row" key={`${entry.time}-${index}`}>
                <span className="tabular">{new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(entry.time))}</span>
                <span className="tabular">×{entry.amount}</span>
                <strong className="tabular">{formatPrice(entry.price)} ₽</strong>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="screen-footnote">ИСТОРИЯ СОРТИРУЕТСЯ API ПО ВРЕМЕНИ ПОКУПКИ; ПЕРИОД ФИЛЬТРУЕТСЯ ПО ВОЗВРАЩЁННЫМ 200 ЗАПИСЯМ</p>
    </section>
  );
}
