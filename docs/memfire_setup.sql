-- ============================================================
-- 聚玩工具箱 · 全能计分板 — MemFire Cloud 一键建表脚本
-- 使用方法：打开 MemFire Cloud 控制台 -> SQL 编辑器 -> 粘贴执行即可
-- ============================================================

-- 1. 房间元信息表
create table if not exists public.rooms (
  room_code text primary key,
  title text not null default '朋友聚会计分',
  initial_score numeric not null default 0,
  quick_steps jsonb not null default '[1, 5, 10]'::jsonb,
  players jsonb not null default '[]'::jsonb,
  host_client_id text not null default '',
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  created_at timestamptz not null default now()
);

-- 2. 不可变记分流水表（支持并发多端合并、精准撤销与实时推送）
create table if not exists public.score_events (
  id text primary key,
  room_code text not null references public.rooms(room_code) on delete cascade,
  payload jsonb not null,
  created_at bigint not null
);

create index if not exists idx_score_events_room_time
  on public.score_events (room_code, created_at asc);

-- 3. 开启行级安全策略（RLS）：允许匿名端按房间号创建/加入/追加流水，禁止随意删除房间
alter table public.rooms enable row level security;
alter table public.score_events enable row level security;

drop policy if exists "rooms_select_all" on public.rooms;
create policy "rooms_select_all"
  on public.rooms for select
  to anon, authenticated
  using (true);

drop policy if exists "rooms_insert_all" on public.rooms;
create policy "rooms_insert_all"
  on public.rooms for insert
  to anon, authenticated
  with check (char_length(room_code) between 4 and 12);

drop policy if exists "rooms_update_all" on public.rooms;
create policy "rooms_update_all"
  on public.rooms for update
  to anon, authenticated
  using (true)
  with check (char_length(room_code) between 4 and 12);

drop policy if exists "score_events_select_all" on public.score_events;
create policy "score_events_select_all"
  on public.score_events for select
  to anon, authenticated
  using (true);

drop policy if exists "score_events_insert_all" on public.score_events;
create policy "score_events_insert_all"
  on public.score_events for insert
  to anon, authenticated
  with check (char_length(room_code) between 4 and 12);

-- 4. 开启 Realtime 实时订阅推送（一人记分，全桌秒刷新）
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'score_events'
  ) then
    alter publication supabase_realtime add table public.score_events;
  end if;
end $$;
