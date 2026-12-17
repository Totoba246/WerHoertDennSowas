-- Update vom 17.12.2026: Anekdoten zu Songs.
-- Einmal komplett in Supabase → SQL Editor einfügen und auf „Run“ klicken.
-- Fügt eine Spalte und eine Funktion hinzu; Listen und Spiele bleiben unverändert.

alter table public.songs add column if not exists anecdote text
  check (anecdote is null or char_length(anecdote) <= 500);

create or replace function public._songs_json(p_account_id uuid)
returns json
language sql security definer set search_path = public, extensions
as $$
  select coalesce(json_agg(x order by x.created_at), '[]'::json) from (
    select s.id, s.spotify_id, s.title, s.artist, s.album, s.cover_url, s.preview_url,
           s.is_joker, s.is_bluff, s.anecdote, s.created_at,
           exists (select 1 from public.plays p where p.song_id = s.id) as played
      from public.songs s where s.account_id = p_account_id
  ) x;
$$;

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

revoke execute on function public._songs_json(uuid) from public, anon, authenticated;
revoke execute on function public.set_song_anecdote(text,uuid,text,uuid) from public;
grant execute on function public.set_song_anecdote(text,uuid,text,uuid) to anon, authenticated;

notify pgrst, 'reload schema';
