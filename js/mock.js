// Demo-Backend: bildet supabase.sql im Browser nach (localStorage), damit sich die App
// ohne Supabase vollständig ausprobieren lässt. Team-Code „demo“, Spieler-PIN 1234, Admin-PIN 9999.
import { weekStart, addDays, ymd, viennaDate } from './dates.js';

const KEY = 'fbteam-demo-db';
const uid = () => crypto.randomUUID();
const now = () => new Date();

function seed() {
  const names = ['Konsti', 'Max', 'Lukas', 'Felix', 'Jakob', 'Tobias', 'Simon', 'David', 'Florian', 'Paul'];
  const players = names.map((name, i) => ({ id: uid(), name, active: true, sort: i, role: 'player', created_at: now().toISOString() }));
  const trainers = ['Hans', 'Maria'].map((name, i) => ({ id: uid(), name, active: true, sort: 100 + i, role: 'trainer', created_at: now().toISOString() }));
  const events = []; const rsvps = []; const tasks = [];
  const at = (days, h, m = 0) => viennaDate(addDays(ymd(new Date()), days), `${h}:${m}`);
  const add = (kind, start, durH, extra = {}) => {
    const e = { id: uid(), kind, title: '', starts_at: start.toISOString(), ends_at: new Date(start.getTime() + durH * 3600e3).toISOString(),
      location: kind === 'training' ? 'Turnhalle Drösing' : '', meet: '', note: '', deadline_hours: null, cancelled: false, home: false,
      attendance_confirmed: false, updated_at: now().toISOString(), ...extra };
    events.push(e); return e;
  };
  // Vergangene Trainings (Di + Do) über 8 Wochen mit unterschiedlicher Trainingsmoral
  const keen = [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5, 0.4, 0.3];
  const reasons = ['Arbeit', 'krank', 'Uni', 'Urlaub', ''];
  let rnd = 7;
  const rand = () => { rnd = (rnd * 9301 + 49297) % 233280; return rnd / 233280; };
  for (let w = 8; w >= 1; w--) {
    for (const off of [-1, 1]) {
      const day = -w * 7 + off;
      const start = at(day, 18, 30);
      if (start > now()) continue;
      const e = add('training', start, 1.5, { attendance_confirmed: w > 2 });
      players.forEach((p, i) => {
        const r = rand();
        if (r < keen[i]) rsvps.push({ event: e.id, player: p.id, status: 'yes', reason: '', attended: rand() < 0.08 ? false : null, updated_at: e.starts_at });
        else if (r < keen[i] + 0.15) rsvps.push({ event: e.id, player: p.id, status: 'no', reason: reasons[Math.floor(rand() * reasons.length)], attended: null, updated_at: e.starts_at });
      });
    }
  }
  add('spiel', at(-10, 14), 4, { title: 'Meisterschaft vs. Union Leopoldsdorf', location: 'Leopoldsdorf', meet: '12:45 Parkplatz Turnhalle' });
  const past = events[events.length - 1];
  players.slice(0, 7).forEach((p) => rsvps.push({ event: past.id, player: p.id, status: 'yes', reason: '', attended: null, updated_at: past.starts_at }));

  // Kommende Termine
  const soon = new Date(Date.now() + 60 * 60e3); soon.setSeconds(0, 0);
  const t1 = add('training', soon, 1.5, { note: 'Fängt in 1 h an: Frist (3 h) ist schon abgelaufen' });
  const t2 = add('training', at(2, 18, 30), 1.5);
  const t3 = add('training', at(4, 18, 30), 1.5);
  const g1 = add('spiel', at(6, 14, 0), 4, { title: '2. Landesliga vs. ASKÖ Laa', location: 'Sportplatz Drösing', meet: '13:15 am Platz', home: true });
  add('event', at(9, 20, 0), 3, { title: 'Public Viewing Champions League', location: 'Vereinsheim', note: 'Jeder bringt was zum Knabbern mit' });
  const g2 = add('turnier', at(13, 9, 0), 8, { title: 'Hallenturnier Wolkersdorf', location: 'Sporthalle Wolkersdorf', meet: '7:45 Parkplatz Turnhalle', note: 'Jause mitnehmen' });
  [t1, t2].forEach((e) => players.forEach((p, i) => {
    if (i < 6) rsvps.push({ event: e.id, player: p.id, status: 'yes', reason: '', attended: null, updated_at: now().toISOString() });
    else if (i === 6) rsvps.push({ event: e.id, player: p.id, status: 'no', reason: 'Arbeit', attended: null, updated_at: now().toISOString() });
  }));
  players.slice(1, 4).forEach((p) => rsvps.push({ event: g1.id, player: p.id, status: 'yes', reason: '', attended: null, updated_at: now().toISOString() }));
  rsvps.push({ event: g1.id, player: players[5].id, status: 'no', reason: 'Urlaub', attended: null, updated_at: now().toISOString() });
  rsvps.push({ event: t2.id, player: trainers[0].id, status: 'yes', reason: '', attended: null, updated_at: now().toISOString() });
  rsvps.push({ event: t2.id, player: trainers[1].id, status: 'no', reason: 'Arbeit', attended: null, updated_at: now().toISOString() });
  const later = new Date(t2.starts_at); later.setMinutes(later.getMinutes() + 30);
  const proposals = [{ id: uid(), event: t2.id, player: players[7].id, new_start: later.toISOString(), new_end: null,
    note: 'Bus kommt erst 18:45', status: 'pending', created_at: now().toISOString(), decided_at: null }];
  const votes = [1, 2, 3].map((i) => ({ proposal: proposals[0].id, player: players[i].id, ok: true }))
    .concat([{ proposal: proposals[0].id, player: players[4].id, ok: false }]);

  const rides = [{ id: uid(), event: g1.id, driver: players[1].id, seats: 3, from_text: 'Drösing Hauptplatz' }];
  const seats = [{ ride: rides[0].id, player: players[2].id }];

  const ws = weekStart();
  tasks.push({ id: uid(), template: 'dressen', player: players[3].id, event: null, week_start: addDays(ws, -7) });
  tasks.push({ id: uid(), template: 'dressen', player: players[4].id, event: null, week_start: ws });
  tasks.push({ id: uid(), template: 'baelle', player: players[1].id, event: g1.id, week_start: null });
  void t3; void g2;

  return {
    team: {
      code: 'demo', name: 'ÖTB Drösing', pin: '1234', adminPin: '9999',
      settings: { deadlines: { training: 3, spiel: 24, turnier: 48 }, seasonStart: ymd(new Date(Date.now() - 70 * 864e5)), contact: 'Konsti', minPlayers: 5 },
      taskTemplates: [
        { id: 'baelle', name: 'Bälle mitbringen', scope: 'event', rotation: false },
        { id: 'dressen', name: 'Dressen waschen', scope: 'week', rotation: true },
        { id: 'kantine', name: 'Kantine', scope: 'event', rotation: false, when: 'home' },
        { id: 'halle', name: 'Halle aufsperren', scope: 'week', rotation: false },
      ],
    },
    players: [...players, ...trainers], events, rsvps, rides, seats, tasks, proposals, votes,
  };
}

