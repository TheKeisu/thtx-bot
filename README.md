# STALZONE // AUCTION TERMINAL — Telegram Mini App

Полный исходный проект MVP для мониторинга аукциона STALZONE в Telegram. Репозиторий объединяет React/Vite-фронтенд для GitHub Pages и защищённые Supabase Edge Functions с Postgres-кэшем.

> В архиве нет BOT_TOKEN, EXBO credentials, Supabase service role key или других секретов. Их нужно добавить в Secrets до публикации.

## Что реализовано

- Поиск по компактному справочнику предметов STALZONE (RU и global realm), выбор региона RU/EU/NA/SEA, активные лоты, сортировка и фильтры заточки.
- График и статистика продаж за 24 часа / 7 дней на основе последних до 200 записей API.
- Ценовые алерты с одноразовым push-сообщением в Telegram; отдельный GitHub Actions worker проверяет их каждые 5 минут.
- Telegram `/start` с Web App-кнопкой; HMAC-SHA256 проверка `Telegram.WebApp.initData` на сервере.
- EXBO OAuth Authorization Code + CSRF-защищённый одноразовый state; access/refresh token шифруются AES-GCM и не уходят в браузер.
- Раздел кланов: каталог с фильтром по названию/тегу/лидеру в загруженных страницах, карточка клана и состав для OAuth-пользователей, состоящих в клане. Новых таблиц и секретов не нужно: используется существующий `api_cache` и OAuth-токен.
- Postgres-кэш: аукцион 45 сек, история 60 сек, выброс 30 сек, список кланов 60 сек, карточка клана 5 минут, справочник 24 часа. Персональный состав кланов не кэшируется. Таблицы закрыты RLS без клиентских policies.
- Нативные Telegram BackButton, HapticFeedback и `WebApp.expand()`.

## Дерево проекта

```text
.
├── .github/workflows/
│   ├── deploy.yml
│   ├── keep-supabase-alive.yml
│   └── check-alerts.yml
├── public/items-index.json
├── scripts/sync_items.py
├── src/
│   ├── App.tsx
│   ├── main.tsx
│   ├── styles.css
│   ├── components/{AlertDialog,LotCard,PriceChart,StatusBar}.tsx
│   ├── screens/{AuctionScreen,ClansScreen,HistoryScreen,ProfileScreen}.tsx
│   ├── lib/{api,catalog,format,telegram}.ts
│   └── types.ts
├── supabase/
│   ├── config.toml
│   ├── migrations/20260614000000_initial.sql
│   └── functions/
│       ├── deno.json
│       ├── _shared/{common,crypto,stalzone,telegram}.ts
│       ├── auth-tg/index.ts
│       ├── stalzone-proxy/index.ts
│       ├── bot-webhook/index.ts
│       └── keep-alive/index.ts
├── index.html
├── package.json / package-lock.json
├── tailwind.config.ts
└── vite.config.ts
```

## Важное о Stalzone API

Официальная документация по API и item database:

- API reference: <https://eapi.stalzone.com/reference>
- Authentication: <https://eapi.stalzone.com/auth.html>
- Items Database: <https://eapi.stalzone.com/items.html>
- Clan endpoints: `/{region}/clans`, `/{region}/clan/{clan-id}/info`, `/{region}/clan/{clan-id}/members`.
- Официальный каталог: <https://github.com/EXBO-Studio/stalzone-database>

При проверке OpenAPI на странице reference в поле Production API указан актуальный сервер `https://eapi.stalzone.com/` (а не `eapi.stalcraft.net`). Поэтому функция по умолчанию использует `https://eapi.stalzone.com`; адрес можно переопределить через `STALZONE_API_BASE_URL`, если ваш доступ/API-контракт требует другого официального домена. Маршруты лотов, истории, статуса выброса, OAuth и структура ответа соответствуют опубликованному OpenAPI/документации.

Для публичных API-методов поддерживаются оба официальных способа авторизации: `STALZONE_APP_ACCESS_TOKEN` (Bearer) или `Client-Id` / `Client-Secret` (секреты остаются только в Edge Function). EXBO должен одобрить приложение и выдать client credentials. Личные данные доступны только после пользовательского OAuth.

## 1. Локальная установка и сборка

Нужны Node.js 20+ и npm. Каталог `public/items-index.json` уже включён. Чтобы обновить его с официального репозитория, запустите `python3 scripts/sync_items.py` (скрипт скачивает zip официальной базы и оставляет только компактный индекс названий/редкости).

