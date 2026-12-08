import type { CharacterRecord, PriceAlert, ProfileData, Region } from '../types';
import { formatPrice, formatTimestamp } from '../lib/format';

interface ProfileScreenProps {
  alerts: PriceAlert[];
  loadingAlerts: boolean;
  onDeleteAlert: (id: string) => void;
  botStarted: boolean;
  botUrl: string | null;
  profile: ProfileData | null;
  profileLoading: boolean;
  onConnect: () => void;
  connectLoading: boolean;
  connectError: string | null;
  region: Region;
}

export function ProfileScreen({
  alerts, loadingAlerts, onDeleteAlert, botStarted, botUrl, profile,
  profileLoading, onConnect, connectLoading, connectError, region,
}: ProfileScreenProps) {
  const activeAlerts = alerts.filter((alert) => alert.is_active);

  return (
    <section className="screen">
      <div className="screen-heading">
        <div><p className="eyebrow">04 / КОНТРОЛЬ</p><h1>МОИ АЛЕРТЫ</h1></div>
        <span className="counter-box tabular">{activeAlerts.length.toString().padStart(2, '0')} АКТИВНЫХ</span>
      </div>
      {!botStarted && (
        <div className="warning-box profile-warning">
          <strong>УВЕДОМЛЕНИЯ НЕ ПОДКЛЮЧЕНЫ</strong>
          <span>Откройте Telegram-бота и нажмите /start, чтобы разрешить отправку сообщений.</span>
          {botUrl && <a className="brutal-button button-secondary bot-link" href={botUrl} rel="noreferrer" target="_blank">ОТКРЫТЬ БОТА</a>}
        </div>
      )}
      {loadingAlerts && <div className="loading-line"><span className="status-dot" /> ЗАГРУЗКА АЛЕРТОВ…</div>}
      {!loadingAlerts && activeAlerts.length === 0 && <div className="empty-state"><strong>АКТИВНЫХ АЛЕРТОВ НЕТ</strong><span>Создайте трекер цены со страницы аукциона.</span></div>}
      <div className="alert-list">
        {activeAlerts.map((alert) => (
          <article className="alert-card" key={alert.id}>
            <div className="alert-card-main">
              <div className="alert-card-title">{alert.item_name}</div>
              <div className="alert-card-meta">{alert.region} / ID {alert.item_id} / {alert.price_field === 'buyout_price' ? 'ВЫКУП' : 'СТАВКА'}</div>
              <strong className="alert-target tabular">≤ {formatPrice(alert.target_price)} ₽</strong>
              <span className="alert-created">СОЗДАН {formatTimestamp(alert.created_at)}</span>
            </div>
            <button className="delete-alert" onClick={() => onDeleteAlert(alert.id)} type="button" aria-label={`Удалить алерт ${alert.item_name}`}>[X]</button>
          </article>
        ))}
      </div>

      <div className="section-divider"><span>ПРОФИЛЬ EXBO</span><span>{region}</span></div>
      <div className="profile-card">
        <div className="profile-card-heading">
          <div><p className="eyebrow">OAUTH 2.0 / SERVER-SIDE</p><h2>{profile ? 'АККАУНТ ПОДКЛЮЧЁН' : 'ЛИЧНЫЙ АККАУНТ'}</h2></div>
          <span className={`connection-chip ${profile ? 'connection-on' : 'connection-off'}`}><span className="status-dot" />{profile ? 'CONNECTED' : 'NOT CONNECTED'}</span>
        </div>
        {profile ? (
          <>
            <div className="profile-login">{profile.account.display_login || profile.account.login || 'АККАУНТ EXBO'}</div>
            {profile.account.uuid && <div className="profile-id tabular">UUID {profile.account.uuid}</div>}
            <div className="character-list">
              <span className="micro-label">ПЕРСОНАЖИ / {profile.characters.length}</span>
              {profile.characters.length === 0 ? <span className="field-note">API не вернул список персонажей для региона {region}.</span> : profile.characters.map((character: CharacterRecord, index) => (
                <div className="character-row" key={character.uuid ?? character.name ?? index}>
                  <span>{character.name ?? 'ПЕРСОНАЖ'}</span>
                  {character.uuid && <span className="tabular">{character.uuid}</span>}
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="field-note">Токены хранятся только на сервере в зашифрованном виде. Для OAuth нужен одобренный Client ID EXBO и зарегистрированный callback URI.</p>
        )}
        {connectError && <div className="inline-error" role="alert">{connectError}</div>}
        <button className="brutal-button button-primary connect-button" disabled={connectLoading || profileLoading} onClick={onConnect} type="button">
          {connectLoading ? 'ПОДГОТОВКА…' : profile ? 'ПРОВЕРИТЬ ПОДКЛЮЧЕНИЕ' : 'ПОДКЛЮЧИТЬ EXBO'}
        </button>
      </div>
    </section>
  );
}
