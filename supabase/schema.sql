-- =====================================================================
--  Wer hört denn sowas? – Datenbank-Skript für Supabase
-- ---------------------------------------------------------------------
--  Einmal komplett im Supabase SQL Editor ausführen (Run).
--  Das Skript kann gefahrlos mehrmals ausgeführt werden: Tabellen werden
--  nur angelegt, wenn sie fehlen, und Funktionen werden ersetzt.
--  Vorhandene Daten (Konten, Songs, gespielte Songs) bleiben erhalten.
--
--  Aufbau:
--    1. Tabellen            accounts, sessions, songs, games, plays
--    2. Hilfsfunktionen     beginnen mit "_" und sind von außen gesperrt
--    3. Login-Funktionen    login, logout, me, change_password
--    4. Songlisten          my_songs, add_song, remove_song, set_song_flag
--    5. Admin               admin_list_accounts, admin_create_account, ...
--    6. Spiel               game_pool, game_create, game_save, ...
--    7. Rechte              wer welche Funktion aufrufen darf
--
--  Sicherheit in einem Satz: Die Website darf KEINE Tabelle direkt lesen
--  oder schreiben (Row Level Security ohne Regeln = alles gesperrt). Sie
--  darf nur die Funktionen unten aufrufen, und jede Funktion prüft zuerst
--  das Login-Token.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Tabellen
-- ---------------------------------------------------------------------

-- Ein Konto pro Person. role = 'admin' (Spielleitung) oder 'player'.
-- is_test = true markiert Testkonten; sie tauchen nur in Testspielen auf.
create table if not exists public.accounts (
  id            uuid primary key default gen_random_uuid(),
  username      text not null unique
                check (username ~ '^[a-z0-9._-]{2,32}$'),
  display_name  text not null
                check (length(btrim(display_name)) between 1 and 40),
  password_hash text not null,
  role          text not null default 'player' check (role in ('admin', 'player')),
  is_test       boolean not null default false,
  created_at    timestamptz not null default now()
);

