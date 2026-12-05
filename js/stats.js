// Trainings-Analyse: Anwesenheit pro Spieler aus Zusagen + Admin-Korrekturen.
import { weekStart, addDays, ymd, parseYmd, viennaDate } from './dates.js';

/** War der Spieler da? Korrektur (attended) hat Vorrang, sonst zählt die Zusage. */
export function wasThere(r) {
  if (!r) return false;
  if (r.attended === true || r.attended === false) return r.attended;
  return r.status === 'yes';
}

export function rangeStart(range, settings) {
  if (range === '4w') return addDays(weekStart(), -21);
  if (range === 'season' && settings?.seasonStart) return settings.seasonStart;
  return null;
}

export function computeStats(data, range) {
  const now = Date.now();
  const from = rangeStart(range, data.team.settings);
  const fromT = from ? viennaDate(from).getTime() : -Infinity;
  const past = data.events.filter((e) => !e.cancelled && new Date(e.starts_at).getTime() < now && new Date(e.starts_at).getTime() >= fromT);
  const trainings = past.filter((e) => e.kind === 'training');
  const games = past.filter((e) => e.kind === 'spiel' || e.kind === 'turnier');
  const byKey = new Map(data.rsvps.map((r) => [r.event + '|' + r.player, r]));
  const get = (e, p) => byKey.get(e.id + '|' + p.id);

  const ps = data.players.filter((p) => p.role !== 'trainer');
  const players = ps.filter((p) => p.active || data.rsvps.some((r) => r.player === p.id && past.some((e) => e.id === r.event)));
  const rows = players.map((p) => {
    let tr = 0; let gm = 0; let noAnswer = 0; let streak = 0; let streakDone = false;
    const reasons = {};
    const last = [];
    for (const e of [...trainings].reverse()) {
      const r = get(e, p); const there = wasThere(r);
      if (!streakDone) { if (there) streak++; else streakDone = true; }
      if (last.length < 10) last.push(there ? 'y' : (r?.status === 'no' ? 'n' : ''));
    }
    for (const e of trainings) {
      const r = get(e, p);
      if (wasThere(r)) tr++;
      if (!r || (!r.status && r.attended == null)) noAnswer++;
      if (r?.status === 'no') { const k = r.reason || 'ohne Grund'; reasons[k] = (reasons[k] || 0) + 1; }
    }
    for (const e of games) if (wasThere(get(e, p))) gm++;
    return {
      player: p, trainings: tr, games: gm, noAnswer, streak, reasons, last: last.reverse(),
      pct: trainings.length ? Math.round((tr / trainings.length) * 100) : 0,
    };
  }).sort((a, b) => b.pct - a.pct || b.trainings - a.trainings || a.player.name.localeCompare(b.player.name));

  // Verlauf pro Woche: Ø Anwesende pro Training
  const weeks = new Map();
  for (const e of trainings) {
    const w = weekStart(new Date(e.starts_at));
    const n = ps.filter((p) => wasThere(get(e, p))).length;
    const x = weeks.get(w) || { sum: 0, cnt: 0 };
    x.sum += n; x.cnt++; weeks.set(w, x);
  }
  const weekly = [...weeks.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12)
    .map(([w, x]) => ({ week: w, avg: x.sum / x.cnt }));

  const totalThere = trainings.reduce((s, e) => s + ps.filter((p) => wasThere(get(e, p))).length, 0);
  const reasons = {};
  rows.forEach((r) => Object.entries(r.reasons).forEach(([k, v]) => { reasons[k] = (reasons[k] || 0) + v; }));

  return {
    from, trainings: trainings.length, games: games.length, rows, weekly, reasons,
    avg: trainings.length ? totalThere / trainings.length : 0,
    unconfirmed: trainings.filter((e) => !e.attendance_confirmed).length,
  };
}

/** Wer hat wie oft Aufgaben übernommen (für faire Verteilung): {done, planned} pro Spieler.
    done = vergangene Termine und Wochen bis inkl. dieser Woche, planned = schon eingeteilt für später.
    Einteilungen gelöschter Aufgaben zählen nicht. */
export function taskCounts(data, from) {
  const counts = new Map(data.players.filter((p) => p.role !== 'trainer').map((p) => [p.id, { done: 0, planned: 0 }]));
  const tpl = new Set((data.team.taskTemplates || []).map((t) => t.id));
  const evStart = new Map(data.events.filter((e) => !e.cancelled).map((e) => [e.id, ymd(new Date(e.starts_at))]));
  const today = ymd(new Date()); const thisWeek = weekStart();
  for (const k of data.tasks) {
    if (!k.player || !tpl.has(k.template) || !counts.has(k.player)) continue;
    const day = k.week_start || evStart.get(k.event);
    if (!day || (from && day < from)) continue;
    const done = k.week_start ? k.week_start <= thisWeek : day <= today;
    counts.get(k.player)[done ? 'done' : 'planned']++;
  }
  return counts;
}

export const todayYmd = () => ymd(new Date());
