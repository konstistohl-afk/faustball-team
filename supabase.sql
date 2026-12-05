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

-- v1.5: neue Termin-Art „event“ (Public Viewing, Juxturnier, Weihnachtsfeier …)
alter table fb_event drop constraint if exists fb_event_kind_check;
alter table fb_event add constraint fb_event_kind_check check (kind in ('training','spiel','turnier','event'));

-- v1.4: Trainer (sehen und zu-/absagen, zählen aber nicht mit)
alter table fb_player add column if not exists role text not null default 'player';
do $$ begin
  alter table fb_player add constraint fb_player_role_chk check (role in ('player','trainer'));
exception when duplicate_object then null; end $$;

-- v1.4: Zeit-Vorschläge („früher/später anfangen?“), der Admin bestätigt
create table if not exists fb_proposal (
  id         uuid primary key default gen_random_uuid(),
  event      uuid not null references fb_event(id) on delete cascade,
  player     uuid not null references fb_player(id) on delete cascade,
  new_start  timestamptz not null,
  new_end    timestamptz,
  note       text not null default '',
  status     text not null default 'pending' check (status in ('pending','accepted','rejected','superseded')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists fb_proposal_pending_uq on fb_proposal(event, player) where status = 'pending';
-- v1.4.2: Alle stimmen über einen Vorschlag ab; sind alle einverstanden, gilt die neue Zeit
create table if not exists fb_proposal_vote (
  proposal uuid not null references fb_proposal(id) on delete cascade,
  player   uuid not null references fb_player(id) on delete cascade,
  ok       boolean not null,
  at       timestamptz not null default now(),
  primary key (proposal, player)
);

-- v1.4: Push-Benachrichtigungen
create table if not exists fb_push_sub (
  endpoint   text primary key,
  team       text not null references fb_team(code) on delete cascade,
  player     uuid references fb_player(id) on delete cascade,
  admin      boolean not null default false,
  keys       jsonb not null,
  prefs      jsonb not null default '{"vote":true,"start":true,"news":true}',
  created_at timestamptz not null default now()
);
create table if not exists fb_push_log (
  endpoint text not null, key text not null, at timestamptz not null default now(),
  primary key (endpoint, key)
);
-- Nachrichten-Warteschlange: player gesetzt = an diese Person, to_admins = an Admins, sonst an alle im Team
create table if not exists fb_push_queue (
  id         bigserial primary key,
  team       text not null references fb_team(code) on delete cascade,
  player     uuid,
  to_admins  boolean not null default false,
  title      text not null,
  body       text not null,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
-- v1.4.1: Nachricht an alle außer dieser Person (z. B. dem, der den Vorschlag gemacht hat)
alter table fb_push_queue add column if not exists skip_player uuid;

alter table fb_team      enable row level security;
alter table fb_player    enable row level security;
alter table fb_event     enable row level security;
alter table fb_rsvp      enable row level security;
alter table fb_ride      enable row level security;
alter table fb_ride_seat enable row level security;
alter table fb_task      enable row level security;
alter table fb_fail      enable row level security;
alter table fb_proposal  enable row level security;
alter table fb_proposal_vote enable row level security;
alter table fb_push_sub  enable row level security;
alter table fb_push_log  enable row level security;
alter table fb_push_queue enable row level security;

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

-- „Mo 07.12. 18:30“ in Wiener Zeit
create or replace function fb_fmt(ts timestamptz) returns text language sql stable as $$
  select (array['So','Mo','Di','Mi','Do','Fr','Sa'])[extract(dow from ts at time zone 'Europe/Vienna')::int + 1]
         || ' ' || to_char(ts at time zone 'Europe/Vienna', 'DD.MM. HH24:MI')
$$;
create or replace function fb_label(e fb_event) returns text language sql immutable as $$
  select case when e.kind = 'event' then coalesce(nullif(e.title,''), 'Event')
         else case e.kind when 'training' then 'Training' when 'spiel' then 'Spiel' else 'Turnier' end
              || case when coalesce(e.title,'') <> '' then ' ' || e.title else '' end end
$$;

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
    'tasks', coalesce((select jsonb_agg(to_jsonb(k) - 'team') from fb_task k where k.team = p_code), '[]'),
    'proposals', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from fb_proposal x join fb_event e on e.id = x.event
                           where e.team = p_code and e.starts_at > now() - interval '14 days'), '[]'),
    'proposalVotes', coalesce((select jsonb_agg(jsonb_build_object('proposal', v.proposal, 'player', v.player, 'ok', v.ok))
                           from fb_proposal_vote v join fb_proposal x on x.id = v.proposal join fb_event e on e.id = x.event
                           where e.team = p_code and x.status = 'pending'), '[]')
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
  -- wer absagt, muss bei Zeit-Vorschlägen nicht mehr zustimmen
  perform fb_proposal_check(p_event);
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
  old_start timestamptz; xe fb_event; pr fb_proposal; dt interval;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  if lvl < 2 then return jsonb_build_object('error', 'admin'); end if;

  if p_action = 'event_save' then
    ev := p;
    if ev->>'kind' not in ('training','spiel','turnier','event') or ev->>'starts_at' is null then return jsonb_build_object('error','invalid'); end if;
    if coalesce(ev->>'id','') <> '' then
      select starts_at into old_start from fb_event where id = (ev->>'id')::uuid and team = p_code;
      update fb_event set kind = ev->>'kind', title = left(coalesce(ev->>'title',''),80),
        starts_at = (ev->>'starts_at')::timestamptz, ends_at = nullif(ev->>'ends_at','')::timestamptz,
        location = left(coalesce(ev->>'location',''),120), meet = left(coalesce(ev->>'meet',''),120),
        note = left(coalesce(ev->>'note',''),300), deadline_hours = nullif(ev->>'deadline_hours','')::numeric,
        home = ev->>'kind' in ('spiel','turnier') and coalesce((ev->>'home')::boolean, false), updated_at = now()
      where id = (ev->>'id')::uuid and team = p_code returning id into nid;
      if ev->>'kind' = 'training' then delete from fb_ride where event = nid; end if;
      if nid is not null and old_start is distinct from (ev->>'starts_at')::timestamptz and (ev->>'starts_at')::timestamptz > now() then
        select * into xe from fb_event where id = nid;
        if not xe.cancelled then
          insert into fb_push_queue(team, title, body) values (p_code, 'Termin geändert',
            fb_label(xe) || ': jetzt ' || fb_fmt(xe.starts_at) || ' (vorher ' || fb_fmt(old_start) || ')');
        end if;
      end if;
    else
      insert into fb_event(team, kind, title, starts_at, ends_at, location, meet, note, deadline_hours, home)
      values (p_code, ev->>'kind', left(coalesce(ev->>'title',''),80), (ev->>'starts_at')::timestamptz, nullif(ev->>'ends_at','')::timestamptz,
        left(coalesce(ev->>'location',''),120), left(coalesce(ev->>'meet',''),120), left(coalesce(ev->>'note',''),300),
        nullif(ev->>'deadline_hours','')::numeric, ev->>'kind' in ('spiel','turnier') and coalesce((ev->>'home')::boolean, false))
      returning id into nid;
    end if;
    return jsonb_build_object('ok', true, 'id', nid);

  elsif p_action = 'event_bulk' then
    if jsonb_array_length(p->'events') > 120 then return jsonb_build_object('error','too-many'); end if;
    for ev in select * from jsonb_array_elements(p->'events') loop
      if ev->>'kind' not in ('training','spiel','turnier','event') then continue; end if;
      insert into fb_event(team, kind, title, starts_at, ends_at, location, meet, note, deadline_hours, home)
      values (p_code, ev->>'kind', left(coalesce(ev->>'title',''),80), (ev->>'starts_at')::timestamptz, nullif(ev->>'ends_at','')::timestamptz,
        left(coalesce(ev->>'location',''),120), left(coalesce(ev->>'meet',''),120), left(coalesce(ev->>'note',''),300),
        nullif(ev->>'deadline_hours','')::numeric, ev->>'kind' in ('spiel','turnier') and coalesce((ev->>'home')::boolean, false));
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
      update fb_player set name = left(trim(p->>'name'),40), active = coalesce((p->>'active')::boolean, active),
        role = case when p->>'role' in ('player','trainer') then p->>'role' else role end
      where id = (p->>'id')::uuid and team = p_code;
    else
      insert into fb_player(team, name, sort, role) values (p_code, left(trim(p->>'name'),40),
        coalesce((select max(sort) + 1 from fb_player where team = p_code), 0),
        case when p->>'role' = 'trainer' then 'trainer' else 'player' end);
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
    -- Einteilungen gelöschter Aufgaben mit entfernen
    if p ? 'taskTemplates' then
      delete from fb_task where team = p_code
        and template not in (select x->>'id' from jsonb_array_elements(p->'taskTemplates') x);
    end if;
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
    players := array(select id from fb_player where team = p_code and active and role = 'player' order by sort, name);
    n := coalesce(array_length(players, 1), 0);
    if n = 0 then return jsonb_build_object('error','no-players'); end if;
    -- replan (z. B. nach Kader-Änderung): ab „from“ alles neu verteilen
    if coalesce((p->>'replan')::boolean, false) then
      delete from fb_task where team = p_code and template = p->>'template' and week_start >= (p->>'from')::date;
    end if;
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

  elsif p_action = 'proposal_decide' then
    -- p = {id, accept}
    select x.* into pr from fb_proposal x join fb_event ev2 on ev2.id = x.event
      where x.id = (p->>'id')::uuid and ev2.team = p_code and x.status = 'pending';
    if pr.id is null then return jsonb_build_object('error','not-found'); end if;
    select * into xe from fb_event where id = pr.event;
    if coalesce((p->>'accept')::boolean, false) then
      perform fb_proposal_apply(pr.id, 'vom Trainer bestätigt');
    else
      update fb_proposal set status = 'rejected', decided_at = now() where id = pr.id;
      insert into fb_push_queue(team, title, body) values (p_code, 'Zeit-Vorschlag abgelehnt',
        coalesce((select name from fb_player where id = pr.player), '?') || 's Vorschlag (' || to_char(pr.new_start at time zone 'Europe/Vienna', 'HH24:MI')
        || ') wurde abgelehnt. ' || fb_label(xe) || ' bleibt um ' || to_char(xe.starts_at at time zone 'Europe/Vienna', 'HH24:MI') || '.');
    end if;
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

-- ---------- Zeit-Vorschläge: übernehmen + „alle einverstanden?“ ----------

-- Neue Uhrzeit übernehmen (Admin „für alle“ oder automatisch, wenn alle zugestimmt haben)
create or replace function fb_proposal_apply(p_id uuid, p_why text) returns void
language plpgsql security definer set search_path = public as $$
declare pr fb_proposal; xe fb_event;
begin
  select * into pr from fb_proposal where id = p_id and status = 'pending';
  if pr.id is null then return; end if;
  select * into xe from fb_event where id = pr.event;
  update fb_event set starts_at = pr.new_start,
    ends_at = coalesce(pr.new_end, xe.ends_at + (pr.new_start - xe.starts_at)), updated_at = now() where id = xe.id;
  update fb_proposal set status = 'accepted', decided_at = now() where id = pr.id;
  update fb_proposal set status = 'superseded', decided_at = now() where event = xe.id and status = 'pending';
  insert into fb_push_queue(team, title, body) values (xe.team, 'Neue Uhrzeit',
    fb_label(xe) || ': jetzt ' || fb_fmt(pr.new_start) || ' statt ' || fb_fmt(xe.starts_at) || ' (' || p_why || ')');
end $$;

-- Zustimmen müssen alle aktiven Teammitglieder (auch Trainer), die für den Termin nicht abgesagt haben.
-- Wer den Vorschlag gemacht hat, ist automatisch einverstanden. Gibt true zurück, wenn ein Vorschlag angenommen wurde.
create or replace function fb_proposal_check(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare x record; need int; yes int;
begin
  for x in select pr.id, pr.player, e.team from fb_proposal pr join fb_event e on e.id = pr.event
           where pr.event = p_event and pr.status = 'pending' and e.starts_at > now() and not e.cancelled
           order by pr.created_at loop
    select count(*), count(*) filter (where v.ok) into need, yes
    from fb_player pl
    left join fb_proposal_vote v on v.proposal = x.id and v.player = pl.id
    where pl.team = x.team and pl.active and pl.id <> x.player
      and not exists (select 1 from fb_rsvp r where r.event = p_event and r.player = pl.id and r.status = 'no');
    if need > 0 and yes = need then
      perform fb_proposal_apply(x.id, 'alle einverstanden');
      return true;
    end if;
  end loop;
  return false;
end $$;

-- Abstimmen: p_ok true = passt mir, false = passt nicht, null = Stimme zurücknehmen
create or replace function fb_proposal_vote(p_code text, p_pin text, p_proposal uuid, p_player uuid, p_ok boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin); pr fb_proposal; ev_start timestamptz;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  select x.* into pr from fb_proposal x join fb_event e on e.id = x.event where x.id = p_proposal and e.team = p_code;
  if pr.id is null or not exists (select 1 from fb_player where id = p_player and team = p_code) then
    return jsonb_build_object('error', 'not-found');
  end if;
  if pr.status <> 'pending' then return jsonb_build_object('error', 'decided'); end if;
  select starts_at into ev_start from fb_event where id = pr.event;
  if ev_start < now() then return jsonb_build_object('error', 'past'); end if;
  if pr.player = p_player then return jsonb_build_object('error', 'invalid'); end if;
  if p_ok is null then
    delete from fb_proposal_vote where proposal = p_proposal and player = p_player;
  else
    insert into fb_proposal_vote(proposal, player, ok) values (p_proposal, p_player, p_ok)
    on conflict (proposal, player) do update set ok = excluded.ok, at = now();
  end if;
  return jsonb_build_object('ok', true, 'accepted', fb_proposal_check(pr.event));
end $$;

-- ---------- Zeit-Vorschlag (Spieler) ----------
-- p_start null = eigenen offenen Vorschlag zurückziehen

create or replace function fb_propose(p_code text, p_pin text, p_event uuid, p_player uuid, p_start timestamptz, p_end timestamptz, p_note text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin); e fb_event; who text;
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  select * into e from fb_event where id = p_event and team = p_code;
  select name into who from fb_player where id = p_player and team = p_code;
  if e.id is null or who is null then return jsonb_build_object('error', 'not-found'); end if;
  delete from fb_proposal where event = p_event and player = p_player and status = 'pending';
  if p_start is null then return jsonb_build_object('ok', true); end if;
  if e.cancelled then return jsonb_build_object('error', 'cancelled'); end if;
  if e.starts_at < now() or p_start < now() then return jsonb_build_object('error', 'past'); end if;
  if p_end is not null and p_end <= p_start then return jsonb_build_object('error', 'invalid'); end if;
  if abs(extract(epoch from p_start - e.starts_at)) > 86400 then return jsonb_build_object('error', 'invalid'); end if;
  insert into fb_proposal(event, player, new_start, new_end, note) values (p_event, p_player, p_start, p_end, left(coalesce(p_note,''), 120));
  -- an alle im Team (außer dem Vorschlagenden), der Admin entscheidet in der App
  insert into fb_push_queue(team, skip_player, title, body) values (p_code, p_player, 'Zeit-Vorschlag von ' || who,
    fb_label(e) || ' ' || fb_fmt(e.starts_at) || ': lieber ' || to_char(p_start at time zone 'Europe/Vienna', 'HH24:MI')
    || case when coalesce(p_note,'') <> '' then ' – ' || left(p_note, 80) else '' end || '. Stimm in der App ab.');
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Push: an-/abmelden ----------

create or replace function fb_push_subscribe(p_code text, p_pin text, p_player uuid, p_sub jsonb, p_prefs jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin);
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  if coalesce(p_sub->>'endpoint','') !~ '^https://' or p_sub->'keys'->>'p256dh' is null or p_sub->'keys'->>'auth' is null then
    return jsonb_build_object('error', 'invalid');
  end if;
  if p_player is not null and not exists (select 1 from fb_player where id = p_player and team = p_code) then
    return jsonb_build_object('error', 'not-found');
  end if;
  insert into fb_push_sub(endpoint, team, player, admin, keys, prefs)
  values (p_sub->>'endpoint', p_code, p_player, lvl = 2,
          jsonb_build_object('p256dh', p_sub->'keys'->>'p256dh', 'auth', p_sub->'keys'->>'auth'),
          coalesce(p_prefs, '{"vote":true,"start":true,"news":true}'))
  on conflict (endpoint) do update set team = excluded.team, player = excluded.player, admin = excluded.admin,
    keys = excluded.keys, prefs = excluded.prefs;
  return jsonb_build_object('ok', true);
end $$;

create or replace function fb_push_unsubscribe(p_code text, p_pin text, p_endpoint text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare lvl int := fb_level(p_code, p_pin);
begin
  if lvl <= 0 then return fb_err(lvl); end if;
  delete from fb_push_sub where endpoint = p_endpoint and team = p_code;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Push: was ist fällig? (nur für die Edge Function „fb-push“, service_role) ----------
-- Liefert Nachrichten [{endpoint, keys, title, body, tag}] und merkt sie sich, damit nichts doppelt kommt.

create or replace function fb_push_due() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare res jsonb := '[]'; r record;
begin
  -- nur ein Lauf gleichzeitig (Sofort-Versand + 10-Minuten-Lauf), sonst käme eine Nachricht doppelt
  perform pg_advisory_xact_lock(424242);
  -- 1) Warteschlange (Vorschläge, Zeitänderungen …)
  for r in
    select q.id, q.title, q.body, s.endpoint, s.keys from fb_push_queue q
    join fb_push_sub s on s.team = q.team
     and ((q.player is not null and s.player = q.player)
       or (q.player is null and q.to_admins and s.admin)
       or (q.player is null and not q.to_admins))
     and (q.skip_player is null or s.player is distinct from q.skip_player)
     and coalesce((s.prefs->>'news')::boolean, true)
    where q.sent_at is null and q.created_at > now() - interval '1 day'
  loop
    res := res || jsonb_build_object('endpoint', r.endpoint, 'keys', r.keys, 'title', r.title, 'body', r.body, 'tag', 'q' || r.id);
  end loop;
  update fb_push_queue set sent_at = now() where sent_at is null;
  delete from fb_push_queue where created_at < now() - interval '7 days';

  -- 2) Abstimm-Erinnerung: Frist endet bald, noch keine Antwort
  for r in
    select s.endpoint, s.keys, e.id, fb_label(e) as label, e.starts_at,
           e.starts_at - make_interval(secs => coalesce(e.deadline_hours, (t.settings->'deadlines'->>e.kind)::numeric, 0) * 3600) as dl,
           coalesce((t.settings->>'remindVoteHours')::numeric, 12) as vh
    from fb_event e
    join fb_team t on t.code = e.team
    join fb_push_sub s on s.team = e.team and s.player is not null and coalesce((s.prefs->>'vote')::boolean, true)
    join fb_player p on p.id = s.player and p.active
    where not e.cancelled and e.starts_at > now() and e.starts_at < now() + interval '15 days'
      and not exists (select 1 from fb_rsvp r2 where r2.event = e.id and r2.player = s.player and r2.status is not null)
      and not exists (select 1 from fb_push_log l where l.endpoint = s.endpoint and l.key = 'vote:' || e.id)
  loop
    if r.dl > now() and r.dl <= now() + make_interval(secs => r.vh * 3600) then
      res := res || jsonb_build_object('endpoint', r.endpoint, 'keys', r.keys, 'tag', 'vote:' || r.id,
        'title', 'Noch abstimmen: ' || r.label,
        'body', fb_fmt(r.starts_at) || ' – bitte zu- oder absagen. Frist bis ' || fb_fmt(r.dl) || '.');
      insert into fb_push_log(endpoint, key) values (r.endpoint, 'vote:' || r.id) on conflict do nothing;
    end if;
  end loop;

  -- 3) Termin-Erinnerung: kurz vor Beginn, an alle, die nicht abgesagt haben
  for r in
    select s.endpoint, s.keys, e.id, fb_label(e) as label, e.starts_at, e.location, e.meet,
           coalesce((t.settings->>'remindStartHours')::numeric, 3) as hrs
    from fb_event e
    join fb_team t on t.code = e.team
    join fb_push_sub s on s.team = e.team and s.player is not null and coalesce((s.prefs->>'start')::boolean, true)
    join fb_player p on p.id = s.player and p.active
    where not e.cancelled and e.starts_at > now() and e.starts_at < now() + interval '2 days'
      and not exists (select 1 from fb_rsvp r2 where r2.event = e.id and r2.player = s.player and r2.status = 'no')
      and not exists (select 1 from fb_push_log l where l.endpoint = s.endpoint and l.key = 'start:' || e.id)
  loop
    if r.starts_at <= now() + make_interval(secs => r.hrs * 3600) then
      res := res || jsonb_build_object('endpoint', r.endpoint, 'keys', r.keys, 'tag', 'start:' || r.id,
        'title', r.label || ' um ' || to_char(r.starts_at at time zone 'Europe/Vienna', 'HH24:MI'),
        'body', fb_fmt(r.starts_at)
          || case when coalesce(r.location,'') <> '' then ' · ' || r.location else '' end
          || case when coalesce(r.meet,'') <> '' then ' · Treffpunkt ' || r.meet else '' end);
      insert into fb_push_log(endpoint, key) values (r.endpoint, 'start:' || r.id) on conflict do nothing;
    end if;
  end loop;
  delete from fb_push_log where at < now() - interval '60 days';
  return res;
