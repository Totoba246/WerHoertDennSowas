-- Lokaler Test der Datenbank-Funktionen (nicht in Supabase ausführen!).
-- Läuft gegen ein leeres lokales Postgres, in das schema.sql geladen wurde.
\set ON_ERROR_STOP 1
select admin_bootstrap('admin', 'Spielleitung', 'geheim123');
select admin_bootstrap('admin2', 'Nochmal', 'geheim123');  -- darf nichts tun

set role anon;
-- Bootstrap ist für die Website gesperrt:
do $$ begin perform admin_bootstrap('x', 'x', 'xxxxxx'); raise exception 'FEHLER: bootstrap war erlaubt';
exception when insufficient_privilege then raise notice 'ok: bootstrap gesperrt'; end $$;
-- Direkter Tabellenzugriff gesperrt:
do $$ begin perform * from accounts; raise exception 'FEHLER: Tabelle lesbar';
exception when insufficient_privilege then raise notice 'ok: Tabellen gesperrt'; end $$;

do $$
declare adm text; anna text; ben text; r json; sid uuid; a_id uuid; b_id uuid; g uuid; n int;
begin
  adm := login('Admin', 'geheim123')->>'token';
  r := admin_create_account(adm, 'anna', 'Anna', 'anna123', false); a_id := (r->>'id')::uuid;
  r := admin_create_account(adm, 'ben', 'Ben', 'ben123', false);   b_id := (r->>'id')::uuid;
  begin perform admin_create_account(adm, 'anna', 'Anna2', 'anna123', false); raise exception 'FEHLER doppelt';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;

  anna := login('anna', 'anna123')->>'token';
  begin perform admin_list_accounts(anna); raise exception 'FEHLER: Spieler ist Admin';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;

  r := add_song(anna, '{"spotify_id":"4uLU6hMCjMI75M1A2tKUQC","title":"Never Gonna Give You Up","artist":"Rick Astley"}');
  r := add_song(anna, '{"spotify_id":"0VjIjW4GlUZAMYd2vXMi3b","title":"Blinding Lights","artist":"The Weeknd"}');
  r := add_song(anna, '{"spotify_id":"7qiZfU4dY1lWllzX7mPBI3","title":"Shape of You","artist":"Ed Sheeran"}');
  if json_array_length(r) <> 3 then raise exception 'FEHLER Anzahl %', json_array_length(r); end if;
  begin perform add_song(anna, '{"spotify_id":"4uLU6hMCjMI75M1A2tKUQC","title":"x","artist":"y"}'); raise exception 'FEHLER doppelter Song';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;

  -- Joker: genau einer
  sid := (r->0->>'id')::uuid; r := set_song_flag(anna, sid, 'joker');
  sid := (r->1->>'id')::uuid; r := set_song_flag(anna, sid, 'joker');
  if (select count(*) from json_array_elements(r) e where (e->>'is_joker')::bool) <> 1 then raise exception 'FEHLER Joker'; end if;
  -- Plot Twist: 1 pro 7 Songs, mindestens 1 (bei 3 Songs also genau 1)
  r := set_song_flag(anna, (r->0->>'id')::uuid, 'bluff');
  begin perform set_song_flag(anna, (r->2->>'id')::uuid, 'bluff'); raise exception 'FEHLER 2 Plot Twists bei 3 Songs';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;

  -- Anekdote: speichern, anzeigen, zu lang, löschen
  r := set_song_anecdote(anna, (r->0->>'id')::uuid, '  Lief auf unserer Abifahrt  ');
  if r->0->>'anecdote' <> 'Lief auf unserer Abifahrt' then raise exception 'FEHLER Anekdote %', r->0->>'anecdote'; end if;
  begin perform set_song_anecdote(anna, (r->0->>'id')::uuid, repeat('x', 501)); raise exception 'FEHLER Anekdote zu lang';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;
  r := set_song_anecdote(anna, (r->0->>'id')::uuid, '   ');
  if r->0->>'anecdote' is not null then raise exception 'FEHLER Anekdote nicht gelöscht'; end if;
  r := set_song_anecdote(anna, (r->0->>'id')::uuid, 'Bleibt stehen');

  -- Erscheinungsjahr: beim Anlegen mitgespeichert, Unsinn ignoriert, nachtragen
  r := add_song(anna, '{"spotify_id":"3n3Ppam7vgaVa1iaRUc9Lp","title":"Mr. Brightside","artist":"The Killers","year":"2004"}');
  if r->3->>'year' <> '2004' then raise exception 'FEHLER Jahr %', r->3->>'year'; end if;
  r := add_song(anna, '{"spotify_id":"1mea3bSkSGXuIRvnydlB5b","title":"Viva la Vida","artist":"Coldplay","year":"0000"}');
  if r->4->>'year' is not null then raise exception 'FEHLER Unsinns-Jahr gespeichert'; end if;
  r := add_song(anna, '{"spotify_id":"2Fxmhks0bxGSBdJ92vM42m","title":"bad guy","artist":"Billie Eilish","year":2019}');
  if r->5->>'year' <> '2019' then raise exception 'FEHLER Jahr als Zahl %', r->5->>'year'; end if;
  if r->0->>'year' is not null then raise exception 'FEHLER alter Song hat Jahr'; end if;
  perform set_song_year(anna, (r->0->>'id')::uuid, 1987);
  if my_songs(anna)->0->>'year' <> '1987' then raise exception 'FEHLER Jahr nachtragen'; end if;
  begin perform set_song_year(anna, (r->0->>'id')::uuid, 99999); raise exception 'FEHLER Jahr zu groß';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;
  begin perform set_song_year(login('ben', 'ben123')->>'token', (r->0->>'id')::uuid, 1990); raise exception 'FEHLER fremdes Jahr';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;
  r := my_songs(anna);

  -- Fremde Liste nur als Admin
  ben := login('ben', 'ben123')->>'token';
  begin perform my_songs(ben, a_id); raise exception 'FEHLER fremde Liste';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;
  r := add_song(adm, '{"spotify_id":"4uLU6hMCjMI75M1A2tKUQC","title":"Never Gonna Give You Up","artist":"Rick Astley"}', b_id);

  -- Spiel: gleicher Song bei Anna und Ben wird für beide gespielt
  r := game_pool(adm, false);
  if json_array_length(r) <> 2 then raise exception 'FEHLER pool %', r; end if;
  g := game_create(adm, false, '{}', '[]', '{}');
  n := game_mark_played(adm, g, '4uLU6hMCjMI75M1A2tKUQC', false);
  if n <> 2 then raise exception 'FEHLER mark_played %', n; end if;
  n := game_mark_played(adm, g, '4uLU6hMCjMI75M1A2tKUQC', false);
  if n <> 0 then raise exception 'FEHLER doppelt markiert'; end if;
  r := my_songs(anna);
  if (select count(*) from json_array_elements(r) e where (e->>'played')::bool) <> 1 then raise exception 'FEHLER played'; end if;
  perform game_save(adm, g, '{"x":1}', 'finished');
  if json_array_length(game_list(adm)) <> 1 then raise exception 'FEHLER game_list'; end if;
  n := admin_reset_played(adm, a_id);
  if n <> 1 then raise exception 'FEHLER reset %', n; end if;

  -- Passwort
  perform change_password(anna, 'anna123', 'neu12345');
  perform login('anna', 'neu12345');
  perform admin_reset_password(adm, a_id, 'reset123');
  begin perform me(anna); raise exception 'FEHLER Sitzung nach Reset noch gültig';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;
  begin perform login('anna', 'falsch'); raise exception 'FEHLER falsches Passwort';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;

  perform admin_delete_account(adm, b_id);
  perform logout(adm);
  begin perform me(adm); raise exception 'FEHLER logout';
  exception when raise_exception then if sqlerrm like 'FEHLER%' then raise; end if; end;
  raise notice 'ALLE DATENBANK-TESTS OK';
end $$;
