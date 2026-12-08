import type { PriceEntry } from '../types';
import { formatPrice, formatTimestamp } from '../lib/format';

interface PriceChartProps {
  entries: PriceEntry[];
}

export function PriceChart({ entries }: PriceChartProps) {
  const chronological = [...entries].sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
  if (chronological.length === 0) {
    return <div className="empty-chart">НЕТ ПРОДАЖ ЗА ВЫБРАННЫЙ ПЕРИОД</div>;
  }
  const width = 720;
  const height = 240;
  const paddingX = 10;
  const paddingY = 12;
  const values = chronological.map((entry) => Number(entry.price)).filter(Number.isFinite);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const spread = Math.max(1, maximum - minimum);
  const points = chronological.map((entry, index) => {
    const x = chronological.length === 1 ? width / 2 : paddingX + (index / (chronological.length - 1)) * (width - paddingX * 2);
    const value = Number(entry.price);
    const y = height - paddingY - ((value - minimum) / spread) * (height - paddingY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const first = chronological[0];
  const last = chronological[chronological.length - 1];

  return (
    <div className="chart-frame">
      <div className="chart-extremes"><span className="tabular">MAX {formatPrice(maximum)} ₽</span><span className="tabular">MIN {formatPrice(minimum)} ₽</span></div>
      <svg aria-label="График последних продаж" className="price-chart" preserveAspectRatio="none" role="img" viewBox={`0 0 ${width} ${height}`}>
        {[0, 1, 2, 3, 4].map((line) => <line key={line} x1="0" x2={width} y1={(height / 4) * line} y2={(height / 4) * line} className="chart-grid" />)}
        {[0, 1, 2, 3, 4, 5, 6].map((line) => <line key={`v${line}`} y1="0" y2={height} x1={(width / 6) * line} x2={(width / 6) * line} className="chart-grid chart-grid-vertical" />)}
        <polyline points={points} className="chart-line" />
      </svg>
      <div className="chart-axis"><span>{formatTimestamp(first?.time)}</span><span>{chronological.length} ЗАПИСЕЙ</span><span>{formatTimestamp(last?.time)}</span></div>
    </div>
  );
}
