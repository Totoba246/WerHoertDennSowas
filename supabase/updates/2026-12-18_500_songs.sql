-- Update vom 18.12.2026: bis zu 500 Songs pro Liste statt 100.
-- Einmal komplett in Supabase → SQL Editor einfügen und auf „Run“ klicken.
-- Ersetzt nur die Funktion add_song; Listen, Konten und Spiele bleiben unverändert.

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
  insert into public.songs (account_id, spotify_id, title, artist, album, cover_url, preview_url)
  values (t.id, sid, left(btrim(p_song->>'title'), 200), left(btrim(p_song->>'artist'), 200),
          left(p_song->>'album', 200), left(p_song->>'cover_url', 500), left(p_song->>'preview_url', 500));
  return public._songs_json(t.id);
end $$;
