-- Turneringsläge. Kör den här filen en gång i Supabase → SQL Editor.
-- Den lägger bara till en ny tabell – befintliga spelare, matcher och hem rörs inte.
create table if not exists tournaments (
  id uuid primary key,
  home_id uuid references homes(id) default '00000000-0000-4000-8000-000000000001',
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  data jsonb not null
);
create index if not exists tournaments_home_idx on tournaments (home_id, created_at desc);
alter table tournaments enable row level security;
drop policy if exists "alla kan allt - tournaments" on tournaments;
create policy "alla kan allt - tournaments" on tournaments for all to anon using (true) with check (true);
grant select, insert, update, delete on tournaments to anon;
