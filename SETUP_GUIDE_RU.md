# Подключение STALZONE Mini App

Этот файл дополняет README пошаговыми действиями для Windows/PowerShell. Код приложения и Supabase-функций уже находятся в проекте. Для настоящего запуска нужны аккаунты и значения, которыми может распоряжаться только владелец: Supabase project, Telegram bot token, одобренные EXBO credentials и GitHub-репозиторий.

## Что уже проверено в этой копии

- Node.js и npm доступны, зависимости уже находятся в `node_modules`.
- `VITE_TELEGRAM_BOT_USERNAME` в `.env.local` задан. Значение не выводится в этот файл.
- `VITE_SUPABASE_FUNCTIONS_URL` в `.env.local` пустой: без Supabase project-ref определить его нельзя.
- В этой папке нет `.git`, поэтому GitHub Actions не смогут запуститься, пока проект не будет помещён в GitHub-репозиторий.
- Команда сборки в этой среде остановилась с `Access is denied` при чтении родительской папки через esbuild. Запустите её локально после подключения; если ошибка повторится, перенесите проект в обычную доступную папку, например `C:\Projects\stalzone-tma`.
- `supabase` CLI и `gh` CLI не обнаружены в командной оболочке. Установите Supabase CLI по официальной инструкции Supabase. GitHub CLI не обязателен: GitHub настройки можно выполнить на сайте.

## 1. Подготовьте Supabase

