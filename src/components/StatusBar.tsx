import { useEffect, useState } from 'react';
import type { EmissionResponse, Region } from '../types';
import { formatDuration } from '../lib/format';

const REGIONS: Region[] = ['RU', 'EU', 'NA', 'SEA'];

interface StatusBarProps {
  region: Region;
  onRegionChange: (region: Region) => void;
  emission: EmissionResponse | null;
  emissionError: boolean;
  apiReady: boolean;
}

export function StatusBar({ region, onRegionChange, emission, emissionError, apiReady }: StatusBarProps) {
  const [, setClock] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setClock((value) => value + 1), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeSince = emission?.currentStart ? new Date(emission.currentStart).getTime() : null;
  const isActive = activeSince !== null && Number.isFinite(activeSince);
  const lastEnd = emission?.previousEnd ? new Date(emission.previousEnd).getTime() : null;
  const lastEndedSecondsAgo = lastEnd && Number.isFinite(lastEnd) ? Math.max(0, Math.floor((Date.now() - lastEnd) / 1_000)) : null;

  let emissionText = 'ВЫБРОС / СПОКОЙНО';
  let emissionClass = 'emission-chip emission-calm';
  if (!apiReady || emissionError) {
    emissionText = 'ВЫБРОС / НЕТ СВЯЗИ';
    emissionClass = 'emission-chip emission-unknown';
  } else if (isActive && activeSince !== null) {
    emissionText = `ВЫБРОС / АКТИВЕН ${formatDuration(Math.floor((Date.now() - activeSince) / 1_000))}`;
    emissionClass = 'emission-chip emission-active';
  } else if (lastEndedSecondsAgo !== null && lastEndedSecondsAgo < 86_400) {
    emissionText = `ПОСЛЕДНИЙ ${formatDuration(lastEndedSecondsAgo)} НАЗАД`;
    emissionClass = 'emission-chip emission-recent';
  }

  return (
    <header className="statusbar">
      <div className="statusbar-main">
        <div className="brand-lockup">
          <span className="brand-mark">SZ/01</span>
          <div>
            <div className="brand-name">STALZONE</div>
            <div className="brand-caption">AUCTION TERMINAL</div>
          </div>
        </div>
        <div className="region-switch" role="group" aria-label="Регион">
          {REGIONS.map((value) => (
            <button
              aria-pressed={region === value}
              className={`region-button ${region === value ? 'is-active' : ''}`}
              key={value}
              onClick={() => onRegionChange(value)}
              type="button"
            >
              {value}
            </button>
          ))}
        </div>
      </div>
      <div className="statusbar-bottom">
        <span className={`connection-chip ${apiReady ? 'connection-on' : 'connection-off'}`}>
          <span className="status-dot" /> {apiReady ? 'API READY' : 'API WAIT'}
        </span>
        <span className={emissionClass} aria-live="polite">{emissionText}</span>
      </div>
    </header>
  );
}
