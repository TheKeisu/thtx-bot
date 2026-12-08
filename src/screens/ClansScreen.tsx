import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, proxy } from '../lib/api';
import { formatPrice, formatTimestamp } from '../lib/format';
import { haptic } from '../lib/telegram';
import type { ClanInfo, ClanListPage, ClanMember, Region } from '../types';

interface ClansScreenProps {
  initData: string;
  enabled: boolean;
  region: Region;
  connected: boolean;
  connectLoading: boolean;
  profileLoading: boolean;
  connectError: string | null;
  onConnect: () => void;
}

const PAGE_SIZE = 50;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RANK_NAMES: Record<string, string> = {
  RECRUIT: 'РЕКРУТ', COMMONER: 'РЯДОВОЙ', SOLDIER: 'СОЛДАТ', SERGEANT: 'СЕРЖАНТ',
  OFFICER: 'ОФИЦЕР', COLONEL: 'ПОЛКОВНИК', LEADER: 'ЛИДЕР',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function explainError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Не удалось выполнить запрос.';
}

function normalizeMembers(value: unknown): ClanMember[] {
  const root = isRecord(value) && 'members' in value ? value.members : value;
  const entries: Array<[string, unknown]> = Array.isArray(root)
    ? root.map((row, index) => [String(index), row])
    : isRecord(root) ? Object.entries(root) : [];
  return entries.flatMap(([key, raw]) => {
    if (!isRecord(raw)) return [];
    const name = [raw.name, raw.username, raw.login].find((item): item is string => typeof item === 'string' && item.length > 0) ?? key;
    const rank = typeof raw.rank === 'string' ? raw.rank : typeof raw.role === 'string' ? raw.role : 'UNKNOWN';
    const joinTime = typeof raw.joinTime === 'string' ? raw.joinTime : typeof raw.join_time === 'string' ? raw.join_time : '';
    return [{ name, rank, joinTime }];
  });
}

function formatDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date);
}

