-- 男女主角標記平臺：Supabase 資料表與權限
-- 在 Supabase 後台 SQL Editor 整段執行一次即可（可重複執行）。

create table if not exists public.allowed_users (
  email text primary key
);

create table if not exists public.books (
  id          text primary key,
  title       text not null,
  author      text,
  series      text,
  pub_date    text,
  blurb       text,
  master_keys jsonb not null default '[]',
  sources     jsonb not null default '[]',   -- [{src, sid, chars}]
  candidates  jsonb not null default '[]'    -- [{name, count, in_blurb}]
);

create table if not exists public.trial_texts (
  book_id text not null,
  source  text not null,          -- homer / pubu / readmoo
  chapter int  not null,
  title   text,
  text    text not null,          -- 段落以 \n 分隔
  primary key (book_id, source, chapter)
);

create table if not exists public.tags (
  book_id    text primary key,
  male       text[] not null default '{}',
  female     text[] not null default '{}',
  note       text not null default '',
  status     text not null default '未開始'
             check (status in ('未開始', '標記中', '已完成', '無法判斷')),
  claimed_by text,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.tag_history (
  id         bigserial primary key,
  book_id    text not null,
  male       text[],
  female     text[],
  note       text,
  status     text,
  updated_by text,
  updated_at timestamptz,
  replaced_at timestamptz not null default now(),
  replaced_by text
);

-- 白名單判斷（security definer：一般使用者讀不到 allowed_users 本身）
create or replace function public.is_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.allowed_users where email = lower(auth.jwt() ->> 'email'));
$$;

-- tags 每次寫入：留舊值、蓋上時間與寫入者
create or replace function public.tags_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    insert into public.tag_history (book_id, male, female, note, status, updated_by, updated_at, replaced_by)
    values (old.book_id, old.male, old.female, old.note, old.status, old.updated_by, old.updated_at,
            lower(auth.jwt() ->> 'email'));
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(lower(auth.jwt() ->> 'email'), new.updated_by);
  return new;
end $$;

drop trigger if exists tags_stamp on public.tags;
create trigger tags_stamp before insert or update on public.tags
for each row execute function public.tags_stamp();

-- 明確授權（新版專案不一定自動開放新表；真正擋人的是下面的 RLS）
revoke all on public.allowed_users from anon, authenticated;
grant select on public.books, public.trial_texts, public.tag_history to authenticated;
grant select, insert, update on public.tags to authenticated;
grant all on public.books, public.trial_texts, public.tags, public.tag_history, public.allowed_users to service_role;
grant usage, select on sequence public.tag_history_id_seq to service_role;

alter table public.allowed_users enable row level security;
alter table public.books        enable row level security;
alter table public.trial_texts  enable row level security;
alter table public.tags         enable row level security;
alter table public.tag_history  enable row level security;

drop policy if exists books_read on public.books;
create policy books_read on public.books for select to authenticated using (public.is_allowed());

drop policy if exists texts_read on public.trial_texts;
create policy texts_read on public.trial_texts for select to authenticated using (public.is_allowed());

drop policy if exists tags_read on public.tags;
create policy tags_read on public.tags for select to authenticated using (public.is_allowed());
drop policy if exists tags_insert on public.tags;
create policy tags_insert on public.tags for insert to authenticated with check (public.is_allowed());
drop policy if exists tags_update on public.tags;
create policy tags_update on public.tags for update to authenticated
  using (public.is_allowed()) with check (public.is_allowed());
-- 刻意不建 delete policy：網頁上不能刪標記

drop policy if exists history_read on public.tag_history;
create policy history_read on public.tag_history for select to authenticated using (public.is_allowed());

-- 白名單：把兩個 email 換成實際值後執行（小寫）
-- insert into public.allowed_users (email) values ('mugicha 的 email'), ('夥伴的 email') on conflict do nothing;
