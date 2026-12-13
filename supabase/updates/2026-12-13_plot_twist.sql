-- Update vom 13.12.2026: Plot Twists (früher Bluff) – 1 pro 7 Songs statt fest 2.
-- Einmal komplett in Supabase → SQL Editor einfügen und auf „Run“ klicken.
-- Ändert nur diese eine Funktion; Listen und Spiele bleiben unverändert.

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