let db = null;
function load() {
  if (db) return db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
  if (!db) { db = seed(); save(); }
  db.proposals ||= []; db.votes ||= [];
  db.players.forEach((p) => { p.role ||= 'player'; });
  return db;
}
function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
export function reset() { localStorage.removeItem(KEY); db = null; }

function level(code, pin) {
  const t = load().team;
  if (code !== t.code) return 0;
  if (pin === t.adminPin) return 2;
  if (pin === t.pin) return 1;
  return 0;
}
const err = (e) => ({ error: e });
const ok = (x = {}) => ({ ok: true, ...x });
const player = (id) => db.players.find((p) => p.id === id);
const event = (id) => db.events.find((e) => e.id === id);

// Zeit-Vorschlag übernehmen
function applyProposal(x) {
  const e = event(x.event);
  const shift = new Date(x.new_start) - new Date(e.starts_at);
  e.ends_at = x.new_end || (e.ends_at ? new Date(new Date(e.ends_at).getTime() + shift).toISOString() : null);
  e.starts_at = x.new_start; e.updated_at = now().toISOString();
  x.status = 'accepted'; x.decided_at = now().toISOString();
  db.proposals.forEach((y) => { if (y.event === e.id && y.status === 'pending') { y.status = 'superseded'; y.decided_at = x.decided_at; } });
}
// Alle aktiven (auch Trainer), die nicht abgesagt haben, außer dem Vorschlagenden, müssen zustimmen
function checkProposals(eventId) {
  const e = event(eventId);
  if (!e || e.cancelled || new Date(e.starts_at) <= now()) return false;
  for (const x of db.proposals.filter((y) => y.event === eventId && y.status === 'pending').sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const need = db.players.filter((p) => p.active && p.id !== x.player
      && !db.rsvps.some((r) => r.event === eventId && r.player === p.id && r.status === 'no'));
    if (need.length && need.every((p) => db.votes.some((v) => v.proposal === x.id && v.player === p.id && v.ok))) { applyProposal(x); return true; }
  }
  return false;
}

