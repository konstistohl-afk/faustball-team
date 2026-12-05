// Datums-Helfer. Alle Uhrzeiten gelten in österreichischer Zeit (Europe/Vienna), egal wo das Handy
// gerade ist. Sonst sähe z. B. jemand im Urlaub in Asien das Training 6 Stunden verschoben.
export const TZ = 'Europe/Vienna';

export const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const MONTHS = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

const pad = (n) => String(n).padStart(2, '0');
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** Wiener Uhrzeit-Teile eines Zeitpunkts: {y, mo (1–12), d, h, mi, s, dow (0 = So)} */
export function vparts(date) {
  const o = {};
  for (const x of fmt.formatToParts(date)) o[x.type] = Number(x.value);
  const y = o.year; const mo = o.month; const d = o.day;
  return { y, mo, d, h: o.hour % 24, mi: o.minute, s: o.second, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
}
/** Zeitpunkt aus Wiener Datum ('YYYY-MM-DD') + Uhrzeit ('HH:MM') */
export function viennaDate(day, time = '00:00') {
  const [y, mo, d] = day.split('-').map(Number); const [h, mi] = String(time).split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi || 0);
  const off = (t) => { const p = vparts(new Date(t)); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - t; };
  let t = wall - off(wall);
  t = wall - off(t); // Sommer-/Winterzeit-Wechsel
  return new Date(t);
}
export const ymd = (date) => { const p = vparts(date); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; };
export const hm = (date) => { const p = vparts(date); return `${pad(p.h)}:${pad(p.mi)}`; };
/** Reines Kalenderdatum (ohne Uhrzeit) als lokales Date-Objekt, nur für Kalender-Rechnungen */
export function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
const localYmd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return localYmd(d); }

/** Montag der Woche (in Wiener Zeit) als 'YYYY-MM-DD' */
export function weekStart(date = new Date()) {
  const day = ymd(date);
  return addDays(day, -((parseYmd(day).getDay() + 6) % 7));
}
/** Hat das Handy gerade eine andere Uhrzeit als Österreich? Gibt die Differenz in Stunden zurück (0 = gleich). */
export function tzDiffHours(at = new Date()) {
  const p = vparts(at);
  const vienna = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  const local = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes());
  return Math.round((local - vienna) / 36e5 * 2) / 2;
}

export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - y0) / 864e5 + 1) / 7);
}

export const dayDate = (date) => { const p = vparts(date); return `${DAYS[p.dow]}, ${p.d}. ${MONTHS[p.mo - 1]}`; };
/** 'YYYY-MM-DD' → '7.12.' (reines Kalenderdatum) */
export const shortYmd = (s) => { const [, m, d] = s.split('-').map(Number); return `${d}.${m}.`; };
export const shortDate = (date) => { const p = vparts(date); return `${p.d}.${p.mo}.`; };

export function weekLabel(ws) {
  const a = parseYmd(ws); const b = parseYmd(addDays(ws, 6));
  const same = a.getMonth() === b.getMonth();
  return `${a.getDate()}.${same ? '' : ' ' + MONTHS[a.getMonth()]}–${b.getDate()}. ${MONTHS[b.getMonth()]}`;
}

export const KIND = { training: 'Training', spiel: 'Spiel', turnier: 'Turnier', event: 'Event' };
/** Spiel oder Turnier (zählt in der Statistik, Mindest-Spieler, Heimspiel) */
export const isGame = (e) => e.kind === 'spiel' || e.kind === 'turnier';

/** Zeitpunkt, bis zu dem zu-/abgesagt werden darf */
export function deadlineOf(ev, settings) {
  const own = ev.deadline_hours;
  const h = own !== null && own !== undefined && own !== '' ? Number(own) : Number(settings?.deadlines?.[ev.kind] ?? 0);
  return new Date(new Date(ev.starts_at).getTime() - h * 3600e3);
}

export function fmtLeft(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60 ? (min % 60) + ' min' : ''}`.trim();
  const d = Math.floor(h / 24);
  return d === 1 ? `1 Tag ${h % 24} h` : `${d} Tagen`;
}

export const fmtWhen = (d) => {
  const today = ymd(new Date()); const s = ymd(d);
  if (s === today) return `heute ${hm(d)}`;
  if (s === addDays(today, 1)) return `morgen ${hm(d)}`;
  return `${DAYS[vparts(d).dow]} ${shortDate(d)} ${hm(d)}`;
};
