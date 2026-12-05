// Datums-Helfer. Lokale Zeit (das Team ist in Österreich).

export const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const MONTHS = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }

/** Montag der Woche als 'YYYY-MM-DD' */
export function weekStart(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
}

export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - y0) / 864e5 + 1) / 7);
}

export const dayDate = (d) => `${DAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`;
export const shortDate = (d) => `${d.getDate()}.${d.getMonth() + 1}.`;

export function weekLabel(ws) {
  const a = parseYmd(ws); const b = parseYmd(addDays(ws, 6));
  const same = a.getMonth() === b.getMonth();
  return `${a.getDate()}.${same ? '' : ' ' + MONTHS[a.getMonth()]}–${b.getDate()}. ${MONTHS[b.getMonth()]}`;
}

export const KIND = { training: 'Training', spiel: 'Spiel', turnier: 'Turnier' };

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
  return `${DAYS[d.getDay()]} ${shortDate(d)} ${hm(d)}`;
};
