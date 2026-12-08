import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AlertPriceField, CatalogItem, Region } from '../types';

interface AlertDialogProps {
  item: CatalogItem;
  region: Region;
  onClose: () => void;
  onSubmit: (targetPrice: number, priceField: AlertPriceField) => Promise<void>;
  botStarted: boolean;
  botUrl: string | null;
  error: string | null;
  saving: boolean;
}

export function AlertDialog({ item, region, onClose, onSubmit, botStarted, botUrl, error, saving }: AlertDialogProps) {
  const [target, setTarget] = useState('');
  const [priceField, setPriceField] = useState<AlertPriceField>('buyout_price');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const price = Number(target);
    if (!Number.isSafeInteger(price) || price <= 0) return;
    await onSubmit(price, priceField);
  }

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog-panel" role="dialog" aria-modal="true" aria-labelledby="alert-title">
        <div className="dialog-header">
          <div>
            <p className="eyebrow">ЦЕНОВОЙ ТРЕКЕР / {region}</p>
            <h2 id="alert-title">ОТСЛЕЖИВАНИЕ</h2>
          </div>
          <button className="close-button" onClick={onClose} type="button" aria-label="Закрыть">[X]</button>
        </div>
        <div className="dialog-item"><span>{item.name}</span><span className="tabular">ID {item.id}</span></div>
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="alert-target">УВЕДОМИТЬ, ЕСЛИ ЦЕНА ≤</label>
          <div className="price-input-wrap">
            <input id="alert-target" autoFocus inputMode="numeric" min="1" onChange={(event) => setTarget(event.target.value)} placeholder="например 250000" required type="number" value={target} />
            <span>₽</span>
          </div>
          <div className="field-label field-label-spaced">ПОЛЕ ЦЕНЫ</div>
          <div className="choice-row">
            <button className={`choice-button ${priceField === 'buyout_price' ? 'is-selected' : ''}`} onClick={() => setPriceField('buyout_price')} type="button">ВЫКУП</button>
            <button className={`choice-button ${priceField === 'current_price' ? 'is-selected' : ''}`} onClick={() => setPriceField('current_price')} type="button">СТАВКА</button>
          </div>
          <p className="field-note">Алерт сработает один раз, когда появится лот с ценой не выше порога.</p>
          {!botStarted && (
            <div className="warning-box">
              <strong>НУЖЕН ЧАТ С БОТОМ</strong>
              <span>Сначала нажмите /start у бота, затем вернитесь сюда.</span>
              {botUrl && <a className="brutal-button button-secondary bot-link" href={botUrl} rel="noreferrer" target="_blank">ОТКРЫТЬ БОТА</a>}
            </div>
          )}
          {error && <div className="inline-error" role="alert">{error}</div>}
          <button className="brutal-button button-primary dialog-submit" disabled={saving || !botStarted || !Number(target)} type="submit">
            {saving ? 'СОХРАНЕНИЕ…' : 'СОЗДАТЬ АЛЕРТ'}
          </button>
        </form>
      </section>
    </div>
  );
}