-- Ein Eintrag pro Login. Das Token liegt im Browser (localStorage).
create table if not exists public.sessions (
  token       text primary key,
  account_id  uuid not null references public.accounts(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '60 days'
);

-- Die Songliste jeder Person. Gespeichert werden nur Spotify-ID und Texte.
create table if not exists public.songs (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references public.accounts(id) on delete cascade,
  spotify_id  text not null check (spotify_id ~ '^[A-Za-z0-9]{22}$'),
  title       text not null,
  artist      text not null,
  album       text,
  cover_url   text,
  preview_url text,
  is_joker    boolean not null default false,
  is_bluff    boolean not null default false,
  anecdote    text check (anecdote is null or char_length(anecdote) <= 500),
  year        smallint check (year is null or year between 1800 and 2100),
  created_at  timestamptz not null default now(),
  unique (account_id, spotify_id),
  check (not (is_joker and is_bluff))
);
-- Höchstens ein Guilty Pleasure pro Person.
-- Für Datenbanken, die vor dem 17.12.2026 angelegt wurden:
alter table public.songs add column if not exists anecdote text
  check (anecdote is null or char_length(anecdote) <= 500);
-- … und vor dem 18.12.2026 (Erscheinungsjahr):
alter table public.songs add column if not exists year smallint
  check (year is null or year between 1800 and 2100);
create unique index if not exists songs_one_joker_per_account
  on public.songs (account_id) where is_joker;
create index if not exists songs_spotify_idx on public.songs (spotify_id);

-- Ein Spiel. settings, teams und state sind JSON, damit die Spielen-Seite
-- Regeln ändern kann, ohne dass die Datenbank angepasst werden muss.
create table if not exists public.games (
  id          uuid primary key default gen_random_uuid(),
  is_test     boolean not null default false,
  settings    jsonb not null default '{}'::jsonb,
  teams       jsonb not null default '[]'::jsonb,
  state       jsonb not null default '{}'::jsonb,
  status      text not null default 'running' check (status in ('running', 'finished')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Welcher Song (einer bestimmten Person) wann gespielt wurde.
-- Ein Song gilt als "gespielt", sobald es hier einen Eintrag gibt.
-- Das gilt über alle Spiele hinweg.
create table if not exists public.plays (
  id          bigint generated always as identity primary key,
  game_id     uuid references public.games(id) on delete set null,
  song_id     uuid not null references public.songs(id) on delete cascade,
  spotify_id  text not null,
  created_at  timestamptz not null default now()
);
create index if not exists plays_song_idx on public.plays (song_id);

-- Row Level Security an, aber keine Regeln: direkter Zugriff gesperrt.
alter table public.accounts enable row level security;
alter table public.sessions enable row level security;
alter table public.songs    enable row level security;
alter table public.games    enable row level security;
alter table public.plays    enable row level security;

-- ---------------------------------------------------------------------
-- 2. Hilfsfunktionen (intern)
-- ---------------------------------------------------------------------

-- Konto zu einem Login-Token, sonst Fehler.
create or replace function public._account_from_token(p_token text)
returns public.accounts
language plpgsql security definer set search_path = public, extensions
as $$
declare a public.accounts;
begin
  select acc.* into a
    from public.sessions s join public.accounts acc on acc.id = s.account_id
   where s.token = p_token and s.expires_at > now();
  if not found then
    raise exception 'Nicht angemeldet oder Sitzung abgelaufen. Bitte neu einloggen.'
      using errcode = 'P0001', hint = 'auth';
  end if;
  return a;
end $$;

-- Wie oben, aber nur für Admin.
create or replace function public._require_admin(p_token text)
returns public.accounts
language plpgsql security definer set search_path = public, extensions
as $$
declare a public.accounts;
begin
  a := public._account_from_token(p_token);
  if a.role <> 'admin' then
    raise exception 'Das darf nur der Admin-Account.';
  end if;
  return a;
end $$;

-- Wessen Liste wird bearbeitet? Ohne p_account_id die eigene.
-- Mit p_account_id nur als Admin (z. B. um Testkonten zu füllen).
create or replace function public._target_account(p_token text, p_account_id uuid)
returns public.accounts
language plpgsql security definer set search_path = public, extensions
as $$
declare a public.accounts; t public.accounts;
begin
  a := public._account_from_token(p_token);
  if p_account_id is null or p_account_id = a.id then
    return a;
  end if;
  if a.role <> 'admin' then
    raise exception 'Das darf nur der Admin-Account.';
  end if;
  select * into t from public.accounts where id = p_account_id;
  if not found then raise exception 'Konto nicht gefunden.'; end if;
  return t;
end $$;

-- Konto als JSON (ohne Passwort).
create or replace function public._account_json(a public.accounts)
returns json language sql immutable as $$
  select json_build_object('id', a.id, 'username', a.username,
    'display_name', a.display_name, 'role', a.role, 'is_test', a.is_test);
$$;

create or replace function public._check_password(p text)
returns void language plpgsql as $$
begin
  if p is null or length(p) < 6 then
    raise exception 'Das Passwort muss mindestens 6 Zeichen haben.';
  end if;
end $$;

create or replace function public._clean_username(p text)
returns text language plpgsql as $$
declare u text := lower(btrim(coalesce(p, '')));
begin
  if u !~ '^[a-z0-9._-]{2,32}$' then
    raise exception 'Benutzername: 2 bis 32 Zeichen, nur a-z, 0-9, Punkt, Minus, Unterstrich.';
  end if;
  return u;
end $$;

-- ---------------------------------------------------------------------
-- 3. Login
-- ---------------------------------------------------------------------

create or replace function public.login(p_username text, p_password text)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare a public.accounts; t text;
begin
  select * into a from public.accounts where username = lower(btrim(p_username));
  if not found or a.password_hash <> crypt(p_password, a.password_hash) then
    perform pg_sleep(0.4);  -- bremst Passwort-Raten
    raise exception 'Benutzername oder Passwort falsch.';
  end if;
  delete from public.sessions where expires_at < now();
  t := encode(gen_random_bytes(24), 'hex');
  insert into public.sessions (token, account_id) values (t, a.id);
  return json_build_object('token', t, 'account', public._account_json(a));
end $$;

create or replace function public.logout(p_token text)
returns void
language sql security definer set search_path = public, extensions
as $$ delete from public.sessions where token = p_token; $$;

create or replace function public.me(p_token text)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
begin
  return public._account_json(public._account_from_token(p_token));
end $$;

create or replace function public.change_password(p_token text, p_old text, p_new text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare a public.accounts;
begin
  a := public._account_from_token(p_token);
  if a.password_hash <> crypt(p_old, a.password_hash) then
    raise exception 'Das alte Passwort stimmt nicht.';
  end if;
  perform public._check_password(p_new);
  update public.accounts set password_hash = crypt(p_new, gen_salt('bf')) where id = a.id;
  delete from public.sessions where account_id = a.id and token <> p_token;
end $$;

-- ---------------------------------------------------------------------
-- 4. Songlisten
-- ---------------------------------------------------------------------

create or replace function public._songs_json(p_account_id uuid)
returns json
language sql security definer set search_path = public, extensions
as $$
  select coalesce(json_agg(x order by x.created_at), '[]'::json) from (
    select s.id, s.spotify_id, s.title, s.artist, s.album, s.cover_url, s.preview_url,
           s.is_joker, s.is_bluff, s.anecdote, s.year, s.created_at,
           exists (select 1 from public.plays p where p.song_id = s.id) as played
      from public.songs s where s.account_id = p_account_id
  ) x;
$$;

-- Eigene Liste (oder als Admin die Liste eines anderen Kontos).
create or replace function public.my_songs(p_token text, p_account_id uuid default null)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare t public.accounts;
begin
  t := public._target_account(p_token, p_account_id);
  return public._songs_json(t.id);
end $$;

-- p_song: {"spotify_id","title","artist","album","cover_url","preview_url","year"}
create or replace function public.add_song(p_token text, p_song json, p_account_id uuid default null)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare t public.accounts; sid text := p_song->>'spotify_id';
begin
  t := public._target_account(p_token, p_account_id);
  if sid is null or sid !~ '^[A-Za-z0-9]{22}$' then
    raise exception 'Ungültige Spotify-ID.';
  end if;
  if coalesce(btrim(p_song->>'title'), '') = '' or coalesce(btrim(p_song->>'artist'), '') = '' then
    raise exception 'Titel und Interpret fehlen.';
  end if;
  -- Nur eine Schutzgrenze gegen Versehen (z. B. Doppelklick-Schleifen), keine Spielregel.
  if (select count(*) from public.songs where account_id = t.id) >= 500 then
    raise exception 'Mehr als 500 Songs gehen nicht.';
  end if;
  if exists (select 1 from public.songs where account_id = t.id and spotify_id = sid) then
    raise exception 'Dieser Song ist schon in der Liste.';
  end if;
  insert into public.songs (account_id, spotify_id, title, artist, album, cover_url, preview_url, year)
  values (t.id, sid, left(btrim(p_song->>'title'), 200), left(btrim(p_song->>'artist'), 200),
          left(p_song->>'album', 200), left(p_song->>'cover_url', 500), left(p_song->>'preview_url', 500),
          case when p_song->>'year' ~ '^(1[89]|20)\d\d$' then (p_song->>'year')::smallint end);
  return public._songs_json(t.id);
end $$;

create or replace function public.remove_song(p_token text, p_song_id uuid, p_account_id uuid default null)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare t public.accounts;
begin
  t := public._target_account(p_token, p_account_id);
  delete from public.songs where id = p_song_id and account_id = t.id;
  return public._songs_json(t.id);
end $$;

-- Anekdote zu einem Song speichern (leer = löschen). Höchstens 500 Zeichen.
create or replace function public.set_song_anecdote(p_token text, p_song_id uuid, p_text text, p_account_id uuid default null)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare t public.accounts; txt text := nullif(btrim(coalesce(p_text, '')), '');
begin
  t := public._target_account(p_token, p_account_id);
  if txt is not null and char_length(txt) > 500 then
    raise exception 'Die Anekdote ist zu lang (höchstens 500 Zeichen).';
  end if;
  update public.songs set anecdote = txt where id = p_song_id and account_id = t.id;
  if not found then raise exception 'Song nicht gefunden.'; end if;
  return public._songs_json(t.id);
end $$;

-- Erscheinungsjahr nachtragen (für Songs, die vor dem 18.12.2026 angelegt wurden).
-- null = löschen.
create or replace function public.set_song_year(p_token text, p_song_id uuid, p_year int, p_account_id uuid default null)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare t public.accounts;
begin
  t := public._target_account(p_token, p_account_id);
  if p_year is not null and p_year not between 1800 and 2100 then
    raise exception 'Ungültiges Jahr.';
  end if;
  update public.songs set year = p_year where id = p_song_id and account_id = t.id;
  if not found then raise exception 'Song nicht gefunden.'; end if;
end $$;

-- p_flag: 'joker' (Guilty Pleasure, genau einer), 'bluff' (Plot Twist, 1 pro 7 Songs, mind. 1) oder 'none'
-- Grenze muss zu maxPlotTwists in spielen/logic.js passen.
create or replace function public.set_song_flag(p_token text, p_song_id uuid, p_flag text, p_account_id uuid default null)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare t public.accounts; max_bluff int;
begin
  t := public._target_account(p_token, p_account_id);
  if not exists (select 1 from public.songs where id = p_song_id and account_id = t.id) then
    raise exception 'Song nicht gefunden.';
  end if;
  if p_flag = 'joker' then
    update public.songs set is_joker = false where account_id = t.id and is_joker;
    update public.songs set is_joker = true, is_bluff = false where id = p_song_id;
  elsif p_flag = 'bluff' then
    max_bluff := greatest(1, (select count(*) from public.songs where account_id = t.id)::int / 7);
    if (select count(*) from public.songs
         where account_id = t.id and is_bluff and id <> p_song_id) >= max_bluff then
      raise exception 'Höchstens % Plot Twists (1 pro 7 Songs). Nimm erst bei einem anderen Song den Plot Twist weg.', max_bluff;
    end if;
    update public.songs set is_bluff = true, is_joker = false where id = p_song_id;
  elsif p_flag = 'none' then
    update public.songs set is_bluff = false, is_joker = false where id = p_song_id;
  else
    raise exception 'Unbekannte Markierung.';
  end if;
  return public._songs_json(t.id);
end $$;

-- ---------------------------------------------------------------------
-- 5. Admin
-- ---------------------------------------------------------------------

-- Ersten Admin anlegen. Geht NUR im SQL Editor (von der Website gesperrt)
-- und nur, solange es noch keinen Admin gibt.
create or replace function public.admin_bootstrap(p_username text, p_display_name text, p_password text)
returns text
language plpgsql security definer set search_path = public, extensions
as $$
begin
  if exists (select 1 from public.accounts where role = 'admin') then
    return 'Es gibt schon einen Admin. Nichts geändert.';
  end if;
  perform public._check_password(p_password);
  insert into public.accounts (username, display_name, password_hash, role)
  values (public._clean_username(p_username), btrim(p_display_name), crypt(p_password, gen_salt('bf')), 'admin');
  return 'Admin angelegt.';
end $$;

create or replace function public.admin_list_accounts(p_token text)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
begin
  perform public._require_admin(p_token);
  return (select coalesce(json_agg(x order by x.role, x.is_test, x.display_name), '[]'::json) from (
    select a.id, a.username, a.display_name, a.role, a.is_test, a.created_at,
           (select count(*) from public.songs s where s.account_id = a.id) as song_count,
           (select count(*) from public.songs s where s.account_id = a.id
              and exists (select 1 from public.plays p where p.song_id = s.id)) as played_count,
           (select count(*) from public.songs s where s.account_id = a.id and s.is_joker) as joker_count,
           (select count(*) from public.songs s where s.account_id = a.id and s.is_bluff) as bluff_count,
           (select max(created_at) from public.sessions se where se.account_id = a.id) as last_login
      from public.accounts a
  ) x);
end $$;

create or replace function public.admin_create_account(p_token text, p_username text, p_display_name text,
                                                        p_password text, p_is_test boolean default false)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare u text; a public.accounts;
begin
  perform public._require_admin(p_token);
  u := public._clean_username(p_username);
  perform public._check_password(p_password);
  if coalesce(btrim(p_display_name), '') = '' then
    raise exception 'Der Name fehlt.';
  end if;
  if exists (select 1 from public.accounts where username = u) then
    raise exception 'Den Benutzernamen gibt es schon.';
  end if;
  insert into public.accounts (username, display_name, password_hash, role, is_test)
  values (u, btrim(p_display_name), crypt(p_password, gen_salt('bf')), 'player', coalesce(p_is_test, false))
  returning * into a;
  return public._account_json(a);
end $$;

create or replace function public.admin_reset_password(p_token text, p_account_id uuid, p_password text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
begin
  perform public._require_admin(p_token);
  perform public._check_password(p_password);
  update public.accounts set password_hash = crypt(p_password, gen_salt('bf')) where id = p_account_id;
  if not found then raise exception 'Konto nicht gefunden.'; end if;
  delete from public.sessions where account_id = p_account_id;  -- überall abmelden
end $$;

create or replace function public.admin_delete_account(p_token text, p_account_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare me public.accounts;
begin
  me := public._require_admin(p_token);
  if me.id = p_account_id then
    raise exception 'Den eigenen Admin-Account kann man nicht löschen.';
  end if;
  delete from public.accounts where id = p_account_id;
end $$;

-- "Gespielt" zurücksetzen: für ein Konto, oder (p_account_id = null) für alle Testkonten.
create or replace function public.admin_reset_played(p_token text, p_account_id uuid default null)
returns integer
language plpgsql security definer set search_path = public, extensions
as $$
declare n integer;
begin
  perform public._require_admin(p_token);
  delete from public.plays p using public.songs s, public.accounts a
   where p.song_id = s.id and s.account_id = a.id
     and (case when p_account_id is null then a.is_test else a.id = p_account_id end);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 6. Spiel (alles nur für Admin)
-- ---------------------------------------------------------------------

-- Alle Spieler (Test oder echt) mit ihren Songs, inkl. Guilty Pleasure/Plot Twist und "gespielt".
create or replace function public.game_pool(p_token text, p_is_test boolean)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
begin
  perform public._require_admin(p_token);
  return (select coalesce(json_agg(x order by x.display_name), '[]'::json) from (
    select a.id, a.username, a.display_name, public._songs_json(a.id) as songs
      from public.accounts a
     where a.role = 'player' and a.is_test = p_is_test
  ) x);
end $$;

create or replace function public.game_create(p_token text, p_is_test boolean, p_settings jsonb,
                                               p_teams jsonb, p_state jsonb)
returns uuid
language plpgsql security definer set search_path = public, extensions
as $$
declare gid uuid;
begin
  perform public._require_admin(p_token);
  insert into public.games (is_test, settings, teams, state)
  values (coalesce(p_is_test, false), coalesce(p_settings, '{}'), coalesce(p_teams, '[]'), coalesce(p_state, '{}'))
  returning id into gid;
  return gid;
end $$;

create or replace function public.game_save(p_token text, p_game_id uuid, p_state jsonb, p_status text default 'running')
returns void
language plpgsql security definer set search_path = public, extensions
as $$
begin
  perform public._require_admin(p_token);
  update public.games set state = p_state, status = coalesce(p_status, status), updated_at = now()
   where id = p_game_id;
  if not found then raise exception 'Spiel nicht gefunden.'; end if;
end $$;

create or replace function public.game_list(p_token text)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
begin
  perform public._require_admin(p_token);
  return (select coalesce(json_agg(x order by x.updated_at desc), '[]'::json) from (
    select id, is_test, status, created_at, updated_at, teams, settings,
           state->'teamsState' as score
      from public.games order by updated_at desc limit 20
  ) x);
end $$;

create or replace function public.game_get(p_token text, p_game_id uuid)
returns json
language plpgsql security definer set search_path = public, extensions
as $$
begin
  perform public._require_admin(p_token);
  return (select row_to_json(g) from public.games g where g.id = p_game_id);
end $$;

create or replace function public.game_delete(p_token text, p_game_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
begin
  perform public._require_admin(p_token);
  delete from public.games where id = p_game_id;
end $$;

-- Einen Song als gespielt markieren: für ALLE Personen (gleicher Bereich
-- Test/echt), die genau diese Aufnahme in ihrer Liste haben.
create or replace function public.game_mark_played(p_token text, p_game_id uuid, p_spotify_id text, p_is_test boolean)
returns integer
language plpgsql security definer set search_path = public, extensions
as $$
declare n integer;
begin
  perform public._require_admin(p_token);
  insert into public.plays (game_id, song_id, spotify_id)
  select p_game_id, s.id, s.spotify_id
    from public.songs s join public.accounts a on a.id = s.account_id
   where s.spotify_id = p_spotify_id and a.is_test = p_is_test and a.role = 'player'
     and not exists (select 1 from public.plays p where p.song_id = s.id);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 7. Rechte
-- ---------------------------------------------------------------------

-- Erst allen alles wegnehmen ...
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- ... dann nur die öffentlichen Funktionen erlauben.
do $$
declare f text;
begin
  foreach f in array array[
    'login(text,text)', 'logout(text)', 'me(text)', 'change_password(text,text,text)',
    'my_songs(text,uuid)', 'add_song(text,json,uuid)', 'remove_song(text,uuid,uuid)',
    'set_song_flag(text,uuid,text,uuid)', 'set_song_anecdote(text,uuid,text,uuid)',
    'set_song_year(text,uuid,integer,uuid)',
    'admin_list_accounts(text)', 'admin_create_account(text,text,text,text,boolean)',
    'admin_reset_password(text,uuid,text)', 'admin_delete_account(text,uuid)',
    'admin_reset_played(text,uuid)',
    'game_pool(text,boolean)', 'game_create(text,boolean,jsonb,jsonb,jsonb)',
    'game_save(text,uuid,jsonb,text)', 'game_list(text)', 'game_get(text,uuid)',
    'game_delete(text,uuid)', 'game_mark_played(text,uuid,text,boolean)'
  ] loop
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

-- Damit die Website die neuen Funktionen sofort sieht.
notify pgrst, 'reload schema';
