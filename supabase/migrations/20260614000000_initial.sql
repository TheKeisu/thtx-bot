-- STALZONE TMA: privileged data is accessed only from Edge Functions using service_role.
-- No client-facing policies are defined for these tables.

create table if not exists public.api_cache (
  cache_key text primary key,
  payload jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists api_cache_expires_at_idx on public.api_cache (expires_at);

create table if not exists public.users (
  tg_id bigint primary key,
  chat_id bigint,
  telegram_username text,
  first_name text,
  last_name text,
  language_code text,
  access_token_ciphertext text,
  access_token_iv text,
  refresh_token_ciphertext text,
  refresh_token_iv text,
  token_expires_at timestamptz,
  token_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_access_cipher_pair check ((access_token_ciphertext is null) = (access_token_iv is null)),
  constraint users_refresh_cipher_pair check ((refresh_token_ciphertext is null) = (refresh_token_iv is null))
);

create index if not exists users_chat_id_idx on public.users (chat_id) where chat_id is not null;

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  tg_id bigint not null references public.users(tg_id) on delete cascade,
  region text not null check (region in ('RU', 'EU', 'NA', 'SEA')),
  item_id text not null check (item_id ~ '^[A-Za-z0-9_-]{3,32}$'),
  item_name text not null check (length(item_name) between 1 and 160),
  target_price numeric(20, 0) not null check (target_price > 0),
  price_field text not null check (price_field in ('buyout_price', 'current_price')),
  is_active boolean not null default true,
  triggered_at timestamptz,
  notified_at timestamptz,
  matched_price numeric(20, 0),
  processing_at timestamptz,
  last_checked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists alerts_user_created_idx on public.alerts (tg_id, created_at desc);
create index if not exists alerts_due_idx on public.alerts (created_at) where is_active = true;

create table if not exists public.oauth_states (
  state_hash text primary key check (state_hash ~ '^[0-9a-f]{64}$'),
  tg_id bigint not null references public.users(tg_id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_states_expiry_idx on public.oauth_states (expires_at);

alter table public.api_cache enable row level security;
alter table public.users enable row level security;
alter table public.alerts enable row level security;
alter table public.oauth_states enable row level security;

revoke all on table public.api_cache from public, anon, authenticated;
revoke all on table public.users from public, anon, authenticated;
revoke all on table public.alerts from public, anon, authenticated;
revoke all on table public.oauth_states from public, anon, authenticated;
grant all on table public.api_cache to service_role;
grant all on table public.users to service_role;
grant all on table public.alerts to service_role;
grant all on table public.oauth_states to service_role;

create or replace function public.claim_due_alerts(p_batch_size integer default 100)
returns table (
  id uuid,
  tg_id bigint,
  region text,
  item_id text,
  item_name text,
  target_price numeric,
  price_field text,
  chat_id bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as (
    select a.id
    from public.alerts as a
    join public.users as u on u.tg_id = a.tg_id
    where a.is_active = true
      and u.chat_id is not null
      and (a.processing_at is null or a.processing_at < now() - interval '10 minutes')
    order by a.created_at asc
    limit least(greatest(coalesce(p_batch_size, 100), 1), 200)
    for update of a skip locked
  ), claimed as (
    update public.alerts as a
    set processing_at = now(), last_checked_at = now()
    from candidates as candidate
    where a.id = candidate.id
    returning a.id, a.tg_id, a.region, a.item_id, a.item_name, a.target_price, a.price_field
  )
  select claimed.id, claimed.tg_id, claimed.region, claimed.item_id, claimed.item_name,
         claimed.target_price, claimed.price_field, users.chat_id
  from claimed
  join public.users as users on users.tg_id = claimed.tg_id;
end;
$$;

revoke all on function public.claim_due_alerts(integer) from public, anon, authenticated;
grant execute on function public.claim_due_alerts(integer) to service_role;