```bash
npm ci
cp .env.example .env.local
```

В `.env.local` укажите публичные параметры фронтенда:

```dotenv
VITE_SUPABASE_FUNCTIONS_URL=https://<project-ref>.supabase.co/functions/v1
VITE_TELEGRAM_BOT_USERNAME=<имя_бота_без_символа_@>
```

Далее:

```bash
npm run dev
npm run build
```

Браузерная страница вне Telegram намеренно не авторизуется: сервер принимает только подписанный Telegram `initData`. Для функционального теста откройте Mini App через бота.

## 2. Supabase: база и функции

1. Создайте Supabase project, установите Supabase CLI и привяжите проект:

   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   supabase db push
   ```

2. Создайте Telegram-бота в BotFather, получите `BOT_TOKEN`. Создайте/одобрите приложение в EXBO Application Management и получите `STALZONE_CLIENT_ID` и `STALZONE_CLIENT_SECRET`.
3. Сгенерируйте независимые случайные секреты (не используйте один и тот же секрет для разных назначений):

   ```bash
   openssl rand -base64 32   # TOKEN_ENCRYPTION_KEY, оставить ровно один результат и сохранить
   openssl rand -hex 32      # TELEGRAM_WEBHOOK_SECRET
   openssl rand -hex 32      # ALERT_WORKER_SECRET
   openssl rand -hex 32      # KEEP_ALIVE_SECRET
   ```

   `TOKEN_ENCRYPTION_KEY` должен быть Base64-строкой, декодируемой ровно в 32 байта. Сохраните её вне репозитория: без прежнего ключа зашифрованные OAuth-токены нельзя расшифровать.

4. В настройках EXBO OAuth зарегистрируйте callback URI **точно** в таком виде:

   ```text
   https://<project-ref>.supabase.co/functions/v1/stalzone-proxy?action=oauth-callback
   ```

5. После первой публикации GitHub Pages возьмите публичный URL `items-index.json`, например `https://<owner>.github.io/<repo>/items-index.json`, и задайте секреты Supabase. Пример (вместо значений в угловых скобках подставьте свои):

   ```bash
   supabase secrets set \
     BOT_TOKEN='<Telegram bot token>' \
     TELEGRAM_WEBHOOK_SECRET='<random webhook secret>' \
     ALERT_WORKER_SECRET='<random alert worker secret>' \
     KEEP_ALIVE_SECRET='<random keep-alive secret>' \
     TOKEN_ENCRYPTION_KEY='<base64 32-byte key>' \
     STALZONE_CLIENT_ID='<approved EXBO client id>' \
     STALZONE_CLIENT_SECRET='<approved EXBO client secret>' \
     STALZONE_REDIRECT_URI='https://<project-ref>.supabase.co/functions/v1/stalzone-proxy?action=oauth-callback' \
     STALZONE_ITEMS_INDEX_URL='https://<owner>.github.io/<repo>/items-index.json' \
     APP_PUBLIC_URL='https://<owner>.github.io/<repo>/' \
     TELEGRAM_MINI_APP_URL='https://<owner>.github.io/<repo>/' \
     ALLOWED_ORIGINS='http://localhost:5173,https://<owner>.github.io'
   ```

   `STALZONE_API_BASE_URL` необязателен; значение по умолчанию — `https://eapi.stalzone.com`. `STALZONE_OAUTH_BASE_URL` по умолчанию `https://exbo.net/oauth`. Если вместо Bearer app token используется секретная авторизация, задайте client ID/secret; опциональный `STALZONE_APP_ACCESS_TOKEN` имеет приоритет над ними.

6. Разверните функции:

   ```bash
   supabase functions deploy auth-tg
   supabase functions deploy stalzone-proxy
   supabase functions deploy bot-webhook
   supabase functions deploy keep-alive
   ```

   `supabase/config.toml` отключает встроенную JWT-проверку только для этих функций: пользовательские запросы проверяются Telegram HMAC; webhook и cron защищены отдельными секретами. Не публикуйте `SUPABASE_SERVICE_ROLE_KEY` и не добавляйте его в Vite-переменные.

