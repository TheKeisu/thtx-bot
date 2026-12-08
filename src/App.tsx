import { useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar } from './components/StatusBar';
import { AlertDialog } from './components/AlertDialog';
import { AuctionScreen } from './screens/AuctionScreen';
import { ClansScreen } from './screens/ClansScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { ApiError, authenticate, loadCatalog, proxy } from './lib/api';
import { getInitData, haptic, initTelegram, openExternalLink, setBackButton } from './lib/telegram';
import type {
  AlertPriceField, AppTab, CatalogItem, EmissionResponse, EnhancementFilter,
  LotListing, LotSort, PriceAlert, PricesListing, ProfileData, Region, TelegramIdentity,
} from './types';

const BOT_USERNAME = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, '');
const REGIONS: Region[] = ['RU', 'EU', 'NA', 'SEA'];

function explainError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Не удалось выполнить запрос.';
}

interface AuthResult {
  user: TelegramIdentity;
  botStarted: boolean;
}

interface ProfileResult {
  connected: boolean;
  profile?: ProfileData;
}

export default function App() {
  const [tab, setTab] = useState<AppTab>('auction');
  const [region, setRegion] = useState<Region>(() => {
    const saved = window.localStorage.getItem('stalzone-region');
    return REGIONS.includes(saved as Region) ? saved as Region : 'RU';
  });
  const [initData, setInitData] = useState('');
  const [authState, setAuthState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [authError, setAuthError] = useState<string | null>(null);
  const [identity, setIdentity] = useState<TelegramIdentity | null>(null);
  const [botStarted, setBotStarted] = useState(false);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [listing, setListing] = useState<LotListing | null>(null);
  const [auctionLoading, setAuctionLoading] = useState(false);
  const [auctionError, setAuctionError] = useState<string | null>(null);
  const [historyListing, setHistoryListing] = useState<PricesListing | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [emission, setEmission] = useState<EmissionResponse | null>(null);
  const [emissionError, setEmissionError] = useState(false);
  const [enhancement, setEnhancement] = useState<EnhancementFilter>('all');
  const [sort, setSort] = useState<LotSort>('buyout');
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [alertItem, setAlertItem] = useState<CatalogItem | null>(null);
  const [alertSaving, setAlertSaving] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const botUrl = useMemo(() => BOT_USERNAME ? `https://t.me/${BOT_USERNAME}?start=from_tma` : null, []);
  const apiReady = authState === 'ready' && emission !== null && !emissionError;

  useEffect(() => {
    initTelegram();
    setInitData(getInitData());
    const params = new URLSearchParams(window.location.search);
    const oauthStatus = params.get('oauth');
    if (oauthStatus === 'success') {
      setTab('profile');
      setNotice('АККАУНТ EXBO ПОДКЛЮЧЁН');
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    } else if (oauthStatus === 'error') {
      setTab('profile');
      setConnectError('EXBO не завершил авторизацию. Повторите подключение.');
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    }
  }, []);

  useEffect(() => {
    if (!initData) {
      setAuthState('missing');
      return;
    }
    let active = true;
    setAuthState('loading');
    authenticate(initData).then((result: AuthResult) => {
      if (!active) return;
      setIdentity(result.user);
      setBotStarted(result.botStarted);
      setAuthError(null);
      setAuthState('ready');
    }).catch((error: unknown) => {
      if (!active) return;
      setAuthError(explainError(error));
      setAuthState('error');
    });
    return () => { active = false; };
  }, [initData]);

  useEffect(() => {
    if (!initData || authState !== 'ready') return;
    let active = true;
    const refreshTelegramLink = () => {
      if (document.visibilityState !== 'visible') return;
      authenticate(initData).then((result) => {
        if (active) setBotStarted(result.botStarted);
      }).catch(() => {
        // Existing page state remains usable; the next signed request will show an auth error if needed.
      });
    };
    document.addEventListener('visibilitychange', refreshTelegramLink);
    window.addEventListener('focus', refreshTelegramLink);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', refreshTelegramLink);
      window.removeEventListener('focus', refreshTelegramLink);
    };
  }, [initData, authState]);

  useEffect(() => {
    window.localStorage.setItem('stalzone-region', region);
  }, [region]);

  const loadRegionCatalog = useCallback(async () => {
    if (!initData || authState !== 'ready') return;
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const result = await loadCatalog(initData, region);
      setCatalog(result);
      setSelectedItem((current) => {
        if (!current) return current;
        const localized = result.find((item) => item.id === current.id);
        if (!localized || (localized.name === current.name && localized.color === current.color)) return current;
        return localized;
      });
    } catch (error) {
      setCatalogError(explainError(error));
      setCatalog([]);
    } finally {
      setCatalogLoading(false);
    }
  }, [initData, authState, region]);

  useEffect(() => { void loadRegionCatalog(); }, [loadRegionCatalog]);

  const loadEmission = useCallback(async () => {
    if (!initData || authState !== 'ready') return;
    try {
      const result = await proxy<EmissionResponse>(initData, 'emission', { region });
      setEmission(result);
      setEmissionError(false);
    } catch {
      setEmissionError(true);
    }
  }, [initData, authState, region]);

  useEffect(() => {
    void loadEmission();
    if (!initData || authState !== 'ready') return;
    const timer = window.setInterval(() => void loadEmission(), 30_000);
    return () => window.clearInterval(timer);
  }, [loadEmission, initData, authState]);

  const loadAuction = useCallback(async () => {
    if (!initData || authState !== 'ready' || !selectedItem) return;
    setAuctionLoading(true);
    setAuctionError(null);
    try {
      const apiSort = sort === 'buyout' ? 'buyout_price' : sort === 'bid' ? 'current_price' : 'time_left';
      const result = await proxy<LotListing>(initData, 'auction', {
        region,
        itemId: selectedItem.id,
        sort: apiSort,
        order: sort === 'time' ? 'asc' : 'asc',
        limit: 100,
        offset: 0,
        additional: true,
      });
      setListing(result);
    } catch (error) {
      setAuctionError(explainError(error));
      setListing(null);
    } finally {
      setAuctionLoading(false);
    }
  }, [initData, authState, selectedItem, region, sort]);

  useEffect(() => {
    if (selectedItem && authState === 'ready') void loadAuction();
    else setListing(null);
  }, [selectedItem, authState, region, sort, loadAuction]);

  const loadHistory = useCallback(async () => {
    if (!initData || authState !== 'ready' || !selectedItem) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await proxy<PricesListing>(initData, 'history', {
        region,
        itemId: selectedItem.id,
        limit: 200,
        offset: 0,
        additional: true,
      });
      setHistoryListing(result);
    } catch (error) {
      setHistoryError(explainError(error));
      setHistoryListing(null);
    } finally {
      setHistoryLoading(false);
    }
  }, [initData, authState, selectedItem, region]);

  useEffect(() => {
    if (tab === 'history' && selectedItem && authState === 'ready') void loadHistory();
  }, [tab, selectedItem, authState, region, loadHistory]);

  const loadAlerts = useCallback(async () => {
    if (!initData || authState !== 'ready') return;
    setAlertsLoading(true);
    try {
      const result = await proxy<PriceAlert[]>(initData, 'alerts-list');
      setAlerts(result);
    } catch (error) {
      setNotice(explainError(error));
    } finally {
      setAlertsLoading(false);
    }
  }, [initData, authState]);

  useEffect(() => { if (authState === 'ready') void loadAlerts(); }, [authState, loadAlerts]);

  const loadProfile = useCallback(async () => {
    if (!initData || authState !== 'ready') return;
    setProfileLoading(true);
    setConnectError(null);
    try {
      const result = await proxy<ProfileResult>(initData, 'profile', { region });
      setProfile(result.connected ? result.profile ?? null : null);
    } catch (error) {
      setConnectError(explainError(error));
    } finally {
      setProfileLoading(false);
    }
  }, [initData, authState, region]);

  useEffect(() => {
    if ((tab === 'profile' || tab === 'clans') && authState === 'ready') void loadProfile();
  }, [tab, authState, loadProfile]);

  useEffect(() => {
    const back = () => {
      if (alertItem) setAlertItem(null);
      else if (tab !== 'auction') setTab('auction');
    };
    setBackButton(Boolean(alertItem) || tab !== 'auction', back);
    return () => setBackButton(false, back);
  }, [tab, alertItem]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4_500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const onStaleCache = () => setNotice('STALZONE API НЕ ОТВЕЧАЕТ — ПОКАЗАН КЭШ');
    window.addEventListener('stalzone-stale-cache', onStaleCache);
    return () => window.removeEventListener('stalzone-stale-cache', onStaleCache);
  }, []);

  function chooseRegion(next: Region) {
    if (next === region) return;
    haptic();
    setRegion(next);
    setEmission(null);
    setListing(null);
    setHistoryListing(null);
  }

  async function createAlert(targetPrice: number, priceField: AlertPriceField) {
    if (!alertItem) return;
    setAlertSaving(true);
    setAlertError(null);
    try {
      await proxy<PriceAlert>(initData, 'alert-create', {
        region,
        itemId: alertItem.id,
        itemName: alertItem.name,
        targetPrice,
        priceField,
      });
      haptic();
      setAlertItem(null);
      setNotice('АЛЕРТ ДОБАВЛЕН');
      await loadAlerts();
    } catch (error) {
      const message = explainError(error);
      setAlertError(message);
      if (error instanceof ApiError && error.code === 'BOT_START_REQUIRED') setBotStarted(false);
    } finally {
      setAlertSaving(false);
    }
  }

  async function deleteAlert(id: string) {
    haptic();
    try {
      await proxy(initData, 'alert-delete', { alertId: id });
      setAlerts((current) => current.filter((alert) => alert.id !== id));
    } catch (error) {
      setNotice(explainError(error));
    }
  }

  async function connectExbo() {
    setConnectLoading(true);
    setConnectError(null);
    try {
      const result = await proxy<{ authorizationUrl: string }>(initData, 'oauth-start');
      openExternalLink(result.authorizationUrl);
    } catch (error) {
      setConnectError(explainError(error));
    } finally {
      setConnectLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <StatusBar region={region} onRegionChange={chooseRegion} emission={emission} emissionError={emissionError} apiReady={apiReady} />
      <main className="app-content">
        {authState === 'loading' && <div className="auth-banner"><span className="status-dot" /> ПРОВЕРКА TELEGRAM INITDATA…</div>}
        {authState === 'missing' && (
          <div className="auth-banner auth-error">
            <strong>ОТКРОЙТЕ ПРИЛОЖЕНИЕ В TELEGRAM</strong>
            <span>Подписанные данные Telegram WebApp отсутствуют в этом браузере.</span>
            {botUrl && <button className="brutal-button button-secondary" onClick={() => openExternalLink(botUrl)} type="button">ОТКРЫТЬ БОТА</button>}
          </div>
        )}
        {authState === 'error' && <div className="auth-banner auth-error"><strong>АВТОРИЗАЦИЯ ОТКЛОНЕНА</strong><span>{authError}</span></div>}
        {catalogError && authState === 'ready' && <div className="inline-error catalog-error" role="alert">СПРАВОЧНИК: {catalogError}<button className="text-button" onClick={() => void loadRegionCatalog()} type="button">ПОВТОРИТЬ</button></div>}
        {notice && <div className="notice-banner" role="status">{notice}</div>}

        {tab === 'auction' && (
          <AuctionScreen
            catalog={catalog}
            catalogLoading={catalogLoading}
            selectedItem={selectedItem}
            onSelectItem={(item) => { haptic(); setSelectedItem(item); setListing(null); }}
            listing={listing}
            loading={auctionLoading}
            error={auctionError}
            onRefresh={() => void loadAuction()}
            onWatch={() => { setAlertError(null); setAlertItem(selectedItem); }}
            enhancement={enhancement}
            setEnhancement={setEnhancement}
            sort={sort}
            setSort={setSort}
          />
        )}
        {tab === 'clans' && (
          <ClansScreen
            initData={initData}
            enabled={authState === 'ready'}
            region={region}
            connected={Boolean(profile)}
            connectLoading={connectLoading}
            profileLoading={profileLoading}
            connectError={connectError}
            onConnect={() => { void connectExbo(); }}
          />
        )}
        {tab === 'history' && <HistoryScreen item={selectedItem} listing={historyListing} loading={historyLoading} error={historyError} onRefresh={() => void loadHistory()} />}
        {tab === 'profile' && (
          <ProfileScreen
            alerts={alerts}
            loadingAlerts={alertsLoading}
            onDeleteAlert={(id) => void deleteAlert(id)}
            botStarted={botStarted}
            botUrl={botUrl}
            profile={profile}
            profileLoading={profileLoading}
            onConnect={() => void (profile ? loadProfile() : connectExbo())}
            connectLoading={connectLoading}
            connectError={connectError}
            region={region}
          />
        )}
      </main>
      <nav className="bottom-nav" aria-label="Разделы приложения">
        {([
          ['auction', 'АУКЦИОН', '01'],
          ['clans', 'КЛАНЫ', '02'],
          ['history', 'ИСТОРИЯ', '03'],
          ['profile', 'АЛЕРТЫ', '04'],
        ] as const).map(([value, label, number]) => (
          <button aria-current={tab === value ? 'page' : undefined} className={`nav-button ${tab === value ? 'is-active' : ''}`} key={value} onClick={() => { haptic(); setTab(value); }} type="button">
            <span className="nav-number">{number}</span><span>{label}</span>
          </button>
        ))}
      </nav>
      {alertItem && (
        <AlertDialog
          item={alertItem}
          region={region}
          onClose={() => setAlertItem(null)}
          onSubmit={createAlert}
          botStarted={botStarted}
          botUrl={botUrl}
          error={alertError}
          saving={alertSaving}
        />
      )}
      <span className="sr-only" aria-live="polite">{identity ? `Telegram user ${identity.firstName}` : ''}</span>
    </div>
  );
}