const fns = {
  fb_setup() { return err('exists'); },

  fb_get({ p_code, p_pin }) {
    const lvl = level(p_code, p_pin);
    if (!lvl) return err('pin');
    const { team } = db;
    return {
      admin: lvl === 2, now: now().toISOString(),
      team: { name: team.name, settings: team.settings, taskTemplates: team.taskTemplates },
      players: [...db.players].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)),
      events: [...db.events].sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      rsvps: db.rsvps, rides: db.rides, seats: db.seats, tasks: db.tasks,
      proposalVotes: db.votes.filter((v) => db.proposals.some((x) => x.id === v.proposal && x.status === 'pending')),
      proposals: db.proposals.filter((x) => { const e = event(x.event); return e && new Date(e.starts_at) > new Date(Date.now() - 14 * 864e5); }),
    };
  },

  fb_rsvp({ p_code, p_pin, p_event, p_player, p_status, p_reason }) {
    const lvl = level(p_code, p_pin); if (!lvl) return err('pin');
    const e = event(p_event); if (!e || !player(p_player)) return err('not-found');
    if (lvl < 2) {
      if (e.cancelled) return err('cancelled');
      const h = e.deadline_hours ?? db.team.settings.deadlines[e.kind] ?? 0;
      if (now() > new Date(new Date(e.starts_at).getTime() - h * 3600e3)) return err('deadline');
    }
    let r = db.rsvps.find((x) => x.event === p_event && x.player === p_player);
    if (p_status === null) {
      if (r) { if (r.attended === null) db.rsvps = db.rsvps.filter((x) => x !== r); else { r.status = null; r.reason = ''; } }
    } else {
      if (!['yes', 'no', 'maybe'].includes(p_status)) return err('invalid');
      if (!r) { r = { event: p_event, player: p_player, attended: null }; db.rsvps.push(r); }
      r.status = p_status; r.reason = p_status === 'no' ? String(p_reason || '').slice(0, 80) : ''; r.updated_at = now().toISOString();
    }
    if (p_status === 'no') {
      const mine = db.rides.filter((d) => d.event === p_event && d.driver === p_player).map((d) => d.id);
      db.rides = db.rides.filter((d) => !mine.includes(d.id));
      const evRides = db.rides.filter((d) => d.event === p_event).map((d) => d.id);
      db.seats = db.seats.filter((s) => !mine.includes(s.ride) && !(evRides.includes(s.ride) && s.player === p_player));
    }
    checkProposals(p_event);
    save(); return ok();
  },

  fb_ride_offer({ p_code, p_pin, p_event, p_driver, p_seats, p_from }) {
    if (!level(p_code, p_pin)) return err('pin');
    const e = event(p_event); if (!e || !player(p_driver)) return err('not-found');
    if (e.kind === 'training') return err('no-rides-training');
    let d = db.rides.find((x) => x.event === p_event && x.driver === p_driver);
    if (!p_seats || p_seats <= 0) {
      if (d) { db.rides = db.rides.filter((x) => x !== d); db.seats = db.seats.filter((s) => s.ride !== d.id); }
      save(); return ok();
    }
    if (d && db.seats.filter((s) => s.ride === d.id).length > p_seats) return err('seats-taken');
    if (!d) { d = { id: uid(), event: p_event, driver: p_driver }; db.rides.push(d); }
    d.seats = Math.min(8, p_seats); d.from_text = String(p_from || '').slice(0, 80);
    const evRides = db.rides.filter((x) => x.event === p_event).map((x) => x.id);
    db.seats = db.seats.filter((s) => !(evRides.includes(s.ride) && s.player === p_driver));
    save(); return ok();
  },

  fb_ride_join({ p_code, p_pin, p_ride, p_player, p_join }) {
    if (!level(p_code, p_pin)) return err('pin');
    const d = db.rides.find((x) => x.id === p_ride); if (!d || !player(p_player)) return err('not-found');
    if (!p_join) { db.seats = db.seats.filter((s) => !(s.ride === p_ride && s.player === p_player)); save(); return ok(); }
    if (d.driver === p_player) return err('is-driver');
    if (db.seats.filter((s) => s.ride === p_ride).length >= d.seats) return err('full');
    const evRides = db.rides.filter((x) => x.event === d.event).map((x) => x.id);
    db.seats = db.seats.filter((s) => !(evRides.includes(s.ride) && s.player === p_player));
    db.seats.push({ ride: p_ride, player: p_player });
    save(); return ok();
  },

  fb_task_take({ p_code, p_pin, p_template, p_event, p_week, p_player, p_take }) {
    if (!level(p_code, p_pin)) return err('pin');
    if (!p_event === !p_week) return err('invalid');
    if (!player(p_player) || !db.team.taskTemplates.some((t) => t.id === p_template)) return err('not-found');
    let k = db.tasks.find((x) => x.template === p_template && (p_event ? x.event === p_event : x.week_start === p_week));
    if (p_take) {
      if (k && k.player && k.player !== p_player) return err('taken');
      if (!k) { k = { id: uid(), template: p_template, event: p_event || null, week_start: p_week || null }; db.tasks.push(k); }
      k.player = p_player;
    } else {
      if (!k || k.player !== p_player) return err('not-yours');
      k.player = null;
    }
    save(); return ok();
  },

  fb_propose({ p_code, p_pin, p_event, p_player, p_start, p_end, p_note }) {
    if (!level(p_code, p_pin)) return err('pin');
    const e = event(p_event); if (!e || !player(p_player)) return err('not-found');
    db.proposals = db.proposals.filter((x) => !(x.event === p_event && x.player === p_player && x.status === 'pending'));
    if (!p_start) { save(); return ok(); }
    if (e.cancelled) return err('cancelled');
    const s = new Date(p_start);
    if (new Date(e.starts_at) < now() || s < now()) return err('past');
    if (p_end && new Date(p_end) <= s) return err('invalid');
    if (Math.abs(s - new Date(e.starts_at)) > 864e5) return err('invalid');
    db.proposals.push({ id: uid(), event: p_event, player: p_player, new_start: s.toISOString(), new_end: p_end ? new Date(p_end).toISOString() : null,
      note: String(p_note || '').slice(0, 120), status: 'pending', created_at: now().toISOString(), decided_at: null });
    save(); return ok();
  },

  fb_proposal_vote({ p_code, p_pin, p_proposal, p_player, p_ok }) {
    if (!level(p_code, p_pin)) return err('pin');
    const x = db.proposals.find((y) => y.id === p_proposal); if (!x || !player(p_player)) return err('not-found');
    if (x.status !== 'pending') return err('decided');
    if (new Date(event(x.event).starts_at) < now()) return err('past');
    if (x.player === p_player) return err('invalid');
    db.votes = db.votes.filter((v) => !(v.proposal === p_proposal && v.player === p_player));
    if (p_ok !== null && p_ok !== undefined) db.votes.push({ proposal: p_proposal, player: p_player, ok: !!p_ok });
    const accepted = checkProposals(x.event);
    save(); return ok({ accepted });
  },

  fb_push_subscribe() { return err('demo'); },
  fb_push_unsubscribe() { return ok(); },

  fb_admin({ p_code, p_pin, p_action, p }) {
    const lvl = level(p_code, p_pin); if (!lvl) return err('pin'); if (lvl < 2) return err('admin');
    const t = db.team;
    const evFields = (src) => ({
      kind: src.kind, title: (src.title || '').slice(0, 80), starts_at: new Date(src.starts_at).toISOString(),
      ends_at: src.ends_at ? new Date(src.ends_at).toISOString() : null, location: src.location || '', meet: src.meet || '',
      note: src.note || '', home: (src.kind === 'spiel' || src.kind === 'turnier') && !!src.home, deadline_hours: src.deadline_hours === '' || src.deadline_hours == null ? null : Number(src.deadline_hours),
      updated_at: now().toISOString(),
    });
    switch (p_action) {
      case 'event_save': {
        if (p.id) {
          const e = event(p.id); if (!e) return err('not-found');
          Object.assign(e, evFields(p));
          if (e.kind === 'training') { const ids = db.rides.filter((d) => d.event === e.id).map((d) => d.id); db.rides = db.rides.filter((d) => d.event !== e.id); db.seats = db.seats.filter((s) => !ids.includes(s.ride)); }
          save(); return ok({ id: e.id });
        }
        const e = { id: uid(), cancelled: false, attendance_confirmed: false, ...evFields(p) };
        db.events.push(e); save(); return ok({ id: e.id });
      }
      case 'event_bulk':
        for (const x of p.events) db.events.push({ id: uid(), cancelled: false, attendance_confirmed: false, ...evFields(x) });
        save(); return ok();
      case 'event_cancel': { const e = event(p.id); if (e) { e.cancelled = p.cancelled !== false; e.updated_at = now().toISOString(); } save(); return ok(); }
      case 'event_delete':
        db.events = db.events.filter((e) => e.id !== p.id); db.rsvps = db.rsvps.filter((r) => r.event !== p.id);
        db.tasks = db.tasks.filter((k) => k.event !== p.id); save(); return ok();
      case 'player_save':
        if (!String(p.name || '').trim()) return err('invalid');
        if (p.id) { const x = player(p.id); if (x) { x.name = p.name.trim().slice(0, 40); if (p.active !== undefined) x.active = p.active; if (['player', 'trainer'].includes(p.role)) x.role = p.role; } }
        else db.players.push({ id: uid(), name: p.name.trim().slice(0, 40), active: true, role: p.role === 'trainer' ? 'trainer' : 'player', sort: Math.max(-1, ...db.players.map((x) => x.sort)) + 1 });
        save(); return ok();
      case 'player_delete':
        db.players = db.players.filter((x) => x.id !== p.id); db.rsvps = db.rsvps.filter((r) => r.player !== p.id);
        db.tasks.forEach((k) => { if (k.player === p.id) k.player = null; }); save(); return ok();
      case 'settings_save':
        if (p.name) t.name = p.name.trim().slice(0, 60);
        if (p.settings) t.settings = p.settings;
        if (p.taskTemplates) { t.taskTemplates = p.taskTemplates; db.tasks = db.tasks.filter((k) => p.taskTemplates.some((x) => x.id === k.template)); }
        save(); return ok();
      case 'pin_change':
        if ((p.pin || '').length >= 4) t.pin = p.pin;
        if ((p.adminPin || '').length >= 4) t.adminPin = p.adminPin;
        save(); return ok();
      case 'task_assign': {
        let k = db.tasks.find((x) => x.template === p.template && (p.event ? x.event === p.event : x.week_start === p.week));
        if (!k) { k = { id: uid(), template: p.template, event: p.event || null, week_start: p.event ? null : p.week }; db.tasks.push(k); }
        k.player = p.player || null; save(); return ok();
      }
      case 'rotate': {
        const ps = db.players.filter((x) => x.active && x.role !== 'trainer').sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)).map((x) => x.id);
        if (!ps.length) return err('no-players');
        if (p.replan) db.tasks = db.tasks.filter((k) => !(k.template === p.template && k.week_start && k.week_start >= p.from));
        const prev = db.tasks.filter((k) => k.template === p.template && k.week_start && k.player && k.week_start < p.from)
          .sort((a, b) => b.week_start.localeCompare(a.week_start))[0];
        let idx = prev ? ps.indexOf(prev.player) : -1;
        for (let w = 0; w < Math.min(p.weeks || 4, 26); w++) {
          const wk = addDays(p.from, w * 7);
          if (p.onlyMissing && db.tasks.some((k) => k.template === p.template && k.week_start === wk && !k.player)) continue;
          const have = db.tasks.find((k) => k.template === p.template && k.week_start === wk && k.player);
          if (have) { idx = ps.indexOf(have.player); continue; }
          const evs = db.events.filter((e) => !e.cancelled && weekStart(new Date(e.starts_at)) === wk);
          let cand = null;
          for (let tries = 0; tries < ps.length; tries++) {
            idx = (idx + 1) % ps.length;
            const allNo = evs.length > 0 && evs.every((e) => db.rsvps.some((r) => r.event === e.id && r.player === ps[idx] && r.status === 'no'));
            if (!allNo) { cand = ps[idx]; break; }
          }
          cand ||= ps[idx];
          let k = db.tasks.find((x) => x.template === p.template && x.week_start === wk);
          if (!k) { k = { id: uid(), template: p.template, event: null, week_start: wk }; db.tasks.push(k); }
          k.player = cand;
        }
        save(); return ok();
      }
      case 'proposal_decide': {
        const x = db.proposals.find((y) => y.id === p.id && y.status === 'pending'); if (!x) return err('not-found');
        if (p.accept) applyProposal(x);
        else { x.status = 'rejected'; x.decided_at = now().toISOString(); }
        save(); return ok();
      }
      case 'attendance': {
        for (const [pid, v] of Object.entries(p.marks || {})) {
          if (!player(pid)) continue;
          let r = db.rsvps.find((x) => x.event === p.event && x.player === pid);
          if (!r) { r = { event: p.event, player: pid, status: null, reason: '' }; db.rsvps.push(r); }
          r.attended = typeof v === 'boolean' ? v : null;
        }
        const e = event(p.event); if (e) e.attendance_confirmed = p.confirmed !== false;
        save(); return ok();
      }
    }
    return err('unknown-action');
  },
};

export function rpc(fn, params) {
  load();
  return fns[fn] ? fns[fn](params) : err('unknown');
}
