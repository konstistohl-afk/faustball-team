// Admin-Bereich: Termine, Kader, Aufgaben-Vorlagen, Fristen/Saison, Team-Link, PINs.
import { S, act, settings, templates, activePlayers, shareLink, isAdmin, setAuth } from '../app.js';
import { api, errText } from '../api.js';
import { esc, sheet, closeSheet, toast } from '../ui.js';
import { ymd, hm, KIND, weekStart, addDays, parseYmd, viennaDate, DAYS } from '../dates.js';
import { wasThere } from '../stats.js';
import { proposalVoters } from './events.js';

const WHEN = { training: 'nur Trainings', games: 'nur Spiele & Turniere', home: 'nur Heimspiele', events: 'nur Events' };

export function render() {
  const st = settings();
  const tpl = templates();
  const players = S.data.players;
  const now = new Date();
  const props = (S.data.proposals || []).filter((x) => x.status === 'pending' && new Date(S.data.events.find((e) => e.id === x.event)?.starts_at) > now);
  return `
  ${props.length ? `<div class="section-title">Offene Zeit-Vorschläge (${props.length})</div>
  <div class="card flat">${props.map((x) => {
    const e = S.data.events.find((y) => y.id === x.event);
    return `<div class="list-row"><span class="grow"><b>${esc(S.data.players.find((p) => p.id === x.player)?.name || '?')}</b>: ${KIND[e.kind]} ${new Date(e.starts_at).toLocaleDateString('de-AT', { timeZone: 'Europe/Vienna', weekday: 'short', day: 'numeric', month: 'numeric' })}
      ${hm(new Date(e.starts_at))} → <b>${hm(new Date(x.new_start))}</b>${x.note ? `<br><span class="small dim">${esc(x.note)}</span>` : ''}
      <br><span class="small dim">${(() => { const need = proposalVoters(x); const ok = (S.data.proposalVotes || []).filter((v) => v.proposal === x.id && v.ok && need.some((p) => p.id === v.player)).length; return `${ok} von ${need.length} einverstanden`; })()}</span></span>
      <button class="btn sm primary" data-act="decideProposal" data-id="${x.id}" data-ok="1">Für alle annehmen</button>
      <button class="btn sm" data-act="decideProposal" data-id="${x.id}" data-ok="0">Ablehnen</button></div>`;
  }).join('')}</div>` : ''}

  <div class="section-title">Termine</div>
  <div class="card row wrap" style="gap:8px">
    <button class="btn primary grow" data-act="newEvent">+ Neuer Termin</button>
    <button class="btn grow" data-act="newSeries">Trainings-Serie</button>
  </div>

  <div class="section-title"><span class="grow">Kader (${players.filter((p) => p.active && p.role !== 'trainer').length} Spieler${players.some((p) => p.active && p.role === 'trainer') ? ` + ${players.filter((p) => p.active && p.role === 'trainer').length} Trainer` : ''})</span></div>
  <div class="card flat">
    ${players.map((p) => `<button class="list-row" style="width:100%;background:none;border-left:0;border-right:0;border-bottom:0;text-align:left" data-act="editPlayer" data-id="${p.id}">
      <span class="grow${p.active ? '' : ' dimmer'}">${esc(p.name)}${p.id === S.me ? ' <span class="dimmer">(du)</span>' : ''}</span>
      ${p.role === 'trainer' ? '<span class="badge trainer">Trainer</span>' : ''}${p.active ? '' : '<span class="badge gray">inaktiv</span>'}<span class="dimmer">›</span></button>`).join('')}
    <form class="list-row" data-submit="addPlayer">
      <input name="name" placeholder="Name hinzufügen" maxlength="40" autocomplete="off" style="min-height:38px;padding:8px 10px">
      <select name="role" aria-label="Rolle" style="min-height:38px;padding:6px 8px;width:auto"><option value="player">Spieler</option><option value="trainer">Trainer</option></select>
      <button class="btn sm primary">Hinzufügen</button>
    </form>
    <div class="small dim" style="padding:8px 14px 12px">Trainer sagen auch zu und ab und stehen auf jedem Termin, zählen aber nicht bei den Zusagen, in der Statistik und bei den Aufgaben.</div>
  </div>

  <div class="section-title"><span class="grow">Aufgaben</span><button class="link" data-act="editTemplate">+ Aufgabe</button></div>
  <div class="card flat">
    ${tpl.map((t) => `<div class="list-row">
      <button class="grow" style="background:none;border:0;text-align:left;padding:0" data-act="editTemplate" data-id="${t.id}">
        <div>${esc(t.name)}</div>
        <div class="small dim">${t.scope === 'week' ? 'pro Woche' : 'pro Termin' + (WHEN[t.when || 'all'] ? ' · ' + WHEN[t.when || 'all'] : '')}${t.scope === 'week' && t.rotation ? ' · automatische Rotation' : ''}</div>
      </button>
      ${t.scope === 'week' ? `<button class="btn sm" data-act="rotate" data-id="${t.id}">Einteilen</button>` : ''}
    </div>`).join('') || '<div class="empty">Noch keine Aufgaben.</div>'}
  </div>

  <div class="section-title">Fristen & Saison</div>
  <form class="card" data-submit="saveSettings">
    <label class="field"><span>Teamname</span><input name="name" maxlength="60" value="${esc(S.data.team.name)}"></label>
    <div class="small dim" style="margin:0 2px 6px">Zu-/Absagen bis … Stunden vor Beginn</div>
    <div class="grid2">
      <label class="field"><span>Training</span><input name="d_training" type="number" min="0" max="336" step="0.5" value="${st.deadlines.training ?? 0}"></label>
      <label class="field"><span>Spiel</span><input name="d_spiel" type="number" min="0" max="336" step="0.5" value="${st.deadlines.spiel ?? 0}"></label>
      <label class="field"><span>Turnier</span><input name="d_turnier" type="number" min="0" max="336" step="0.5" value="${st.deadlines.turnier ?? 0}"></label>
      <label class="field"><span>Event</span><input name="d_event" type="number" min="0" max="336" step="0.5" value="${st.deadlines.event ?? 0}"></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Saisonstart</span><input name="seasonStart" type="date" value="${esc(st.seasonStart || '')}"></label>
      <label class="field"><span>Mind. Spieler bei Spielen</span><input name="minPlayers" type="number" min="1" max="20" value="${st.minPlayers ?? 5}"></label>
    </div>
    <label class="field"><span>Ansprechperson nach der Frist</span><input name="contact" maxlength="40" placeholder="z. B. Konsti" value="${esc(st.contact || '')}"></label>
    <div class="small dim" style="margin:0 2px 6px">Benachrichtigungen</div>
    <div class="grid2">
      <label class="field"><span>„Noch abstimmen“ … h vor Frist</span><input name="remindVoteHours" type="number" min="1" max="72" value="${st.remindVoteHours ?? 12}"></label>
      <label class="field"><span>„Training um …“ … h vorher</span><input name="remindStartHours" type="number" min="0.5" max="24" step="0.5" value="${st.remindStartHours ?? 3}"></label>
    </div>
    <button class="btn primary block">Speichern</button>
  </form>

  <div class="section-title">Team-Link</div>
  <div class="card">
    <div class="share-box">${esc(shareLink())}</div>
    <div class="row mt"><button class="btn grow" data-act="copyLink">Kopieren</button>${navigator.share ? '<button class="btn primary grow" data-act="shareLink">Teilen</button>' : ''}</div>
    <p class="small dim" style="margin:10px 0 0">Die PIN steht nicht im Link. Schick sie extra in die Gruppe.</p>
  </div>
  <div class="card"><button class="btn block" data-act="changePins">PINs ändern</button></div>`;
}

