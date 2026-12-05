// Alle Datenzugriffe laufen über Supabase-RPCs (siehe supabase.sql).
// Im Demo-Modus (?demo=1) antwortet stattdessen js/mock.js mit Daten im localStorage.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const DEMO = new URLSearchParams(location.search).has('demo');
export const configured = () => DEMO || (SUPABASE_URL && SUPABASE_KEY);

export class ApiError extends Error {
  constructor(code) { super(code); this.code = code; }
}

let mock = null;

async function rpc(fn, params) {
  if (DEMO) {
    mock ||= await import('./mock.js');
    const res = mock.rpc(fn, structuredClone(params));
    await new Promise((r) => setTimeout(r, 120));
    if (res && res.error) throw new ApiError(res.error);
    return res;
  }
  if (!configured()) throw new ApiError('not-configured');
  const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (!SUPABASE_KEY.startsWith('sb_')) headers.Authorization = 'Bearer ' + SUPABASE_KEY;
  let r;
  try {
    r = await fetch(SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST', headers, body: JSON.stringify(params), cache: 'no-store',
    });
  } catch {
    throw new ApiError('offline');
  }
  if (!r.ok) throw new ApiError('http-' + r.status);
  const res = await r.json();
  if (res && res.error) throw new ApiError(res.error);
  return res;
}

export const api = {
  setup: (code, pin, adminPin, name) => rpc('fb_setup', { p_code: code, p_pin: pin, p_admin_pin: adminPin, p_name: name }),
  get: (code, pin) => rpc('fb_get', { p_code: code, p_pin: pin }),
  rsvp: (a, event, player, status, reason = '') =>
    rpc('fb_rsvp', { ...auth(a), p_event: event, p_player: player, p_status: status, p_reason: reason }),
  rideOffer: (a, event, driver, seats, from) =>
    rpc('fb_ride_offer', { ...auth(a), p_event: event, p_driver: driver, p_seats: seats, p_from: from }),
  rideJoin: (a, ride, player, join) =>
    rpc('fb_ride_join', { ...auth(a), p_ride: ride, p_player: player, p_join: join }),
  taskTake: (a, template, event, week, player, take) =>
    rpc('fb_task_take', { ...auth(a), p_template: template, p_event: event, p_week: week, p_player: player, p_take: take }),
  admin: (a, action, payload) => rpc('fb_admin', { ...auth(a), p_action: action, p: payload }),
  propose: (a, event, player, start, end, note) =>
    rpc('fb_propose', { ...auth(a), p_event: event, p_player: player, p_start: start, p_end: end, p_note: note }),
  proposalVote: (a, proposal, player, ok) => rpc('fb_proposal_vote', { ...auth(a), p_proposal: proposal, p_player: player, p_ok: ok }),
  pushSubscribe: (a, player, sub, prefs) => rpc('fb_push_subscribe', { ...auth(a), p_player: player, p_sub: sub, p_prefs: prefs }),
  pushUnsubscribe: (a, endpoint) => rpc('fb_push_unsubscribe', { ...auth(a), p_endpoint: endpoint }),
};

function auth(a) { return { p_code: a.code, p_pin: a.pin }; }

export const ERRORS = {
  pin: 'PIN stimmt nicht.',
  locked: 'Zu viele falsche Versuche. Bitte in 15 Minuten nochmal.',
  deadline: 'Die Frist zum Zu-/Absagen ist abgelaufen.',
  cancelled: 'Der Termin ist abgesagt.',
  full: 'Das Auto ist schon voll.',
  'seats-taken': 'Es sitzen schon mehr Leute drin.',
  'is-driver': 'Du fährst ja selbst.',
  'no-rides-training': 'Bei Trainings gibt es keine Fahrgemeinschaften.',
  taken: 'Das hat schon jemand übernommen.',
  'not-yours': 'Das ist nicht deine Aufgabe.',
  admin: 'Dafür brauchst du die Admin-PIN.',
  exists: 'Diesen Team-Code gibt es schon.',
  'same-pin': 'Spieler-PIN und Admin-PIN müssen verschieden sein.',
  invalid: 'Eingabe ungültig.',
  'no-players': 'Noch keine Spieler im Kader.',
  offline: 'Keine Verbindung.',
  'not-configured': 'Supabase ist noch nicht eingetragen (js/config.js).',
  'not-found': 'Nicht gefunden, bitte neu laden.',
  past: 'Der Termin hat schon angefangen.',
  decided: 'Über den Vorschlag ist schon entschieden.',
  demo: 'In der Demo gibt es keine Benachrichtigungen.',
};
export const errText = (e) => ERRORS[e?.code] || ('Fehler: ' + (e?.code || e?.message || e));