end $$;

create or replace function fb_push_gone(p_endpoints text[]) returns void
language sql security definer set search_path = public as $$
  delete from fb_push_sub where endpoint = any(p_endpoints)
$$;

-- ---------- Rechte: nur die Funktionen, nie die Tabellen ----------

revoke all on fb_team, fb_player, fb_event, fb_rsvp, fb_ride, fb_ride_seat, fb_task, fb_fail,
  fb_proposal, fb_proposal_vote, fb_push_sub, fb_push_log, fb_push_queue from anon, authenticated;
revoke all on function fb_hash(text,text), fb_level(text,text), fb_err(int), fb_fmt(timestamptz), fb_label(fb_event),
  fb_push_due(), fb_push_gone(text[]), fb_proposal_apply(uuid,text), fb_proposal_check(uuid) from public, anon, authenticated;
grant execute on function fb_push_due(), fb_push_gone(text[]) to service_role;
revoke all on function fb_setup(text,text,text,text), fb_get(text,text),
  fb_rsvp(text,text,uuid,uuid,text,text), fb_ride_offer(text,text,uuid,uuid,int,text),
  fb_ride_join(text,text,uuid,uuid,boolean), fb_task_take(text,text,text,uuid,date,uuid,boolean),
  fb_admin(text,text,text,jsonb), fb_propose(text,text,uuid,uuid,timestamptz,timestamptz,text),
  fb_push_subscribe(text,text,uuid,jsonb,jsonb), fb_push_unsubscribe(text,text,text),
  fb_proposal_vote(text,text,uuid,uuid,boolean) from public;
