export type Region = 'RU' | 'EU' | 'NA' | 'SEA';
export type AppTab = 'auction' | 'clans' | 'history' | 'profile';
export type EnhancementFilter = 'all' | 0 | 5 | 10 | 15;
export type LotSort = 'buyout' | 'bid' | 'time';

export interface TelegramIdentity {
  id: string;
  username: string | null;
  firstName: string;
  lastName: string | null;
  languageCode: string | null;
}

export interface CatalogItem {
  id: string;
  name: string;
  nameEn: string;
  color: string;
  category: string;
}

export interface ClanInfo {
  id: string;
  name: string;
  tag: string;
  level: number;
  levelPoints: number;
  registrationTime: string;
  alliance?: string;
  description: string;
  leader: string;
  memberCount: number;
}

export interface ClanListPage {
  totalClans: number;
  data: ClanInfo[];
}

export interface ClanMember {
  name: string;
  rank: string;
  joinTime: string;
}

export interface AuctionLot {
  itemId: string;
  amount: number;
  startPrice: number;
  currentPrice?: number;
  buyoutPrice: number;
  startTime: string;
  endTime: string;
  additional: Record<string, unknown>;
}

export interface LotListing {
  total: number;
  lots: AuctionLot[];
}

export interface PriceEntry {
  amount: number;
  price: number;
  time: string;
  additional: Record<string, unknown>;
}

export interface PricesListing {
  total: number;
  prices: PriceEntry[];
}

export interface EmissionResponse {
  currentStart?: string;
  previousStart?: string;
  previousEnd?: string;
}

export type AlertPriceField = 'buyout_price' | 'current_price';

export interface PriceAlert {
  id: string;
  tg_id: string;
  region: Region;
  item_id: string;
  item_name: string;
  target_price: number | string;
  price_field: AlertPriceField;
  is_active: boolean;
  triggered_at: string | null;
  notified_at: string | null;
  created_at: string;
}

export interface ExboAccount {
  id?: number;
  uuid?: string;
  login?: string;
  display_login?: string | null;
  distributor?: string;
  distributor_id?: string | null;
}

export interface CharacterRecord {
  name?: string;
  uuid?: string;
  [key: string]: unknown;
}

export interface ProfileData {
  account: ExboAccount;
  characters: CharacterRecord[];
}
