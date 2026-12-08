import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { AuctionLot, CatalogItem } from '../types';
import { formatDuration, formatPrice } from '../lib/format';
import { lotEnhancement, rarityColor } from '../lib/catalog';

interface LotCardProps {
  lot: AuctionLot;
  item: CatalogItem;
  onWatch: () => void;
}

export function LotCard({ lot, item, onWatch }: LotCardProps) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, Math.floor((new Date(lot.endTime).getTime() - Date.now()) / 1_000));
  const enhancement = lotEnhancement(lot);
  const expired = remaining <= 0;

  return (
    <article className={`lot-card ${expired ? 'lot-expired' : ''}`} style={{ '--rarity': rarityColor(item.color) } as CSSProperties}>
      <div className="lot-rarity-bar" aria-hidden="true" />
      <div className="lot-content">
        <div className="lot-heading">
          <div className="lot-title-wrap">
            <div className="lot-name">{item.name}</div>
            <div className="lot-meta"><span className="tabular">ID {item.id}</span><span>×{lot.amount}</span></div>
          </div>
          <span className={`enhancement-badge tabular ${enhancement === null ? 'enhancement-unknown' : ''}`}>
            {enhancement === null ? 'ЗАТОЧКА Н/Д' : `ЗАТОЧКА +${enhancement}`}
          </span>
        </div>
        <div className="lot-values">
          <div className="lot-value">
            <span className="micro-label">ТЕКУЩАЯ СТАВКА</span>
            <strong className="tabular">{formatPrice(lot.currentPrice ?? lot.startPrice)} ₽</strong>
          </div>
          <div className="lot-value lot-buyout">
            <span className="micro-label">ВЫКУП</span>
            <strong className="tabular">{formatPrice(lot.buyoutPrice)} ₽</strong>
          </div>
        </div>
        <div className="lot-footer">
          <span className={`lot-timer tabular ${remaining < 300 ? 'timer-danger' : ''}`}>
            {expired ? 'ИСТЁК' : `ОСТАЛОСЬ ${formatDuration(remaining)}`}
          </span>
          <button className="text-button" onClick={onWatch} type="button">+ ОТСЛЕЖИВАТЬ ЦЕНУ</button>
        </div>
      </div>
    </article>
  );
}