grant execute on function fb_setup(text,text,text,text), fb_get(text,text),
  fb_rsvp(text,text,uuid,uuid,text,text), fb_ride_offer(text,text,uuid,uuid,int,text),
  fb_ride_join(text,text,uuid,uuid,boolean), fb_task_take(text,text,text,uuid,date,uuid,boolean),
  fb_admin(text,text,text,jsonb), fb_propose(text,text,uuid,uuid,timestamptz,timestamptz,text),
  fb_push_subscribe(text,text,uuid,jsonb,jsonb), fb_push_unsubscribe(text,text,text),
  fb_proposal_vote(text,text,uuid,uuid,boolean) to anon;

-- v1.1: Kantine nur bei Heimspielen (nur bei Teams, wo das noch nicht eingestellt ist)
update fb_team set task_templates = (
  select jsonb_agg(case when x->>'id' = 'kantine' and not (x ? 'when') then x || '{"when":"home"}' else x end)
  from jsonb_array_elements(task_templates) x)
where exists (select 1 from jsonb_array_elements(task_templates) x where x->>'id' = 'kantine' and not (x ? 'when'));

-- v1.5: Einteilungen von Aufgaben aufräumen, die es nicht mehr gibt
delete from fb_task k using fb_team t
where k.team = t.code and k.template not in (select x->>'id' from jsonb_array_elements(t.task_templates) x);
