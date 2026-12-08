import WebApp from '@twa-dev/sdk';

export function initTelegram(): void {
  try {
    WebApp.ready();
    WebApp.expand();
  } catch {
    // The SDK is still safe to render outside Telegram; authenticated actions remain disabled.
  }
}

export function getInitData(): string {
  try {
    return WebApp.initData ?? '';
  } catch {
    return '';
  }
}

export function haptic(): void {
  try {
    WebApp.HapticFeedback.impactOccurred('medium');
  } catch {
    // Haptics are optional in browsers and unsupported clients.
  }
}

export function openExternalLink(url: string): void {
  try {
    WebApp.openLink(url);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function setBackButton(visible: boolean, onClick: () => void): void {
  try {
    WebApp.BackButton.offClick(onClick);
    if (visible) {
      WebApp.BackButton.show();
      WebApp.BackButton.onClick(onClick);
    } else {
      WebApp.BackButton.hide();
    }
  } catch {
    // Browser-only preview has no Telegram BackButton.
  }
}
