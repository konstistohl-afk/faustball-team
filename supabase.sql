-- Faustball-Team-App: einmal im Supabase-SQL-Editor ausführen (darf auch mehrmals laufen).
-- Alle Tabellen sind per RLS gesperrt. Zugriff gibt es nur über die Funktionen unten,
-- die Team-Code + PIN prüfen.

create extension if not exists pgcrypto with schema extensions;

create table if not exists fb_team (
  code            text primary key,
  name            text not null default 'Mein Team',
  pin_hash        text not null,
  admin_pin_hash  text not null,
  task_templates  jsonb not null default '[]',
  settings        jsonb not null default '{"deadlines":{"training":3,"spiel":24,"turnier":48},"seasonStart":null}',
  created_at      timestamptz not null default now()
);

create table if not exists fb_player (
  id         uuid primary key default gen_random_uuid(),
  team       text not null references fb_team(code) on delete cascade,
  name       text not null,
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists fb_event (
  id                   uuid primary key default gen_random_uuid(),
  team                 text not null references fb_team(code) on delete cascade,
  kind                 text not null check (kind in ('training','spiel','turnier')),
  title                text not null default '',
  starts_at            timestamptz not null,
  ends_at              timestamptz,
  location             text not null default '',
  meet                 text not null default '',
  note                 text not null default '',
  deadline_hours       numeric,
  cancelled            boolean not null default false,
  attendance_confirmed boolean not null default false,
  updated_at           timestamptz not null default now()
);
create index if not exists fb_event_team_start on fb_event(team, starts_at);
-- v1.1: Heimspiel/Heimturnier
alter table fb_event add column if not exists home boolean not null default false;

create table if not exists fb_rsvp (
  event      uuid not null references fb_event(id) on delete cascade,
  player     uuid not null references fb_player(id) on delete cascade,
  status     text check (status in ('yes','no','maybe')),
  reason     text not null default '',
  attended   boolean,
  updated_at timestamptz not null default now(),
  primary key (event, player)
);

create table if not exists fb_ride (
  id         uuid primary key default gen_random_uuid(),
  event      uuid not null references fb_event(id) on delete cascade,
  driver     uuid not null references fb_player(id) on delete cascade,
  seats      int not null check (seats between 1 and 8),
  from_text  text not null default '',
  unique (event, driver)
);

create table if not exists fb_ride_seat (
  ride   uuid not null references fb_ride(id) on delete cascade,
  player uuid not null references fb_player(id) on delete cascade,
  primary key (ride, player)
);

create table if not exists fb_task (
  id         uuid primary key default gen_random_uuid(),
  team       text not null references fb_team(code) on delete cascade,
  template   text not null,
  player     uuid references fb_player(id) on delete set null,
  event      uuid references fb_event(id) on delete cascade,
  week_start date,
  check ((event is null) <> (week_start is null))
);
create unique index if not exists fb_task_event_uq on fb_task(template, event) where event is not null;
create unique index if not exists fb_task_week_uq  on fb_task(team, template, week_start) where week_start is not null;

create table if not exists fb_fail (code text not null, at timestamptz not null default now());

alter table fb_team      enable row level security;
alter table fb_player    enable row level security;
alter table fb_event     enable row level security;
alter table fb_rsvp      enable row level security;
alter table fb_ride      enable row level security;
alter table fb_ride_seat enable row level security;
alter table fb_task      enable row level security;
alter table fb_fail      enable row level security;

-- ---------- Hilfsfunktionen ----------

create or replace function fb_hash(p_code text, p_pin text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(p_code || ':' || coalesce(p_pin, ''), 'sha256'), 'hex')
$$;

-- 0 = falsch, 1 = Spieler-PIN, 2 = Admin-PIN. Nach 20 Fehlversuchen in 15 min gesperrt.
create or replace function fb_level(p_code text, p_pin text) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare t fb_team; fails int;
begin
  select count(*) into fails from fb_fail where code = p_code and at > now() - interval '15 minutes';
  if fails >= 20 then return -1; end if;
  select * into t from fb_team where code = p_code;
  if t.code is null then return 0; end if;
  if t.admin_pin_hash = fb_hash(p_code, p_pin) then return 2; end if;
  if t.pin_hash = fb_hash(p_code, p_pin) then return 1; end if;
  insert into fb_fail(code) values (p_code);
  delete from fb_fail where at < now() - interval '1 day';
  return 0;
end $$;

create or replace function fb_err(lvl int) returns jsonb language sql immutable as $$
  select jsonb_build_object('error', case when lvl = -1 then 'locked' else 'pin' end)
$$;

-- ---------- Team anlegen ----------

create or replace function fb_setup(p_code text, p_pin text, p_admin_pin text, p_name text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(p_code) < 12 or length(coalesce(p_pin,'')) < 4 or length(coalesce(p_admin_pin,'')) < 4 then
    return jsonb_build_object('error', 'invalid');
  end if;
  if p_pin = p_admin_pin then return jsonb_build_object('error', 'same-pin'); end if;
  if exists (select 1 from fb_team where code = p_code) then return jsonb_build_object('error', 'exists'); end if;
  insert into fb_team(code, name, pin_hash, admin_pin_hash, task_templates)
  values (p_code, coalesce(nullif(trim(p_name), ''), 'Mein Team'), fb_hash(p_code, p_pin), fb_hash(p_code, p_admin_pin),
    '[{"id":"baelle","name":"Bälle mitbringen","scope":"event","rotation":false},
      {"id":"dressen","name":"Dressen waschen","scope":"week","rotation":true},
      {"id":"kantine","name":"Kantine","scope":"event","rotation":false,"when":"home"}]');
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Alles lesen ----------

create or replace function fb_get(p_code text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin);
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  return jsonb_build_object(
    'admin', lvl = 2,
    'now', now(),
    'team', (select jsonb_build_object('name', name, 'settings', settings, 'taskTemplates', task_templates) from fb_team where code = p_code),
    'players', coalesce((select jsonb_agg(to_jsonb(p) - 'team' order by p.sort, p.name) from fb_player p where p.team = p_code), '[]'),
    'events', coalesce((select jsonb_agg(to_jsonb(e) - 'team' order by e.starts_at) from fb_event e
                        where e.team = p_code and e.starts_at > now() - interval '400 days'), '[]'),
    'rsvps', coalesce((select jsonb_agg(to_jsonb(r)) from fb_rsvp r join fb_event e on e.id = r.event
                       where e.team = p_code and e.starts_at > now() - interval '400 days'), '[]'),
    'rides', coalesce((select jsonb_agg(to_jsonb(d)) from fb_ride d join fb_event e on e.id = d.event
                       where e.team = p_code and e.starts_at > now() - interval '2 days'), '[]'),
    'seats', coalesce((select jsonb_agg(to_jsonb(s)) from fb_ride_seat s join fb_ride d on d.id = s.ride join fb_event e on e.id = d.event
                       where e.team = p_code and e.starts_at > now() - interval '2 days'), '[]'),
    'tasks', coalesce((select jsonb_agg(to_jsonb(k) - 'team') from fb_task k where k.team = p_code), '[]')
  );
end $$;

-- ---------- Zu-/Absage (mit Frist; Admin darf immer) ----------

create or replace function fb_rsvp(p_code text, p_pin text, p_event uuid, p_player uuid, p_status text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin); e fb_event; t fb_team; hrs numeric;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  select * into e from fb_event where id = p_event and team = p_code;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not exists (select 1 from fb_player where id = p_player and team = p_code) then return jsonb_build_object('error', 'not-found'); end if;
  if lvl < 2 then
    if e.cancelled then return jsonb_build_object('error', 'cancelled'); end if;
    select * into t from fb_team where code = p_code;
    hrs := coalesce(e.deadline_hours, (t.settings->'deadlines'->>e.kind)::numeric, 0);
    if now() > e.starts_at - make_interval(secs => hrs * 3600) then
      return jsonb_build_object('error', 'deadline');
    end if;
  end if;
  if p_status is null then
    delete from fb_rsvp where event = p_event and player = p_player and attended is null;
    update fb_rsvp set status = null, reason = '' where event = p_event and player = p_player;
  elsif p_status in ('yes','no','maybe') then
    insert into fb_rsvp(event, player, status, reason, updated_at)
    values (p_event, p_player, p_status, case when p_status = 'no' then left(coalesce(p_reason,''), 80) else '' end, now())
    on conflict (event, player) do update set status = excluded.status, reason = excluded.reason, updated_at = now();
  else
    return jsonb_build_object('error', 'invalid');
  end if;
  -- wer absagt, fährt auch nicht mit
  if p_status = 'no' then
    delete from fb_ride where event = p_event and driver = p_player;
    delete from fb_ride_seat s using fb_ride d where s.ride = d.id and d.event = p_event and s.player = p_player;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Fahrgemeinschaften (nur Spiel/Turnier) ----------

create or replace function fb_ride_offer(p_code text, p_pin text, p_event uuid, p_driver uuid, p_seats int, p_from text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin); e fb_event; taken int;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  select * into e from fb_event where id = p_event and team = p_code;
  if e.id is null or not exists (select 1 from fb_player where id = p_driver and team = p_code) then return jsonb_build_object('error', 'not-found'); end if;
  if e.kind = 'training' then return jsonb_build_object('error', 'no-rides-training'); end if;
  if coalesce(p_seats, 0) <= 0 then
    delete from fb_ride where event = p_event and driver = p_driver;
    return jsonb_build_object('ok', true);
  end if;
  select count(*) into taken from fb_ride_seat s join fb_ride d on d.id = s.ride where d.event = p_event and d.driver = p_driver;
  if p_seats < taken then return jsonb_build_object('error', 'seats-taken'); end if;
  insert into fb_ride(event, driver, seats, from_text) values (p_event, p_driver, least(p_seats, 8), left(coalesce(p_from,''), 80))
  on conflict (event, driver) do update set seats = excluded.seats, from_text = excluded.from_text;
  -- ein Fahrer sitzt nicht bei jemand anderem
  delete from fb_ride_seat s using fb_ride d where s.ride = d.id and d.event = p_event and s.player = p_driver;
  return jsonb_build_object('ok', true);
end $$;

create or replace function fb_ride_join(p_code text, p_pin text, p_ride uuid, p_player uuid, p_join boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin); d fb_ride; taken int;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  select r.* into d from fb_ride r join fb_event e on e.id = r.event where r.id = p_ride and e.team = p_code;
  if d.id is null or not exists (select 1 from fb_player where id = p_player and team = p_code) then return jsonb_build_object('error', 'not-found'); end if;
  if not p_join then
    delete from fb_ride_seat where ride = p_ride and player = p_player;
    return jsonb_build_object('ok', true);
  end if;
  if d.driver = p_player then return jsonb_build_object('error', 'is-driver'); end if;
  perform 1 from fb_ride where id = p_ride for update;
  select count(*) into taken from fb_ride_seat where ride = p_ride;
  if taken >= d.seats then return jsonb_build_object('error', 'full'); end if;
  delete from fb_ride_seat s using fb_ride r where s.ride = r.id and r.event = d.event and s.player = p_player;
  insert into fb_ride_seat(ride, player) values (p_ride, p_player) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Aufgaben übernehmen / abgeben ----------
-- p_event ODER p_week (Montag). Übernehmen nur, wenn frei; abgeben nur die eigene.

create or replace function fb_task_take(p_code text, p_pin text, p_template text, p_event uuid, p_week date, p_player uuid, p_take boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin); k fb_task;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  if (p_event is null) = (p_week is null) then return jsonb_build_object('error', 'invalid'); end if;
  if not exists (select 1 from fb_player where id = p_player and team = p_code) then return jsonb_build_object('error', 'not-found'); end if;
  if p_event is not null and not exists (select 1 from fb_event where id = p_event and team = p_code) then return jsonb_build_object('error', 'not-found'); end if;
  if p_week is not null and extract(isodow from p_week) <> 1 then return jsonb_build_object('error', 'invalid'); end if;
  if not exists (select 1 from fb_team t, jsonb_array_elements(t.task_templates) x where t.code = p_code and x->>'id' = p_template) then
    return jsonb_build_object('error', 'not-found');
  end if;

  select * into k from fb_task where team = p_code and template = p_template
    and ((p_event is not null and event = p_event) or (p_week is not null and week_start = p_week)) for update;

  if p_take then
    if k.id is not null and k.player is not null and k.player <> p_player then return jsonb_build_object('error', 'taken'); end if;
    if k.id is null then
      insert into fb_task(team, template, player, event, week_start) values (p_code, p_template, p_player, p_event, p_week);
    else
      update fb_task set player = p_player where id = k.id;
    end if;
  else
    if k.id is null or k.player is distinct from p_player then return jsonb_build_object('error', 'not-yours'); end if;
    update fb_task set player = null where id = k.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Admin ----------

create or replace function fb_admin(p_code text, p_pin text, p_action text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  lvl int := fb_level(p_code, p_pin);
  ev jsonb; nid uuid; players uuid[]; n int; idx int; w int; wk date; cand uuid; tries int; last uuid; ok boolean; m record;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  if lvl < 2 then return jsonb_build_object('error', 'admin'); end if;

  if p_action = 'event_save' then
    ev := p;
    if ev->>'kind' not in ('training','spiel','turnier') or ev->>'starts_at' is null then return jsonb_build_object('error','invalid'); end if;
    if coalesce(ev->>'id','') <> '' then
      update fb_event set kind = ev->>'kind', title = left(coalesce(ev->>'title',''),80),
        starts_at = (ev->>'starts_at')::timestamptz, ends_at = nullif(ev->>'ends_at','')::timestamptz,
        location = left(coalesce(ev->>'location',''),120), meet = left(coalesce(ev->>'meet',''),120),
        note = left(coalesce(ev->>'note',''),300), deadline_hours = nullif(ev->>'deadline_hours','')::numeric,
        home = ev->>'kind' <> 'training' and coalesce((ev->>'home')::boolean, false), updated_at = now()
      where id = (ev->>'id')::uuid and team = p_code returning id into nid;
      if ev->>'kind' = 'training' then delete from fb_ride where event = nid; end if;
    else
      insert into fb_event(team, kind, title, starts_at, ends_at, location, meet, note, deadline_hours, home)
      values (p_code, ev->>'kind', left(coalesce(ev->>'title',''),80), (ev->>'starts_at')::timestamptz, nullif(ev->>'ends_at','')::timestamptz,
        left(coalesce(ev->>'location',''),120), left(coalesce(ev->>'meet',''),120), left(coalesce(ev->>'note',''),300),
        nullif(ev->>'deadline_hours','')::numeric, ev->>'kind' <> 'training' and coalesce((ev->>'home')::boolean, false))
      returning id into nid;
    end if;
    return jsonb_build_object('ok', true, 'id', nid);

  elsif p_action = 'event_bulk' then
    if jsonb_array_length(p->'events') > 120 then return jsonb_build_object('error','too-many'); end if;
    for ev in select * from jsonb_array_elements(p->'events') loop
      if ev->>'kind' not in ('training','spiel','turnier') then continue; end if;
      insert into fb_event(team, kind, title, starts_at, ends_at, location, meet, note, deadline_hours, home)
      values (p_code, ev->>'kind', left(coalesce(ev->>'title',''),80), (ev->>'starts_at')::timestamptz, nullif(ev->>'ends_at','')::timestamptz,
        left(coalesce(ev->>'location',''),120), left(coalesce(ev->>'meet',''),120), left(coalesce(ev->>'note',''),300),
        nullif(ev->>'deadline_hours','')::numeric, ev->>'kind' <> 'training' and coalesce((ev->>'home')::boolean, false));
    end loop;
    return jsonb_build_object('ok', true);

  elsif p_action = 'event_cancel' then
    update fb_event set cancelled = coalesce((p->>'cancelled')::boolean, true), updated_at = now() where id = (p->>'id')::uuid and team = p_code;
    return jsonb_build_object('ok', true);

  elsif p_action = 'event_delete' then
    delete from fb_event where id = (p->>'id')::uuid and team = p_code;
    return jsonb_build_object('ok', true);

  elsif p_action = 'player_save' then
    if coalesce(trim(p->>'name'),'') = '' then return jsonb_build_object('error','invalid'); end if;
    if coalesce(p->>'id','') <> '' then
      update fb_player set name = left(trim(p->>'name'),40), active = coalesce((p->>'active')::boolean, active)
      where id = (p->>'id')::uuid and team = p_code;
    else
      insert into fb_player(team, name, sort) values (p_code, left(trim(p->>'name'),40),
        coalesce((select max(sort) + 1 from fb_player where team = p_code), 0));
    end if;
    return jsonb_build_object('ok', true);

  elsif p_action = 'player_delete' then
    delete from fb_player where id = (p->>'id')::uuid and team = p_code;
    return jsonb_build_object('ok', true);

  elsif p_action = 'settings_save' then
    update fb_team set
      name = coalesce(nullif(left(trim(p->>'name'),60),''), name),
      settings = coalesce(p->'settings', settings),
      task_templates = coalesce(p->'taskTemplates', task_templates)
    where code = p_code;
    return jsonb_build_object('ok', true);

  elsif p_action = 'pin_change' then
    if length(coalesce(p->>'pin','')) >= 4 then update fb_team set pin_hash = fb_hash(p_code, p->>'pin') where code = p_code; end if;
    if length(coalesce(p->>'adminPin','')) >= 4 then update fb_team set admin_pin_hash = fb_hash(p_code, p->>'adminPin') where code = p_code; end if;
    return jsonb_build_object('ok', true);

  elsif p_action = 'task_assign' then
    if coalesce(p->>'event','') <> '' then
      insert into fb_task(team, template, player, event) values (p_code, p->>'template', nullif(p->>'player','')::uuid, (p->>'event')::uuid)
      on conflict (template, event) where event is not null do update set player = excluded.player;
    else
      insert into fb_task(team, template, player, week_start) values (p_code, p->>'template', nullif(p->>'player','')::uuid, (p->>'week')::date)
      on conflict (team, template, week_start) where week_start is not null do update set player = excluded.player;
    end if;
    return jsonb_build_object('ok', true);

  elsif p_action = 'rotate' then
    -- Reihum durch den aktiven Kader; überspringt, wer in der Woche bei allen Terminen abgesagt hat.
    -- Bereits eingeteilte Wochen bleiben unverändert.
    players := array(select id from fb_player where team = p_code and active order by sort, name);
    n := coalesce(array_length(players, 1), 0);
    if n = 0 then return jsonb_build_object('error','no-players'); end if;
    select player into last from fb_task where team = p_code and template = p->>'template' and week_start is not null
      and player is not null and week_start < (p->>'from')::date order by week_start desc limit 1;
    idx := coalesce(array_position(players, last), 0);
    for w in 0 .. least(coalesce((p->>'weeks')::int, 4), 26) - 1 loop
      wk := (p->>'from')::date + w * 7;
      -- onlyMissing (automatische Rotation): abgegebene, offene Wochen nicht neu vergeben
      if coalesce((p->>'onlyMissing')::boolean, false)
         and exists (select 1 from fb_task where team = p_code and template = p->>'template' and week_start = wk and player is null) then
        continue;
      end if;
      if exists (select 1 from fb_task where team = p_code and template = p->>'template' and week_start = wk and player is not null) then
        select array_position(players, player) into idx from fb_task where team = p_code and template = p->>'template' and week_start = wk;
        idx := coalesce(idx, 0);
        continue;
      end if;
      cand := null; tries := 0;
      while tries < n loop
        idx := idx % n + 1; tries := tries + 1;
        select (count(*) > 0 and count(*) = count(r.player)) into ok
          from fb_event e left join fb_rsvp r on r.event = e.id and r.player = players[idx] and r.status = 'no'
          where e.team = p_code and not e.cancelled
            and (e.starts_at at time zone 'Europe/Vienna')::date between wk and wk + 6;
        if not ok then cand := players[idx]; exit; end if;
      end loop;
      if cand is null then cand := players[idx]; end if;
      insert into fb_task(team, template, player, week_start) values (p_code, p->>'template', cand, wk)
      on conflict (team, template, week_start) where week_start is not null do update set player = excluded.player;
    end loop;
    return jsonb_build_object('ok', true);

  elsif p_action = 'attendance' then
    -- p = {event, marks: {playerId: true|false|null}, confirmed: bool}
    for m in select key, value from jsonb_each(coalesce(p->'marks','{}')) loop
      if not exists (select 1 from fb_player where id = m.key::uuid and team = p_code) then continue; end if;
      insert into fb_rsvp(event, player, attended) values ((p->>'event')::uuid, m.key::uuid,
        case when jsonb_typeof(m.value) = 'boolean' then (m.value)::text::boolean end)
      on conflict (event, player) do update set attended = excluded.attended;
    end loop;
    update fb_event set attendance_confirmed = coalesce((p->>'confirmed')::boolean, true)
      where id = (p->>'event')::uuid and team = p_code;
    return jsonb_build_object('ok', true);
  end if;

  return jsonb_build_object('error', 'unknown-action');
end $$;

-- ---------- Rechte: nur die Funktionen, nie die Tabellen ----------

revoke all on fb_team, fb_player, fb_event, fb_rsvp, fb_ride, fb_ride_seat, fb_task, fb_fail from anon, authenticated;
revoke all on function fb_hash(text,text), fb_level(text,text), fb_err(int) from public, anon, authenticated;
revoke all on function fb_setup(text,text,text,text), fb_get(text,text),
  fb_rsvp(text,text,uuid,uuid,text,text), fb_ride_offer(text,text,uuid,uuid,int,text),
  fb_ride_join(text,text,uuid,uuid,boolean), fb_task_take(text,text,text,uuid,date,uuid,boolean),
  fb_admin(text,text,text,jsonb) from public;
grant execute on function fb_setup(text,text,text,text), fb_get(text,text),
  fb_rsvp(text,text,uuid,uuid,text,text), fb_ride_offer(text,text,uuid,uuid,int,text),
  fb_ride_join(text,text,uuid,uuid,boolean), fb_task_take(text,text,text,uuid,date,uuid,boolean),
  fb_admin(text,text,text,jsonb) to anon;

-- v1.1: Kantine nur bei Heimspielen (nur bei Teams, wo das noch nicht eingestellt ist)
update fb_team set task_templates = (
  select jsonb_agg(case when x->>'id' = 'kantine' and not (x ? 'when') then x || '{"when":"home"}' else x end)
  from jsonb_array_elements(task_templates) x)
where exists (select 1 from jsonb_array_elements(task_templates) x where x->>'id' = 'kantine' and not (x ? 'when'));