1. Создайте проект на [supabase.com](https://supabase.com/), сохраните Project Reference ID и выберите регион.
2. Установите Supabase CLI согласно [официальной инструкции](https://supabase.com/docs/guides/cli/getting-started), откройте PowerShell в каталоге проекта и выполните:

   ```powershell
   supabase login
   supabase link --project-ref ВАШ_PROJECT_REF
   supabase db push
   ```

   `db push` применит миграцию из `supabase/migrations`.

3. Задайте переменную URL для локального фронтенда. Замените только project-ref:

   ```powershell
   $functionsUrl = 'https://ВАШ_PROJECT_REF.supabase.co/functions/v1'
   $envFile = Get-Content .env.local
   $envFile = $envFile -replace '^VITE_SUPABASE_FUNCTIONS_URL=.*$', "VITE_SUPABASE_FUNCTIONS_URL=$functionsUrl"
   Set-Content -Path .env.local -Value $envFile -Encoding utf8
   ```

   `.env.local` не публикуйте. Оба `VITE_` значения являются публичными настройками приложения, но приватные ключи в этот файл добавлять нельзя.

## 2. Создайте Telegram-бота и получите доступ EXBO

1. В Telegram откройте [@BotFather](https://t.me/BotFather), создайте бота командой `/newbot` и сохраните выданный `BOT_TOKEN` в менеджере паролей.
2. Запишите username бота без `@`. Он уже задан в текущем `.env.local`; проверьте его у себя, не отправляя токен в чат.
3. В EXBO Application Management зарегистрируйте приложение и запросите одобрение. Сохраните `STALZONE_CLIENT_ID` и `STALZONE_CLIENT_SECRET`.
4. В настройках OAuth EXBO задайте callback URI **точно**:

   ```text
   https://ВАШ_PROJECT_REF.supabase.co/functions/v1/stalzone-proxy?action=oauth-callback
   ```

   Пока EXBO не одобрит приложение и не выдаст credentials, личный OAuth-раздел работать не будет.

## 3. Сгенерируйте секреты и сохраните их

В PowerShell выполните блок. Он генерирует четыре независимых значения и показывает их только в вашем окне. Сохраните значения в менеджере паролей. Не вставляйте их в чат, README, `.env.local` или GitHub Variables.

```powershell
function New-RandomHex([int]$bytes = 32) {
  $data = [byte[]]::new($bytes)
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($data)
  return [Convert]::ToHexString($data).ToLowerInvariant()
}
$keyBytes = [byte[]]::new(32)
[System.Security.Cryptography.RandomNumberGenerator]::Fill($keyBytes)
"TOKEN_ENCRYPTION_KEY=$([Convert]::ToBase64String($keyBytes))"
"TELEGRAM_WEBHOOK_SECRET=$(New-RandomHex)"
"ALERT_WORKER_SECRET=$(New-RandomHex)"
"KEEP_ALIVE_SECRET=$(New-RandomHex)"
```

Сделайте резервную копию `TOKEN_ENCRYPTION_KEY`: без исходного ключа уже зашифрованные OAuth-токены восстановить нельзя. Не генерируйте этот ключ заново после настройки.

## 4. Опубликуйте фронтенд в GitHub Pages

1. Создайте пустой GitHub repository и включите для него **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Если эта папка пока не связана с GitHub, выполните из неё (замените URL репозитория):

   ```powershell
   git init -b main
   git add .
   git commit -m "Initial STALZONE Mini App"
   git remote add origin https://github.com/ВАШ_АККАУНТ/ВАШ_РЕПОЗИТОРИЙ.git
   git push -u origin main
   ```

   Перед `git add` проверьте, что `.env.local` исключён через `.gitignore`. Не коммитьте `.env` с секретами.

3. В GitHub откройте **Settings → Secrets and variables → Actions**. Создайте **Secrets**:

   - `VITE_SUPABASE_FUNCTIONS_URL` — `https://ВАШ_PROJECT_REF.supabase.co/functions/v1`
   - `SUPABASE_FUNCTIONS_URL` — тот же адрес
   - `KEEP_ALIVE_SECRET` — сгенерированное значение
   - `ALERT_WORKER_SECRET` — сгенерированное значение

   Создайте **Variable** `VITE_TELEGRAM_BOT_USERNAME` со значением username без `@`.

4. Дождитесь успешного workflow **Deploy TMA to GitHub Pages**. Публичный URL будет вида `https://ВАШ_АККАУНТ.github.io/ВАШ_РЕПОЗИТОРИЙ/`. Из него также получите URL индекса предметов: добавьте `items-index.json` в конце.

## 5. Добавьте серверные секреты в Supabase и разверните функции

Замените значения-заполнители. Вставьте команду в PowerShell локально; реальные значения не сохраняйте в историю/файл проекта. Не задавайте `SUPABASE_SERVICE_ROLE_KEY` во фронтенде.

```powershell
supabase secrets set BOT_TOKEN='ТОКЕН_БОТА' TELEGRAM_WEBHOOK_SECRET='СЕКРЕТ_WEBHOOK' ALERT_WORKER_SECRET='СЕКРЕТ_ALERT' KEEP_ALIVE_SECRET='СЕКРЕТ_KEEP_ALIVE' TOKEN_ENCRYPTION_KEY='КЛЮЧ_BASE64' STALZONE_CLIENT_ID='EXBO_CLIENT_ID' STALZONE_CLIENT_SECRET='EXBO_CLIENT_SECRET' STALZONE_REDIRECT_URI='https://ВАШ_PROJECT_REF.supabase.co/functions/v1/stalzone-proxy?action=oauth-callback' STALZONE_ITEMS_INDEX_URL='https://ВАШ_АККАУНТ.github.io/ВАШ_РЕПОЗИТОРИЙ/items-index.json' APP_PUBLIC_URL='https://ВАШ_АККАУНТ.github.io/ВАШ_РЕПОЗИТОРИЙ/' TELEGRAM_MINI_APP_URL='https://ВАШ_АККАУНТ.github.io/ВАШ_РЕПОЗИТОРИЙ/' ALLOWED_ORIGINS='http://localhost:5173,https://ВАШ_АККАУНТ.github.io'
```

Если у вас уже есть Stalzone app access token, можно дополнительно установить `STALZONE_APP_ACCESS_TOKEN`. Он имеет приоритет над парой client ID/secret. Базовый API URL уже настроен на `https://eapi.stalzone.com` и обычно менять его не нужно.

Разверните все Edge Functions:

```powershell
supabase functions deploy auth-tg
supabase functions deploy stalzone-proxy
supabase functions deploy bot-webhook
supabase functions deploy keep-alive
```

## 6. Установите Telegram webhook и домен Mini App

В PowerShell задайте значения в переменных только в локальном окне (подставьте свои значения):

```powershell
$env:BOT_TOKEN = 'ТОКЕН_БОТА'
$env:TELEGRAM_WEBHOOK_SECRET = 'СЕКРЕТ_WEBHOOK'
$env:SUPABASE_FUNCTIONS_URL = 'https://ВАШ_PROJECT_REF.supabase.co/functions/v1'
$body = @{ url = "$env:SUPABASE_FUNCTIONS_URL/bot-webhook"; secret_token = $env:TELEGRAM_WEBHOOK_SECRET }
Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$($env:BOT_TOKEN)/setWebhook" -Body $body
Remove-Item Env:\BOT_TOKEN, Env:\TELEGRAM_WEBHOOK_SECRET, Env:\SUPABASE_FUNCTIONS_URL
```

Проверьте ответ Telegram: должно быть `ok: true`. В BotFather настройте домен Mini App и HTTPS URL GitHub Pages. Откройте чат с ботом и отправьте `/start`, затем откройте приложение кнопкой бота. Пользователь должен сначала запустить бота, чтобы Telegram разрешил доставлять ему уведомления.

## 7. Проверка

В PowerShell из каталога проекта:

```powershell
npm run build
npm run dev
```

Проверяйте Mini App через Telegram, а не обычную браузерную вкладку: сервер проверяет подписанный Telegram `initData`. Затем проверьте список лотов, историю, раздел кланов и OAuth после одобрения EXBO. В GitHub Actions вручную запустите `Check auction price alerts` и `Keep Supabase active`, чтобы проверить secrets и endpoints. Планировщик GitHub может запускаться с задержкой; интервалы из README не гарантируют точное время выполнения.

## Что без ваших действий завершить нельзя

- Создать/одобрить приложения Telegram и EXBO и получить их credentials.
- Создать Supabase project и выбрать project-ref.
- Создать GitHub repository, включить Pages и добавить Actions secrets.
- Подтвердить публичный домен Mini App в настройках Telegram.

Не присылайте сюда токены или ключи. Если захотите, передайте только несекретные значения: Supabase project-ref, GitHub owner/repository и username бота — этого достаточно, чтобы обновить публичную конфигурацию и проверить адреса.