7. Установите Telegram webhook, используя секреты только в вашей локальной командной оболочке:

   ```bash
   curl --fail --silent --show-error \
     -X POST "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
     -d "url=${SUPABASE_FUNCTIONS_URL}/bot-webhook" \
     -d "secret_token=${TELEGRAM_WEBHOOK_SECRET}"
   ```

   `SUPABASE_FUNCTIONS_URL` здесь — `https://<project-ref>.supabase.co/functions/v1`. В BotFather настройте домен Mini App и используйте HTTPS URL GitHub Pages. После `/start` пользователь разрешает боту писать ему; без этого уведомления Telegram не доставляются.

## 3. GitHub Pages и Actions

В настройках репозитория откройте **Settings → Pages → Build and deployment → Source: GitHub Actions**. Добавьте:

- **Actions secret** `VITE_SUPABASE_FUNCTIONS_URL` — `https://<project-ref>.supabase.co/functions/v1`;
- **Actions secret** `SUPABASE_FUNCTIONS_URL` — тот же адрес (его используют расписания);
- **Actions secret** `KEEP_ALIVE_SECRET` — то же значение, что в Supabase;
- **Actions secret** `ALERT_WORKER_SECRET` — то же значение, что в Supabase;
- **Actions variable** `VITE_TELEGRAM_BOT_USERNAME` — имя бота без `@`.

Пуш в `main` соберёт React-приложение и опубликует GitHub Pages. `keep-supabase-alive.yml` запускается в 03:00 UTC по расписанию `*/2` дня месяца, а `check-alerts.yml` — каждые 5 минут. Ручной запуск доступен через **Actions → Run workflow**. GitHub Actions cron может запускаться с задержкой; расписание keep-alive — не гарантия непрерывной доступности Free Tier и не обход правил платформы.

## 4. Безопасность и пределы данных

- Браузер отправляет только Telegram `initData`; HMAC-SHA256 и возраст подписи (максимум 24 ч) проверяются сервером. В клиент не попадают Stalzone app credentials, OAuth tokens или Supabase service role key.
- Таблицы `api_cache`, `users`, `alerts`, `oauth_states` включают RLS; публичных/анонимных policies нет. Доступ из функций идёт через service role, после явной проверки Telegram identity.
- EXBO access/refresh tokens хранятся как AES-256-GCM ciphertext + случайный 96-битный IV. OAuth state — случайный одноразовый nonce, в БД хранится только его SHA-256 hash, срок действия 10 минут.
- Проверка алертов выполняется раз в 5 минут, запускает до 100 заданий за один проход и ограничивает пользователя 50 активными трекерами. Уведомление — best-effort: если Telegram принял сообщение, а запись результата в БД не прошла, возможен повтор на следующем цикле.
- Фильтр заточки показывает уровни +1…+15 и ищет точное совпадение среди загруженных лотов. Официальная схема описывает `additional` как свободный объект и может не передавать сам уровень: такие лоты отмечаются `ЗАТОЧКА Н/Д` и не попадают в фильтры конкретного уровня. Счётчики показывают только распознанные уровни в текущей выдаче.
- Endpoint выброса сообщает время начала текущего и предыдущего событий, но не прогноз окончания/следующего выброса. Для активного события UI показывает время с начала; для недавнего — сколько прошло после `previousEnd`.
- В опубликованном OpenAPI документированы аукционные лоты, история покупок, выброс, кланы и список персонажей; отдельный endpoint истории **собственных** лотов в текущей схеме не найден. OAuth-экран показывает подтверждённый `/oauth/user` профиль и список персонажей, не имитируя отсутствующий метод.
- В API нет фильтра кланов по имени: раздел загружает по 50 записей и фильтрует только уже загруженные страницы; следующую страницу пользователь запрашивает сам. Состав доступен только с user OAuth и только если хотя бы один персонаж аккаунта состоит в выбранном клане; персональный ответ не записывается в общий кэш.
- История API ограничена максимум 200 записями на запрос. Период 24 ч/7 дней фильтруется только среди фактически возвращённых продаж; при большом обороте статистика может быть неполной.

## Проверка, выполненная для этого архива

- `npm run build` — успешно (`tsc -b` + Vite production build).
- `deno check` для всех четырёх Edge Functions — успешно.
- Раздел кланов визуально проверен в desktop/mobile viewport; текущий OpenAPI подтверждает публичные app-auth методы списка/информации и user-auth доступ к составу.
- Справочник проверен против структуры официального репозитория; в архиве есть компактные индексы RU и global realm.
- Реальное подключение Telegram, EXBO, Supabase и GitHub Pages не выполнялось: для него нужны ваши bot token, одобренные EXBO credentials и Supabase project.
