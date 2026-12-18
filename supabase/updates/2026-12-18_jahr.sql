-- Update vom 18.12.2026: Erscheinungsjahr zu jedem Song.
-- Einmal komplett in Supabase → SQL Editor einfügen und auf „Run“ klicken.
-- Fügt eine Spalte und eine Funktion hinzu und ersetzt zwei Funktionen.
-- Listen, Konten und Spiele bleiben unverändert. Jahre alter Songs danach
-- im Admin-Bereich unter „Konten“ mit „Erscheinungsjahre nachtragen“ ergänzen.

alter table public.songs add column if not exists year smallint
  check (year is null or year between 1800 and 2100);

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

-- Erscheinungsjahr nachtragen (für Songs, die vor dem 18.12.2026 angelegt wurden).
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

revoke execute on function public._songs_json(uuid) from public, anon, authenticated;
revoke execute on function public.set_song_year(text,uuid,integer,uuid) from public;
grant execute on function public.set_song_year(text,uuid,integer,uuid) to anon, authenticated;

notify pgrst, 'reload schema';