export function ClansScreen({ initData, enabled, region, connected, connectLoading, profileLoading, connectError, onConnect }: ClansScreenProps) {
  const [clans, setClans] = useState<ClanInfo[]>([]);
  const [totalClans, setTotalClans] = useState<number | null>(null);
  const [nextOffset, setNextOffset] = useState(0);
  const [filter, setFilter] = useState('');
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedClan, setSelectedClan] = useState<ClanInfo | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [members, setMembers] = useState<ClanMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersFetched, setMembersFetched] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);

  const fetchPage = useCallback(async (offset: number, append: boolean) => {
    if (!enabled || !initData) return;
    setListLoading(true);
    setListError(null);
    try {
      const page = await proxy<ClanListPage>(initData, 'clans', { region, offset, limit: PAGE_SIZE });
      const rows = Array.isArray(page.data) ? page.data : [];
      setClans((current) => {
        const merged = new Map<string, ClanInfo>((append ? current : []).map((clan): [string, ClanInfo] => [clan.id, clan]));
        for (const clan of rows) merged.set(clan.id, clan);
        return [...merged.values()];
      });
      setTotalClans(Number.isFinite(Number(page.totalClans)) ? Number(page.totalClans) : null);
      setNextOffset(offset + rows.length);
    } catch (error) {
      setListError(explainError(error));
    } finally {
      setListLoading(false);
    }
  }, [enabled, initData, region]);

  useEffect(() => {
    setClans([]);
    setTotalClans(null);
    setNextOffset(0);
    setFilter('');
    setSelectedId(null);
    setSelectedClan(null);
    setMembers([]);
    setMembersFetched(false);
    setMembersError(null);
    if (enabled) void fetchPage(0, false);
  }, [enabled, fetchPage]);

  useEffect(() => {
    if (!selectedId || !enabled || !initData) return;
    let active = true;
    setDetailLoading(true);
    setDetailError(null);
    setSelectedClan(null);
    void proxy<ClanInfo>(initData, 'clan-info', { region, clanId: selectedId })
      .then((clan) => { if (active) setSelectedClan(clan); })
      .catch((error: unknown) => { if (active) setDetailError(explainError(error)); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedId, enabled, initData, region]);

  const filteredClans = useMemo(() => {
    const term = filter.trim().toLocaleLowerCase('ru-RU');
    if (!term) return clans;
    return clans.filter((clan) => [clan.name, clan.tag, clan.leader, clan.id].some((field) => String(field ?? '').toLocaleLowerCase('ru-RU').includes(term)));
  }, [clans, filter]);

  const canOpenById = UUID_PATTERN.test(filter.trim());
  const hasMore = totalClans !== null && nextOffset < totalClans;

  function chooseClan(id: string) {
    haptic();
    setSelectedId(id);
    setSelectedClan(null);
    setDetailError(null);
    setMembers([]);
    setMembersFetched(false);
    setMembersError(null);
  }

  async function loadMembers() {
    if (!enabled || !initData || !selectedId || !connected) return;
    setMembersLoading(true);
    setMembersError(null);
    setMembersFetched(false);
    try {
      const response = await proxy<unknown>(initData, 'clan-members', { region, clanId: selectedId });
      setMembers(normalizeMembers(response));
      setMembersFetched(true);
    } catch (error) {
      setMembersError(explainError(error));
    } finally {
      setMembersLoading(false);
    }
  }

  return (
    <section className="screen clan-screen">
      <div className="screen-heading">
        <div><p className="eyebrow">02 / КЛАНОВЫЙ СЛОЙ</p><h1>КЛАНЫ</h1></div>
        <span className="counter-box tabular">{totalClans === null ? `${region} / API` : `${formatPrice(totalClans)} КЛАНОВ`}</span>
      </div>

      <div className="clan-search-panel">
        <span className="search-prefix" aria-hidden="true">⌕</span>
        <input aria-label="Фильтр кланов" autoComplete="off" onChange={(event) => setFilter(event.target.value)} placeholder="НАЗВАНИЕ / ТЕГ / ЛИДЕР / UUID" type="search" value={filter} />
      </div>
      {canOpenById && <button className="brutal-button button-secondary clan-id-button" onClick={() => chooseClan(filter.trim())} type="button">ОТКРЫТЬ КЛАН ПО UUID</button>}

      <div className="clan-list-meta">
        <span>ЗАГРУЖЕНО <strong className="tabular">{clans.length}</strong>{totalClans !== null ? ` / ${formatPrice(totalClans)}` : ''}</span>
        <button className="text-button" disabled={!enabled || listLoading} onClick={() => void fetchPage(0, false)} type="button">{listLoading && clans.length ? 'ОБНОВЛЕНИЕ…' : 'ОБНОВИТЬ'}</button>
      </div>
      {listError && <div className="inline-error" role="alert">{listError}<button className="text-button" onClick={() => void fetchPage(0, false)} type="button">ПОВТОРИТЬ</button></div>}
      {!enabled && <div className="empty-state"><strong>НЕТ ПОДПИСИ TELEGRAM</strong><span>Откройте Mini App через бота, чтобы загрузить кланы.</span></div>}
      {listLoading && clans.length === 0 && <div className="loading-line"><span className="status-dot" /> ЗАГРУЗКА СПИСКА КЛАНОВ…</div>}
      {enabled && !listLoading && !listError && filteredClans.length === 0 && <div className="empty-state"><strong>{filter ? 'СОВПАДЕНИЙ НЕТ В ЗАГРУЖЕННЫХ СТРАНИЦАХ' : 'СПИСОК ПОКА ПУСТ'}</strong><span>{filter ? 'Фильтр ищет по уже загруженным кланам. Загрузите следующую страницу или найдите клан по UUID.' : 'Проверьте соединение или обновите список.'}</span></div>}
      <div className="clan-list">
        {filteredClans.map((clan) => (
          <button className={`clan-list-card ${selectedId === clan.id ? 'is-selected' : ''}`} key={clan.id} onClick={() => chooseClan(clan.id)} type="button">
            <span className="clan-tag">[{clan.tag || '—'}]</span>
            <span className="clan-list-main"><strong>{clan.name}</strong><small>ЛИДЕР: {clan.leader || '—'} / ID {clan.id}</small></span>
            <span className="clan-level tabular">УР. {formatPrice(clan.level)}<small>{formatPrice(clan.memberCount)} УЧАСТНИКОВ</small></span>
          </button>
        ))}
      </div>
      {hasMore && <button className="brutal-button button-quiet clan-load-more" disabled={listLoading} onClick={() => void fetchPage(nextOffset, true)} type="button">{listLoading ? 'ЗАГРУЗКА…' : `ЗАГРУЗИТЬ ЕЩЁ ${Math.min(PAGE_SIZE, totalClans! - nextOffset)}`}</button>}
      <p className="screen-footnote">ПОИСК ФИЛЬТРУЕТ ЗАГРУЖЕННЫЕ СТРАНИЦЫ. В API НЕТ СЕРВЕРНОГО ПОИСКА ПО ИМЕНИ; UUID КЛАНА МОЖНО ОТКРЫТЬ НАПРЯМУЮ.</p>

      {selectedId && (
        <section className="clan-detail-panel" aria-label="Данные выбранного клана">
          <div className="section-divider"><span>ДАННЫЕ КЛАНА</span><span className="tabular">{selectedId.slice(0, 8).toUpperCase()}</span></div>
          {detailLoading && <div className="loading-line"><span className="status-dot" /> ЗАПРОС КАРТОЧКИ КЛАНА…</div>}
          {detailError && <div className="inline-error" role="alert">{detailError}</div>}
          {selectedClan && (
            <>
              <div className="clan-profile-card">
                <div className="clan-profile-heading"><span className="clan-tag">[{selectedClan.tag || '—'}]</span><div><h2>{selectedClan.name}</h2><span className="micro-label">ЛИДЕР: {selectedClan.leader || '—'}</span></div></div>
                <div className="clan-stats-grid">
                  <div><span>УРОВЕНЬ</span><strong className="tabular">{formatPrice(selectedClan.level)}</strong></div>
                  <div><span>ОЧКИ УРОВНЯ</span><strong className="tabular">{formatPrice(selectedClan.levelPoints)}</strong></div>
                  <div><span>СОСТАВ</span><strong className="tabular">{formatPrice(selectedClan.memberCount)}</strong></div>
                </div>
                <div className="clan-meta-line"><span>СОЗДАН</span><strong>{formatDate(selectedClan.registrationTime)}</strong></div>
                {selectedClan.alliance && <div className="clan-meta-line"><span>АЛЬЯНС</span><strong>{selectedClan.alliance}</strong></div>}
                {selectedClan.description && <p className="clan-description">{selectedClan.description}</p>}
                <div className="clan-members-actions">
                  {connected
                    ? <button className="brutal-button button-primary" disabled={membersLoading} onClick={() => void loadMembers()} type="button">{membersLoading ? 'ЗАГРУЗКА СОСТАВА…' : membersFetched ? 'ОБНОВИТЬ СОСТАВ' : 'ПОКАЗАТЬ СОСТАВ'}</button>
                    : <button className="brutal-button button-secondary" disabled={connectLoading || profileLoading} onClick={onConnect} type="button">{profileLoading ? 'ПРОВЕРКА EXBO…' : connectLoading ? 'ПОДГОТОВКА…' : 'ПОДКЛЮЧИТЬ EXBO ДЛЯ СОСТАВА'}</button>}
                  <span className="field-note">Список участников доступен только OAuth-пользователю, у которого хотя бы один персонаж состоит в этом клане.</span>
                </div>
                {connectError && <div className="inline-error" role="alert">{connectError}</div>}
                {membersError && <div className="inline-error" role="alert">{membersError}</div>}
                {membersLoading && <div className="loading-line"><span className="status-dot" /> ЗАПРОС СОСТАВА…</div>}
                {membersFetched && members.length === 0 && <div className="empty-state"><strong>СОСТАВ НЕ ВЕРНУТ</strong><span>Проверьте, что персонаж подключённого аккаунта состоит в этом клане.</span></div>}
                {members.length > 0 && (
                  <div className="clan-members-list">
                    <div className="clan-member clan-member-head"><span>ИГРОК</span><span>РАНГ / ВСТУПЛЕНИЕ</span></div>
                    {members.map((member, index) => <div className="clan-member" key={`${member.name}-${member.joinTime}-${index}`}><strong>{member.name}</strong><span><b>{RANK_NAMES[member.rank] ?? member.rank}</b><small>{member.joinTime ? formatTimestamp(member.joinTime) : '—'}</small></span></div>)}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </section>
  );
}
