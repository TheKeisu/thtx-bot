import type { AuctionLot, CatalogItem } from '../types';

const RARITY_COLORS: Record<string, string> = {
  DEFAULT: '#9E9E9E',
  RANK_DEFAULT: '#9E9E9E',
  RANK_NEWBIE: '#4CAF50',
  RANK_STALKER: '#2196F3',
  RANK_VETERAN: '#9C27B0',
  RANK_MASTER: '#F44336',
  RANK_LEGEND: '#FFB300',
};

export function rarityColor(color: string | undefined): string {
  return color ? RARITY_COLORS[color.toUpperCase()] ?? '#9E9E9E' : '#9E9E9E';
}

export function searchItems(items: CatalogItem[], query: string, limit = 8): CatalogItem[] {
  const needle = query.trim().toLocaleLowerCase('ru-RU');
  if (!needle) return [];
  return items
    .filter((item) => item.id.toLocaleLowerCase().includes(needle)
      || item.name.toLocaleLowerCase('ru-RU').includes(needle)
      || item.nameEn.toLocaleLowerCase('en-US').includes(needle))
    .sort((a, b) => {
      const aExact = a.id.toLocaleLowerCase() === needle ? 0 : 1;
      const bExact = b.id.toLocaleLowerCase() === needle ? 0 : 1;
      return aExact - bExact || a.name.localeCompare(b.name, 'ru-RU');
    })
    .slice(0, limit);
}

const ENHANCEMENT_KEY = /enhance|upgrade|refin|boost|ptn|potential|potenc|точк|заточ|улучш/i;

function parseEnhancement(value: unknown): number | null {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\+?\d{1,2}$/.test(value.trim())
      ? Number(value.trim().replace(/^\+/, ''))
      : Number.NaN;
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 15 ? parsed : null;
}

function findEnhancement(value: unknown, depth = 0, insideEnhancementField = false): number | null {
  if (depth > 5 || value === null || typeof value !== 'object') return null;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const isEnhancementField = insideEnhancementField
      || (ENHANCEMENT_KEY.test(key) && !/attempt|compens/i.test(key));
    if (isEnhancementField) {
      const parsed = parseEnhancement(child);
      if (parsed !== null) return parsed;
    }
    if (child !== null && typeof child === 'object') {
      const nested = findEnhancement(child, depth + 1, isEnhancementField);
      if (nested !== null) return nested;
    }
  }
  return null;
}

export function lotEnhancement(lot: AuctionLot): number | null {
  return findEnhancement(lot.additional);
}

export function matchesEnhancement(lot: AuctionLot, filter: 'all' | number): boolean {
  if (filter === 'all') return true;
  const value = lotEnhancement(lot);
  return value === filter;
}