// ---------- Termin-Formular (auch von der Termin-Seite aus) ----------

export function openEventForm(e, series = false) {
  const st = settings();
  const d = e ? new Date(e.starts_at) : null;
  const end = e?.ends_at ? new Date(e.ends_at) : null;
  const kind = e?.kind || 'training';
  const def = { training: ['18:30', '20:00'], spiel: ['14:00', '18:00'], turnier: ['09:00', '17:00'], event: ['19:00', '23:00'] };
  const kindSeg = ['training', 'spiel', 'turnier', 'event'].map((k) => `<label style="flex:1"><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''} style="display:none"><span class="segl">${KIND[k]}</span></label>`).join('');
  const form = sheet(e ? 'Termin bearbeiten' : series ? 'Trainings-Serie' : 'Neuer Termin', `
    ${series ? '<input type="hidden" name="kind" value="training">' : `<div class="seg" style="margin-bottom:14px">${kindSeg}</div>`}
    <label class="field"><span data-title-label>${series ? 'Titel (optional)' : kind === 'event' ? 'Was? (z. B. Public Viewing, Juxturnier, Weihnachtsfeier)' : 'Titel (z. B. Gegner, Turniername)'}</span><input name="title" maxlength="80" value="${esc(e?.title || '')}"></label>
    ${series ? `
      <div class="field"><span>Wochentage</span><div class="days">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<label><input type="checkbox" name="wd" value="${i}" ${i === 2 || i === 4 ? 'checked' : ''}><span>${DAYS[i]}</span></label>`).join('')}</div></div>
      <div class="grid2"><label class="field"><span>Ab</span><input name="date" type="date" required value="${ymd(new Date())}"></label>
      <label class="field"><span>Bis</span><input name="until" type="date" required value="${addDays(ymd(new Date()), 84)}"></label></div>`
    : `<label class="field"><span>Datum</span><input name="date" type="date" required value="${d ? ymd(d) : ymd(new Date())}"></label>`}
    <div class="grid2">
      <label class="field"><span>Beginn</span><input name="start" type="time" required value="${d ? hm(d) : def[kind][0]}"></label>
      <label class="field"><span>Ende</span><input name="end" type="time" value="${end ? hm(end) : e ? '' : def[kind][1]}"></label>
    </div>
    <label class="field"><span>Ort</span><input name="location" maxlength="120" value="${esc(e?.location ?? (kind === 'training' ? st.lastLocation || '' : ''))}"></label>
    <label class="field"><span>Treffpunkt / Abfahrt</span><input name="meet" maxlength="120" value="${esc(e?.meet || '')}"></label>
    <label class="field"><span>Notiz</span><input name="note" maxlength="300" value="${esc(e?.note || '')}"></label>
    ${series ? '' : `<label class="list-row card" data-home style="padding:12px 14px;margin-bottom:12px${kind === 'spiel' || kind === 'turnier' ? '' : ';display:none'}"><span class="grow">Heimspiel<br><span class="small dim">bei uns, z. B. mit Kantine</span></span>
      <span class="switch"><input type="checkbox" name="home" ${e?.home ? 'checked' : ''}><span></span></span></label>`}
    <label class="field"><span>Eigene Frist in Stunden (leer = Standard)</span><input name="deadline" type="number" min="0" max="336" step="0.5" value="${e?.deadline_hours ?? ''}" placeholder="Standard"></label>
    ${e ? `<button type="button" class="link red" data-act="deleteEvent" data-ev="${e.id}">Termin endgültig löschen</button>` : ''}`,
  {
    submit: e ? 'Speichern' : series ? 'Serie anlegen' : 'Anlegen',
    danger: e ? (e.cancelled ? 'Wieder stattfinden lassen' : 'Termin absagen') : null,
    onDanger: () => act(api.admin(S.auth, 'event_cancel', { id: e.id, cancelled: !e.cancelled }), e.cancelled ? 'Termin findet statt' : 'Termin abgesagt'),
    onSubmit: (f) => {
      const v = Object.fromEntries(new FormData(f));
      const mk = (day) => {
        const s = viennaDate(day, v.start);
        let en = v.end ? viennaDate(day, v.end) : null;
        if (en && en <= s) en = viennaDate(addDays(day, 1), v.end);
        return { kind: v.kind, title: v.title, starts_at: s.toISOString(), ends_at: en ? en.toISOString() : null,
          location: v.location, meet: v.meet, note: v.note, home: (v.kind === 'spiel' || v.kind === 'turnier') && v.home === 'on', deadline_hours: v.deadline === '' ? null : Number(v.deadline) };
      };
      if (series) {
        const wds = new FormData(f).getAll('wd').map(Number);
        if (!wds.length || !v.until || v.until < v.date) { toast('Wochentage und Zeitraum wählen'); return false; }
        const list = [];
        for (let day = v.date; day <= v.until && list.length < 120; day = addDays(day, 1)) if (wds.includes(parseYmd(day).getDay())) list.push(mk(day));
        if (!list.length) { toast('Keine Tage im Zeitraum'); return false; }
        if (!confirm(`${list.length} Trainings anlegen?`)) return false;
        return act(api.admin(S.auth, 'event_bulk', { events: list }), `${list.length} Trainings angelegt`);
      }
      return act(api.admin(S.auth, 'event_save', { ...mk(v.date), id: e?.id || null }), e ? 'Gespeichert' : 'Termin angelegt');
    },
  });
  // Segment-Optik + Standardzeiten beim Typwechsel
  const syncSeg = () => form.querySelectorAll('.segl').forEach((sp) => {
    const on = sp.previousElementSibling.checked;
    Object.assign(sp.style, { display: 'block', textAlign: 'center', padding: '8px 4px', borderRadius: '8px', fontSize: '14px', fontWeight: on ? '600' : '500', cursor: 'pointer' });
    sp.parentElement.parentElement && sp.classList.toggle('on', on);
    sp.style.background = on ? 'var(--card)' : 'transparent';
    sp.style.boxShadow = on ? '0 1px 3px rgba(0,0,0,.12)' : 'none';
  });
  form.querySelectorAll('input[name=kind]').forEach((r) => r.addEventListener('change', () => {
    syncSeg();
    const hr = form.querySelector('[data-home]'); if (hr) hr.style.display = r.value === 'spiel' || r.value === 'turnier' ? '' : 'none';
    const tl = form.querySelector('[data-title-label]'); if (tl) tl.textContent = r.value === 'event' ? 'Was? (z. B. Public Viewing, Juxturnier, Weihnachtsfeier)' : 'Titel (z. B. Gegner, Turniername)';
    if (!e) { form.start.value = def[r.value][0]; form.end.value = def[r.value][1]; }
  }));
  syncSeg();
}

export function openAttendance(e) {
  const rs = S.data.rsvps.filter((r) => r.event === e.id);
  const ps = S.data.players.filter((p) => p.role !== 'trainer' && (p.active || rs.some((r) => r.player === p.id)));
  sheet('Wer war da?', `<p class="small dim" style="margin-top:-6px">${KIND[e.kind]} am ${new Date(e.starts_at).toLocaleDateString('de-AT', { timeZone: 'Europe/Vienna' })}. Vorausgefüllt mit den Zusagen.</p>
    <div class="card flat">${ps.map((p) => {
      const r = rs.find((x) => x.player === p.id);
      const z = r?.status === 'yes' ? 'zugesagt' : r?.status === 'no' ? 'abgesagt' : r?.status === 'maybe' ? 'vielleicht' : 'keine Antwort';
      return `<label class="list-row"><span class="grow">${esc(p.name)} <span class="small dimmer">${z}</span></span>
        <span class="switch"><input type="checkbox" name="p" value="${p.id}" ${wasThere(r) ? 'checked' : ''}><span></span></span></label>`;
    }).join('')}</div>`, {
    submit: 'Anwesenheit bestätigen',
    onSubmit: (f) => {
      const on = new Set(new FormData(f).getAll('p'));
      const marks = Object.fromEntries(ps.map((p) => [p.id, on.has(p.id)]));
      return act(api.admin(S.auth, 'attendance', { event: e.id, marks, confirmed: true }), `${on.size} anwesend gespeichert`);
    },
  });
}

/** Wochen mit Rotation automatisch für die nächsten 8 Wochen füllen (nur Admin, nur noch nie vergebene Wochen;
    abgegebene Wochen bleiben offen, bis jemand sie übernimmt). */
let rotating = false;
export async function autoRotate() {
  if (!isAdmin() || rotating) return;
  const ws = weekStart();
  const need = templates().filter((t) => t.scope === 'week' && t.rotation)
    .filter((t) => [0, 1, 2, 3, 4, 5, 6, 7].some((i) => !S.data.tasks.some((k) => k.template === t.id && k.week_start === addDays(ws, 7 * i))));
  if (!need.length || !activePlayers().length) return;
  rotating = true;
  try {
    for (const t of need) await api.admin(S.auth, 'rotate', { template: t.id, from: ws, weeks: 8, onlyMissing: true });
    return true;
  } catch { return false; } finally { rotating = false; }
}

/** Nach Kader-Änderung: Rotation ab nächster Woche neu reihum verteilen (diese Woche bleibt). */
async function replanRotation() {
  const ts = templates().filter((t) => t.scope === 'week' && t.rotation);
  const from = addDays(weekStart(), 7);
  for (const t of ts) await api.admin(S.auth, 'rotate', { template: t.id, from, weeks: 7, replan: true }).catch(() => {});
  return ts.length > 0;
}
const withReplan = (promise) => promise.then(async (r) => { await replanRotation(); return r; });

export const actions = {
  newSeries() { openEventForm(null, true); },
  async deleteEvent(el) {
    if (!confirm('Termin mit allen Zusagen endgültig löschen?')) return;
    closeSheet();
    act(api.admin(S.auth, 'event_delete', { id: el.dataset.ev }), 'Gelöscht');
  },
  addPlayer(form) {
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    if (!name) return;
    const role = fd.get('role') === 'trainer' ? 'trainer' : 'player';
    act(withReplan(api.admin(S.auth, 'player_save', { name, role })), `${name} als ${role === 'trainer' ? 'Trainer' : 'Spieler'} hinzugefügt`);
  },
  editPlayer(el) {
    const p = S.data.players.find((x) => x.id === el.dataset.id);
    sheet(p.name, `
      <label class="field"><span>Name</span><input name="name" maxlength="40" required value="${esc(p.name)}"></label>
      <div class="card flat" style="margin-bottom:12px">
        <label class="list-row"><span class="grow">Spieler<br><span class="small dim">zählt bei Zusagen, Statistik und Aufgaben</span></span><input type="radio" name="role" value="player" ${p.role !== 'trainer' ? 'checked' : ''}></label>
        <label class="list-row"><span class="grow">Trainer<br><span class="small dim">sichtbar auf jedem Termin, zählt aber nicht mit</span></span><input type="radio" name="role" value="trainer" ${p.role === 'trainer' ? 'checked' : ''}></label>
      </div>
      <label class="list-row card" style="padding:12px 14px"><span class="grow">Aktiv im Kader<br><span class="small dim">Inaktive bekommen keine Termine und Aufgaben mehr, ihre Statistik bleibt.</span></span>
        <span class="switch"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}><span></span></span></label>`, {
      danger: 'Spieler löschen',
      onDanger: () => confirm(`${p.name} samt allen Zusagen löschen? Für Pausen lieber „inaktiv“ nehmen.`)
        ? act(withReplan(api.admin(S.auth, 'player_delete', { id: p.id })), 'Gelöscht') : false,
      onSubmit: (f) => {
        const role = new FormData(f).get('role');
        const changed = f.active.checked !== p.active || role !== (p.role || 'player');
        const req = api.admin(S.auth, 'player_save', { id: p.id, name: f.name.value, active: f.active.checked, role });
        return act(changed ? withReplan(req) : req, changed ? 'Gespeichert, Wochen-Aufgaben neu verteilt' : 'Gespeichert');
      },
    });
  },
  editTemplate(el) {
    const list = templates();
    const t = list.find((x) => x.id === el.dataset.id);
    sheet(t ? 'Aufgabe bearbeiten' : 'Neue Aufgabe', `
      <label class="field"><span>Name</span><input name="name" maxlength="40" required value="${esc(t?.name || '')}" placeholder="z. B. Dressen waschen"></label>
      <div class="card flat">
        <label class="list-row"><span class="grow">Pro Termin<br><span class="small dim">bei jedem Training/Spiel einzeln</span></span><input type="radio" name="scope" value="event" ${t?.scope !== 'week' ? 'checked' : ''}></label>
        <label class="list-row"><span class="grow">Pro Woche<br><span class="small dim">eine Person für die ganze Woche (Mo–So)</span></span><input type="radio" name="scope" value="week" ${t?.scope === 'week' ? 'checked' : ''}></label>
      </div>
      <label class="field mt"><span>Bei welchen Terminen (nur „pro Termin“)</span><select name="when">
        ${Object.entries({ all: 'Alle Termine', training: 'Nur Trainings', games: 'Nur Spiele & Turniere', home: 'Nur Heimspiele', events: 'Nur Events' }).map(([k, l]) => `<option value="${k}" ${(t?.when || 'all') === k ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      <label class="list-row card mt" style="padding:12px 14px"><span class="grow">Automatische Rotation<br><span class="small dim">Nur bei „pro Woche“: reihum durch den Kader, 8 Wochen im Voraus</span></span>
        <span class="switch"><input type="checkbox" name="rotation" ${t?.rotation ? 'checked' : ''}><span></span></span></label>`, {
      danger: t ? 'Aufgabe löschen' : null,
      onDanger: () => confirm(`„${t.name}“ löschen?`) ? act(api.admin(S.auth, 'settings_save', { taskTemplates: list.filter((x) => x.id !== t.id) }), 'Gelöscht') : false,
      onSubmit: (f) => {
        const name = f.name.value.trim(); if (!name) return false;
        const scope = new FormData(f).get('scope') || 'event';
        const item = { id: t?.id || 't' + Date.now().toString(36), name, scope, rotation: scope === 'week' && f.rotation.checked, when: scope === 'week' ? 'all' : f.when.value };
        const next = t ? list.map((x) => (x.id === t.id ? item : x)) : [...list, item];
        return act(api.admin(S.auth, 'settings_save', { taskTemplates: next }), 'Gespeichert').then(async (ok) => {
          if (ok && item.rotation && (await autoRotate())) act(Promise.resolve(), 'Wochen eingeteilt');
          return ok;
        });
      },
    });
  },
  rotate(el) {
    const t = templates().find((x) => x.id === el.dataset.id);
    const ws = weekStart();
    sheet(t.name + ' einteilen', `<p class="small dim" style="margin-top:-6px">Reihum durch den aktiven Kader. Schon eingeteilte Wochen bleiben, wer in einer Woche überall abgesagt hat, wird übersprungen.</p>
      <div class="grid2">
        <label class="field"><span>Ab</span><select name="from"><option value="${ws}">dieser Woche</option><option value="${addDays(ws, 7)}">nächster Woche</option></select></label>
        <label class="field"><span>Für</span><select name="weeks"><option>4</option><option selected>8</option><option>12</option><option>26</option></select></label>
      </div>
      <div class="small dim">Reihenfolge: ${activePlayers().map((p) => esc(p.name)).join(' → ')}</div>`, {
      submit: 'Einteilen',
      onSubmit: (f) => act(api.admin(S.auth, 'rotate', { template: t.id, from: f.from.value, weeks: Number(f.weeks.value) }), 'Eingeteilt'),
    });
  },
  saveSettings(form) {
    const v = Object.fromEntries(new FormData(form));
    const st = settings();
    const num = (x, d) => (x === '' || isNaN(Number(x)) ? d : Number(x));
    const next = { ...st, deadlines: { training: num(v.d_training, 0), spiel: num(v.d_spiel, 0), turnier: num(v.d_turnier, 0), event: num(v.d_event, 0) },
      seasonStart: v.seasonStart || null, minPlayers: num(v.minPlayers, 5), contact: v.contact.trim(),
      remindVoteHours: Math.round(num(v.remindVoteHours, 12)), remindStartHours: num(v.remindStartHours, 3) };
    act(api.admin(S.auth, 'settings_save', { name: v.name, settings: next }), 'Gespeichert');
  },
  async copyLink() {
    try { await navigator.clipboard.writeText(shareLink()); toast('Link kopiert'); } catch { toast('Kopieren ging nicht. Bitte markieren.'); }
  },
  shareLink() {
    navigator.share({ title: S.data.team.name, text: `Zu-/Absagen für ${S.data.team.name}:`, url: shareLink() }).catch(() => {});
  },
  changePins() {
    sheet('PINs ändern', `<p class="small dim" style="margin-top:-6px">Leer lassen = bleibt gleich. Nach einer neuen Spieler-PIN müssen alle sie neu eingeben.</p>
      <label class="field"><span>Neue Spieler-PIN</span><input name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off"></label>
      <label class="field"><span>Neue Admin-PIN</span><input name="admin" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off"></label>`, {
      onSubmit: async (f) => {
        const pin = f.pin.value.trim(); const adm = f.admin.value.trim();
        if ((pin && !/^\d{4,8}$/.test(pin)) || (adm && !/^\d{4,8}$/.test(adm))) { toast('4 bis 8 Ziffern'); return false; }
        if (pin && adm && pin === adm) { toast('Die PINs müssen verschieden sein'); return false; }
        try { await api.admin(S.auth, 'pin_change', { pin, adminPin: adm }); } catch (e) { toast(errText(e)); return false; }
        if (adm) setAuth(S.auth.code, adm);
        return act(Promise.resolve(), 'PIN geändert');
      },
    });
  },
};

