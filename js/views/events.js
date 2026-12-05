// Termine: Zu-/Absagen mit Frist, Fahrgemeinschaften (Spiel/Turnier), Aufgaben pro Termin.
import { S, act, render as rerender, isAdmin, settings, playerName, activePlayers, activeTrainers, isTrainer, templates } from '../app.js';
import { api } from '../api.js';
import { esc, sheet, clock, lock, toast } from '../ui.js';
import { isGame, dayDate, hm, ymd, addDays, vparts, weekStart, isoWeek, parseYmd, weekLabel, DAYS, viennaDate, tzDiffHours, MONTHS, KIND, deadlineOf, fmtLeft, fmtWhen } from '../dates.js';
import { renderWeek } from './week.js';
import { openEventForm, openAttendance } from './team.js';

const REASONS = ['Arbeit', 'krank', 'verletzt', 'Uni/Schule', 'Urlaub', 'privat'];

/** Gilt eine Aufgaben-Vorlage für diesen Termin? (when: all | training | games | home) */
export const taskFits = (t, e) => {
  const w = t.when || 'all';
  if (w === 'training') return e.kind === 'training';
  if (w === 'games') return isGame(e);
  if (w === 'home') return isGame(e) && !!e.home;
  if (w === 'events') return e.kind === 'event';
  return true;
};

const endOf = (e) => (e.ends_at ? new Date(e.ends_at) : new Date(new Date(e.starts_at).getTime() + 2 * 3600e3));

const VIEW_KEY = 'fbteam.view';
const dayOf = (e) => ymd(new Date(e.starts_at));
const MONTH_NAMES = ['Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function render() {
  S.ui.view ||= localStorage.getItem(VIEW_KEY) || 'list';
  S.ui.calOff ||= 0;
  const now = new Date();
  const adm = isAdmin();
  const diff = tzDiffHours(now);
  const tzNote = diff ? `<div class="tz-note">Alle Uhrzeiten in österreichischer Zeit. Dein Handy geht gerade ${Math.abs(diff)} h ${diff > 0 ? 'vor' : 'nach'}.</div>` : '';
  const seg = `<div class="viewseg" role="tablist">${[['list', 'Liste'], ['week', 'Woche'], ['month', 'Monat']].map(([k, l]) =>
    `<button role="tab" aria-selected="${S.ui.view === k}" class="${S.ui.view === k ? 'on' : ''}" data-act="setView" data-v="${k}">${l}</button>`).join('')}</div>`;
  const add = adm ? '<button class="link" data-act="newEvent">+ Termin</button>' : '';
  const body = S.ui.view === 'week' ? weekView(now, add) : S.ui.view === 'month' ? monthView(now, add) : listView(now, add);
  return `${tzNote}${S.ui.view === 'list' ? renderWeek() : ''}${seg}${body}`;
}

function listView(now, add) {
  const evs = S.data.events;
  const upcoming = evs.filter((e) => endOf(e) > now);
  const past = evs.filter((e) => endOf(e) <= now && now - new Date(e.starts_at) < 21 * 864e5).reverse();
  const needConfirm = isAdmin() ? past.filter((e) => e.kind === 'training' && !e.cancelled && !e.attendance_confirmed).length : 0;
  return `<div class="section-title"><span class="grow">Kommende Termine</span>${add}</div>
    ${upcoming.length ? upcoming.map((e) => card(e, now)).join('') : '<div class="card empty">Noch keine Termine eingetragen.</div>'}
    ${past.length ? `<div class="section-title"><button class="link" data-act="toggle" data-key="past">${S.ui.open.has('past') ? 'Vergangene ausblenden' : 'Letzte 3 Wochen anzeigen'}</button>
      ${needConfirm ? `<span class="badge cancel" style="margin-left:auto">${needConfirm} × Anwesenheit offen</span>` : ''}</div>
      ${S.ui.open.has('past') ? past.map((e) => card(e, now, true)).join('') : ''}` : ''}`;
}

const nav = (label, sub) => `<div class="calnav">
  <button class="icon-btn" data-act="calNav" data-d="-1" aria-label="zurück">‹</button>
  <button class="grow calnav-t" data-act="calNav" data-d="0"><div>${label}</div>${sub ? `<div class="small dim">${sub}</div>` : ''}</button>
  <button class="icon-btn" data-act="calNav" data-d="1" aria-label="weiter">›</button></div>`;

function dayCards(day, now) {
  const list = S.data.events.filter((e) => dayOf(e) === day);
  return list.map((e) => card(e, now, endOf(e) <= now)).join('');
}

function weekView(now, add) {
  const ws = addDays(weekStart(now), 7 * S.ui.calOff);
  const today = ymd(now);
  const label = S.ui.calOff === 0 ? 'Diese Woche' : S.ui.calOff === 1 ? 'Nächste Woche' : S.ui.calOff === -1 ? 'Letzte Woche' : 'KW ' + isoWeek(parseYmd(ws));
  let html = '';
  for (let i = 0; i < 7; i++) {
    const day = addDays(ws, i);
    const p = parseYmd(day);
    const cards = dayCards(day, now);
    html += `<div class="calday${day === today ? ' today' : ''}"><div class="calday-t">${DAYS[p.getDay()]} ${p.getDate()}. ${MONTHS[p.getMonth()]}${day === today ? ' · heute' : ''}</div>
      ${cards || '<div class="calday-empty">frei</div>'}</div>`;
  }
  return `<div class="section-title"><span class="grow">Woche</span>${add}</div>${nav(label, `KW ${isoWeek(parseYmd(ws))} · ${weekLabel(ws)}`)}${html}`;
}

function monthView(now, add) {
  const p = vparts(now);
  const idx = p.y * 12 + (p.mo - 1) + S.ui.calOff;
  const y = Math.floor(idx / 12); const m = idx % 12;
  const first = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const start = addDays(first, -((parseYmd(first).getDay() + 6) % 7));
  const today = ymd(now);
  const byDay = new Map();
  for (const e of S.data.events) { const d = dayOf(e); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(e); }
  if (!S.ui.day || S.ui.day.slice(0, 7) !== first.slice(0, 7)) S.ui.day = today.slice(0, 7) === first.slice(0, 7) ? today : first;
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const day = addDays(start, i);
    if (i >= 35 && day.slice(0, 7) !== first.slice(0, 7)) break;
    const evs = byDay.get(day) || [];
    const other = day.slice(0, 7) !== first.slice(0, 7);
    cells += `<button class="mcell${other ? ' other' : ''}${day === today ? ' today' : ''}${day === S.ui.day ? ' sel' : ''}" data-act="pickDay" data-day="${day}" aria-label="${day}${evs.length ? ', ' + evs.length + ' Termine' : ''}">
      <span class="n">${parseYmd(day).getDate()}</span>
      <span class="dots">${evs.slice(0, 3).map((e) => `<i class="k-${e.cancelled ? 'cancel' : e.kind}"></i>`).join('')}</span></button>`;
  }
  const sel = parseYmd(S.ui.day);
  const cards = dayCards(S.ui.day, now);
  return `<div class="section-title"><span class="grow">Monat</span>${add}</div>
    ${nav(`${MONTH_NAMES[m]} ${y}`, '')}
    <div class="card mgrid">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<div class="mh">${d}</div>`).join('')}${cells}</div>
    <div class="legend small dim">${['training', 'spiel', 'turnier', 'event'].map((k) => `<span><i class="k-${k}"></i>${KIND[k]}</span>`).join('')}</div>
    <div class="section-title">${DAYS[sel.getDay()]}, ${sel.getDate()}. ${MONTHS[sel.getMonth()]}</div>
    ${cards || '<div class="card empty">An dem Tag ist nichts.</div>'}`;
}

function card(e, now, isPast = false) {
  const st = settings();
  const d = new Date(e.starts_at);
  const end = e.ends_at ? new Date(e.ends_at) : null;
  const adm = isAdmin();
  const rs = S.data.rsvps.filter((r) => r.event === e.id);
  const mine = rs.find((r) => r.player === S.me);
  const dl = deadlineOf(e, st);
  const closed = now > dl;
  const canAnswer = !e.cancelled && !isPast && S.me && (!closed || adm);
  const players = activePlayers();
  // Trainer zählen nicht mit, sie stehen in einer eigenen Zeile
  const prs = rs.filter((r) => !isTrainer(r.player));
  const yes = prs.filter((r) => r.status === 'yes');
  const no = prs.filter((r) => r.status === 'no');
  const maybe = prs.filter((r) => r.status === 'maybe');
  const answered = new Set(rs.filter((r) => r.status).map((r) => r.player));
  const open = players.filter((p) => !answered.has(p.id));
  const title = e.title || KIND[e.kind];
  const meta = [`${dayDate(d)} · ${hm(d)}${end ? '–' + hm(end) : ''}`, e.location].filter(Boolean).map(esc).join(' · ');
  const whoKey = 'who:' + e.id;
  const min = Number(st.minPlayers || 5);

  let deadlineLine = '';
  if (!e.cancelled && !isPast) {
    deadlineLine = closed
      ? `<div class="deadline closed">${lock}<span>Frist abgelaufen${adm ? ' (du kannst als Admin noch ändern)' : `, melde dich bei ${esc(st.contact || 'dem Trainer')}`}</span></div>`
      : `<div class="deadline">${clock}<span>Zu-/Absagen bis ${fmtWhen(dl)} · noch ${fmtLeft(dl - now)}</span></div>`;
  }

  const btn = (s, label) => `<button class="${s}${mine?.status === s ? ' on' : ''}" data-act="rsvp" data-ev="${e.id}" data-st="${s}" ${canAnswer ? '' : 'disabled'} aria-pressed="${mine?.status === s}">${label}</button>`;

  const isAttendance = isPast && e.kind === 'training' && !e.cancelled;
  return `<article class="card${e.cancelled ? ' muted' : ''}">
    <div class="ev-head">
      <div class="ev-date"><div class="m">${MONTHS[vparts(d).mo - 1]}</div><div class="d">${vparts(d).d}</div></div>
      <div class="grow">
        <div class="ev-title"><span class="badge ${e.kind}">${KIND[e.kind]}</span>${e.home && isGame(e) ? '<span class="badge gray">Heim</span>' : ''}${e.cancelled ? '<span class="badge cancel">Abgesagt</span>' : ''}${e.kind === 'training' && !e.title ? '' : esc(title)}</div>
        <div class="ev-meta">${meta}</div>
        ${e.meet ? `<div class="ev-meta">Treffpunkt: ${esc(e.meet)}</div>` : ''}
        ${e.note ? `<div class="ev-meta">${esc(e.note)}</div>` : ''}
      </div>
      ${adm ? `<button class="icon-btn" data-act="editEvent" data-ev="${e.id}" aria-label="Termin bearbeiten">⋯</button>` : ''}
    </div>
    ${isPast ? '' : `<div class="rsvp">${btn('yes', 'Dabei')}${btn('no', 'Nicht dabei')}${btn('maybe', '?')}</div>`}
    ${mine?.status === 'no' && mine.reason ? `<div class="small dim mt">Dein Grund: ${esc(mine.reason)}</div>` : ''}
    ${deadlineLine}
    ${!e.cancelled && !isPast ? proposals(e, now) : ''}
    ${!e.cancelled && !isPast && isGame(e) && yes.length < min ? `<div class="warn">Erst ${yes.length} Zusage${yes.length === 1 ? '' : 'n'}, mindestens ${min} nötig</div>` : ''}
    ${isAttendance ? attendanceLine(e) : ''}
    <button class="counts${S.ui.open.has(whoKey) ? ' open' : ''}" data-act="toggle" data-key="${whoKey}" aria-expanded="${S.ui.open.has(whoKey)}">
      <span class="c-yes">${yes.length} dabei</span><span class="c-no">${no.length} nicht</span>
      ${maybe.length ? `<span class="c-open">${maybe.length} ?</span>` : ''}<span class="c-open">${open.length} offen</span><span class="chev">›</span>
    </button>
    ${S.ui.open.has(whoKey) ? whoList(e, yes, no, maybe, open) : ''}
    ${e.cancelled ? '' : trainerLine(e, rs)}
    ${!e.cancelled && !isPast && e.kind !== 'training' ? rides(e) : ''}
    ${!e.cancelled && !isPast ? eventTasks(e) : ''}
  </article>`;
}

/** „Trainer: Hans ✓ · Maria ✗ · Sepp ?“ – sichtbar, aber nicht mitgezählt */
function trainerLine(e, rs) {
  const ts = activeTrainers();
  if (!ts.length) return '';
  const adm = isAdmin();
  const mark = { yes: ['✓', 'yes'], no: ['✗', 'no'], maybe: ['?', ''] };
  return `<div class="trainers small"><span class="dim">Trainer</span>${ts.map((t) => {
    const r = rs.find((x) => x.player === t.id);
    const [m, cls] = mark[r?.status] || ['–', 'none'];
    const tag = adm ? 'button' : 'span';
    return `<${tag} class="tr ${cls}${t.id === S.me ? ' me' : ''}" ${adm ? `data-act="adminRsvp" data-ev="${e.id}" data-p="${t.id}"` : ''} title="${r?.status === 'no' && r.reason ? esc(r.reason) : ''}">${esc(t.name)} <b>${m}</b></${tag}>`;
  }).join('')}</div>`;
}

const diffLabel = (from, to) => {
  const m = Math.round((new Date(to) - new Date(from)) / 60000);
  if (!m) return 'gleiche Zeit';
  const a = Math.abs(m); const t = a % 60 ? (a >= 60 ? `${Math.floor(a / 60)} h ${a % 60} min` : `${a} min`) : `${a / 60} h`;
  return `${t} ${m < 0 ? 'früher' : 'später'}`;
};

/** Wer muss einem Vorschlag zustimmen? Alle Aktiven (auch Trainer), die nicht abgesagt haben, außer dem Vorschlagenden. */
export function proposalVoters(x) {
  const no = new Set(S.data.rsvps.filter((r) => r.event === x.event && r.status === 'no').map((r) => r.player));
  return S.data.players.filter((p) => p.active && p.id !== x.player && !no.has(p.id));
}

/** Offene Zeit-Vorschläge mit Abstimmung + „Andere Zeit vorschlagen“ */
function proposals(e, now) {
  const list = (S.data.proposals || []).filter((x) => x.event === e.id && x.status === 'pending');
  const started = new Date(e.starts_at) <= now;
  const adm = isAdmin();
  const mineOpen = list.some((x) => x.player === S.me);
  const votes = S.data.proposalVotes || [];
  const rows = list.map((x) => {
    const st = new Date(x.new_start);
    const need = proposalVoters(x);
    const vs = votes.filter((v) => v.proposal === x.id);
    const okIds = new Set(vs.filter((v) => v.ok).map((v) => v.player));
    const against = vs.filter((v) => !v.ok && need.some((p) => p.id === v.player));
    const yesN = need.filter((p) => okIds.has(p.id)).length;
    const missing = need.filter((p) => !vs.some((v) => v.player === p.id));
    const myVote = vs.find((v) => v.player === S.me);
    const iNeed = S.me && need.some((p) => p.id === S.me);
    const key = 'pv:' + x.id;
    const pct = need.length ? Math.round((yesN / need.length) * 100) : 0;
    return `<div class="prop">
      <div class="grow" style="min-width:0;flex-basis:100%"><b>${esc(playerName(x.player))}</b> schlägt <b>${hm(st)}${x.new_end ? '–' + hm(new Date(x.new_end)) : ''}</b> vor
        <span class="dim">(${diffLabel(e.starts_at, x.new_start)})</span>${x.note ? `<div class="small dim">${esc(x.note)}</div>` : ''}
        <button class="link small prop-prog" data-act="toggle" data-key="${key}">
          <span class="bar"><i style="width:${pct}%"></i></span>${yesN} von ${need.length} einverstanden${against.length ? ` · <span class="red">${against.length} dagegen</span>` : ''}
        </button>
        ${S.ui.open.has(key) ? `<div class="small dim" style="margin-top:4px">
          ${okIds.size ? `<div>✓ ${need.filter((p) => okIds.has(p.id)).map((p) => esc(p.name)).join(', ')}</div>` : ''}
          ${against.length ? `<div class="red">✗ ${against.map((v) => esc(playerName(v.player))).join(', ')}</div>` : ''}
          ${missing.length ? `<div>Fehlt noch: ${missing.map((p) => esc(p.name)).join(', ')}</div>` : ''}</div>` : ''}
      </div>
      ${iNeed ? `<div class="row" style="gap:6px">
          <button class="btn sm${myVote?.ok === true ? ' primary' : ''}" data-act="voteProposal" data-id="${x.id}" data-ok="1" aria-pressed="${myVote?.ok === true}">Passt mir</button>
          <button class="btn sm${myVote?.ok === false ? ' danger' : ''}" data-act="voteProposal" data-id="${x.id}" data-ok="0" aria-pressed="${myVote?.ok === false}">Passt nicht</button></div>` : ''}
      ${x.player === S.me ? '<button class="btn sm" data-act="withdrawProposal" data-ev="' + e.id + '">Zurückziehen</button>' : ''}
      ${adm ? `<div class="row" style="gap:6px"><button class="btn sm primary" data-act="decideProposal" data-id="${x.id}" data-ok="1">Für alle annehmen</button><button class="btn sm" data-act="decideProposal" data-id="${x.id}" data-ok="0">Ablehnen</button></div>` : ''}
    </div>`;
  }).join('');
  const link = !started && S.me && !mineOpen ? `<button class="link small prop-link" data-act="propose" data-ev="${e.id}">Andere Uhrzeit vorschlagen</button>` : '';
  if (!rows && !link) return '';
  return `${rows ? `<div class="sub props"><div class="sub-t">Zeit-Vorschläge · gilt, wenn alle einverstanden sind</div>${rows}</div>` : ''}${link}`;
}

function attendanceLine(e) {
  const adm = isAdmin();
  return `<div class="row mt small">
    <span class="grow dim">${e.attendance_confirmed ? '✓ Anwesenheit bestätigt' : 'Anwesenheit noch nicht bestätigt'}</span>
    ${adm ? `<button class="btn sm" data-act="attendance" data-ev="${e.id}">${e.attendance_confirmed ? 'Ändern' : 'Bestätigen'}</button>` : ''}
  </div>`;
}

function whoList(e, yes, no, maybe, open) {
  const adm = isAdmin();
  const chip = (pid, cls, extra = '') => {
    const tag = adm ? 'button' : 'span';
    return `<${tag} class="chip ${cls}${pid === S.me ? ' me' : ''}" ${adm ? `data-act="adminRsvp" data-ev="${e.id}" data-p="${pid}"` : ''}>${esc(playerName(pid))}${extra}</${tag}>`;
  };
  const grp = (t, items) => (items.length ? `<div class="grp"><div class="grp-t">${t}</div><div class="chips">${items.join('')}</div></div>` : '');
  return `<div class="who">
    ${grp('Dabei', yes.map((r) => chip(r.player, 'yes')))}
    ${grp('Nicht dabei', no.map((r) => chip(r.player, 'no', r.reason ? ` <span class="r">· ${esc(r.reason)}</span>` : '')))}
    ${grp('Vielleicht', maybe.map((r) => chip(r.player, '')))}
    ${grp('Noch keine Antwort', open.map((p) => chip(p.id, '')))}
    ${adm ? '<div class="small dimmer mt">Als Admin: Namen antippen, um für jemanden zu ändern.</div>' : ''}
  </div>`;
}

function rides(e) {
  const list = S.data.rides.filter((d) => d.event === e.id);
  const seats = S.data.seats;
  const key = 'rides:' + e.id;
  const amDriver = list.some((d) => d.driver === S.me);
  const myRide = list.find((d) => seats.some((s) => s.ride === d.id && s.player === S.me));
  const yes = S.data.rsvps.filter((r) => r.event === e.id && r.status === 'yes').map((r) => r.player);
  const covered = new Set([...list.map((d) => d.driver), ...seats.filter((s) => list.some((d) => d.id === s.ride)).map((s) => s.player)]);
  const without = yes.filter((p) => !covered.has(p));
  const free = list.reduce((n, d) => n + d.seats - seats.filter((s) => s.ride === d.id).length, 0);
  const isOpen = S.ui.open.has(key);
  return `<div class="sub">
    <button class="sub-t counts${isOpen ? ' open' : ''}" style="margin:0;padding:0;border:0" data-act="toggle" data-key="${key}">
      Fahrgemeinschaft · ${list.length} Auto${list.length === 1 ? '' : 's'}, ${free} frei${myRide ? ' · du fährst mit ' + esc(playerName(myRide.driver)) : amDriver ? ' · du fährst' : ''}<span class="chev">›</span>
    </button>
    ${isOpen ? `
      ${list.map((d) => {
        const pass = seats.filter((s) => s.ride === d.id);
        const left = d.seats - pass.length;
        const inIt = pass.some((s) => s.player === S.me);
        const mineD = d.driver === S.me;
        return `<div class="ride">
          <div class="grow"><div><b>${esc(playerName(d.driver))}</b>${d.from_text ? ` <span class="dim">ab ${esc(d.from_text)}</span>` : ''}
            <span class="seats">${'<i class="t"></i>'.repeat(pass.length)}${'<i></i>'.repeat(Math.max(0, left))}</span></div>
            <div class="small dim">${pass.length ? 'Mit: ' + pass.map((s) => esc(playerName(s.player))).join(', ') : 'Noch niemand dabei'}</div></div>
          ${mineD ? `<button class="btn sm" data-act="offerRide" data-ev="${e.id}">Ändern</button>`
            : inIt ? `<button class="btn sm danger" data-act="joinRide" data-ride="${d.id}" data-join="0">Aussteigen</button>`
            : left > 0 && S.me ? `<button class="btn sm" data-act="joinRide" data-ride="${d.id}" data-join="1">Mitfahren</button>`
            : '<span class="small dimmer">voll</span>'}
        </div>`;
      }).join('') || '<div class="small dim">Noch niemand fährt.</div>'}
      ${without.length ? `<div class="small dim mt">Zugesagt, aber noch ohne Fahrt: ${without.map((p) => esc(playerName(p))).join(', ')}</div>` : ''}
      ${!amDriver && S.me ? `<button class="btn sm mt" data-act="offerRide" data-ev="${e.id}">Ich fahre und nehme Leute mit</button>` : ''}
    ` : ''}
  </div>`;
}

function eventTasks(e) {
  const tpl = templates().filter((t) => t.scope !== 'week' && taskFits(t, e));
  if (!tpl.length) return '';
  const adm = isAdmin();
  return `<div class="sub"><div class="sub-t">Aufgaben</div>
    ${tpl.map((t) => {
      const k = S.data.tasks.find((x) => x.template === t.id && x.event === e.id);
      const who = k?.player;
      return `<div class="task">
        <span class="grow">${esc(t.name)}</span>
        ${adm ? `<button class="link who-tag${who ? (who === S.me ? ' me' : '') : ' open'}" data-act="assignTask" data-tpl="${t.id}" data-ev="${e.id}">${who ? esc(playerName(who)) : 'offen'}</button>`
          : `<span class="who-tag${who ? (who === S.me ? ' me' : '') : ' open'}">${who ? esc(playerName(who)) : 'offen'}</span>`}
        ${!S.me ? '' : who === S.me ? `<button class="btn sm danger" data-act="takeTask" data-tpl="${t.id}" data-ev="${e.id}" data-take="0">Abgeben</button>`
          : !who ? `<button class="btn sm" data-act="takeTask" data-tpl="${t.id}" data-ev="${e.id}" data-take="1">Übernehme ich</button>` : ''}
      </div>`;
    }).join('')}
  </div>`;
}

const ev = (id) => S.data.events.find((e) => e.id === id);

function reasonSheet(e, pid, onDone) {
  const r = S.data.rsvps.find((x) => x.event === e.id && x.player === pid);
  sheet('Absagen: ' + (e.title || KIND[e.kind]), `
    <p class="small dim" style="margin-top:-6px">Grund (optional, sehen alle im Team)</p>
    <div class="chips" style="margin-bottom:12px">${REASONS.map((x) => `<label class="chip"><input type="radio" name="r" value="${x}" style="display:none" ${r?.reason === x ? 'checked' : ''}>${x}</label>`).join('')}</div>
    <label class="field"><span>oder eigener Grund</span><input name="own" maxlength="80" value="${esc(REASONS.includes(r?.reason) ? '' : r?.reason || '')}"></label>`,
  {
    submit: 'Absagen',
    onSubmit: (f) => {
      const fd = new FormData(f);
      return onDone(String(fd.get('own') || '').trim() || fd.get('r') || '');
    },
  });
  // Auswahl sichtbar machen
  document.querySelectorAll('.sheet .chips label').forEach((l) => {
    const inp = l.querySelector('input');
    const sync = () => document.querySelectorAll('.sheet .chips label').forEach((x) => x.classList.toggle('no', x.querySelector('input').checked));
    inp.addEventListener('change', sync); sync();
  });
}

export const actions = {
  rsvp(el) {
    const e = ev(el.dataset.ev); const s = el.dataset.st;
    const mine = S.data.rsvps.find((r) => r.event === e.id && r.player === S.me);
    if (mine?.status === s) return act(api.rsvp(S.auth, e.id, S.me, null), 'Antwort zurückgenommen');
    if (s === 'no') return reasonSheet(e, S.me, (reason) => act(api.rsvp(S.auth, e.id, S.me, 'no', reason), 'Abgesagt'));
    return act(api.rsvp(S.auth, e.id, S.me, s), s === 'yes' ? 'Zugesagt' : 'Gespeichert');
  },
  adminRsvp(el) {
    const e = ev(el.dataset.ev); const pid = el.dataset.p;
    const r = S.data.rsvps.find((x) => x.event === e.id && x.player === pid);
    const opt = (v, l) => `<label class="list-row"><span class="grow">${l}</span><input type="radio" name="s" value="${v}" ${(r?.status || '') === v ? 'checked' : ''}></label>`;
    sheet(playerName(pid), `<div class="card flat">${opt('yes', 'Dabei')}${opt('no', 'Nicht dabei')}${opt('maybe', 'Vielleicht')}${opt('', 'Keine Antwort')}</div>
      <label class="field mt"><span>Grund bei Absage</span><input name="reason" maxlength="80" value="${esc(r?.reason || '')}"></label>`, {
      onSubmit: (f) => {
        const fd = new FormData(f); const s = fd.get('s') || null;
        return act(api.rsvp(S.auth, e.id, pid, s, String(fd.get('reason') || '')), 'Geändert');
      },
    });
  },
  offerRide(el) {
    const e = ev(el.dataset.ev);
    const d = S.data.rides.find((x) => x.event === e.id && x.driver === S.me);
    sheet('Ich fahre', `
      <label class="field"><span>Freie Plätze</span><input name="seats" type="number" min="1" max="8" value="${d?.seats || 3}" required></label>
      <label class="field"><span>Abfahrt von (optional)</span><input name="from" maxlength="80" placeholder="z. B. Hauptplatz, 12:30" value="${esc(d?.from_text || '')}"></label>`, {
      submit: d ? 'Speichern' : 'Anbieten',
      danger: d ? 'Ich fahre doch nicht' : null,
      onDanger: () => act(api.rideOffer(S.auth, e.id, S.me, 0, ''), 'Fahrt entfernt'),
      onSubmit: (f) => {
        const fd = new FormData(f);
        return act(api.rideOffer(S.auth, e.id, S.me, Number(fd.get('seats')), String(fd.get('from') || '')), 'Fahrt eingetragen');
      },
    });
  },
  joinRide(el) {
    const join = el.dataset.join === '1';
    act(api.rideJoin(S.auth, el.dataset.ride, S.me, join), join ? 'Du fährst mit' : 'Ausgestiegen');
  },
  takeTask(el) {
    const take = el.dataset.take === '1';
    act(api.taskTake(S.auth, el.dataset.tpl, el.dataset.ev || null, el.dataset.week || null, S.me, take), take ? 'Übernommen, danke!' : 'Abgegeben');
  },
  assignTask(el) {
    const t = templates().find((x) => x.id === el.dataset.tpl);
    const cur = S.data.tasks.find((x) => x.template === t.id && (el.dataset.ev ? x.event === el.dataset.ev : x.week_start === el.dataset.week));
    sheet(t.name + ' einteilen', `<label class="field"><span>Zuständig</span><select name="p">
      <option value="">— offen —</option>
      ${activePlayers().map((p) => `<option value="${p.id}" ${cur?.player === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
    </select></label>`, {
      onSubmit: (f) => act(api.admin(S.auth, 'task_assign', { template: t.id, event: el.dataset.ev || null, week: el.dataset.week || null, player: new FormData(f).get('p') || null }), 'Eingeteilt'),
    });
  },
  propose(el) {
    const e = ev(el.dataset.ev);
    const st = new Date(e.starts_at); const en = e.ends_at ? new Date(e.ends_at) : null;
    sheet('Andere Uhrzeit vorschlagen', `
      <p class="small dim" style="margin-top:-6px">${esc(e.title || KIND[e.kind])} · ${dayDate(st)}, geplant ${hm(st)}${en ? '–' + hm(en) : ''} Uhr.<br>Alle im Team stimmen ab. Sind alle einverstanden (außer wer abgesagt hat), gilt die neue Uhrzeit. Der Trainer kann ihn auch direkt annehmen.</p>
      <div class="chips" style="margin-bottom:12px">${[-60, -30, -15, 15, 30, 60].map((m) => `<button type="button" class="chip" data-shift="${m}">${m > 0 ? '+' : '−'}${Math.abs(m)} min</button>`).join('')}</div>
      <div class="grid2">
        <label class="field"><span>Neuer Beginn</span><input name="start" type="time" required value="${hm(st)}"></label>
        <label class="field"><span>Ende (optional)</span><input name="end" type="time" placeholder="gleich lang"></label>
      </div>
      <label class="field"><span>Warum? (optional)</span><input name="note" maxlength="120" placeholder="z. B. Arbeit bis 18 Uhr"></label>`, {
      submit: 'Vorschlag senden',
      onSubmit: (f) => {
        const fd = new FormData(f);
        const day = ymd(st);
        const ns = viennaDate(day, fd.get('start'));
        let ne = fd.get('end') ? viennaDate(day, fd.get('end')) : null;
        if (ne && ne <= ns) ne = viennaDate(addDays(day, 1), fd.get('end'));
        if (ns.getTime() === st.getTime() && !ne) { toast('Das ist dieselbe Uhrzeit'); return false; }
        return act(api.propose(S.auth, e.id, S.me, ns.toISOString(), ne ? ne.toISOString() : null, String(fd.get('note') || '').trim()), 'Vorschlag gesendet');
      },
    });
    const inp = document.querySelector('.sheet input[name="start"]');
    document.querySelectorAll('.sheet [data-shift]').forEach((b) => b.addEventListener('click', () => {
      const d = new Date(st.getTime() + Number(b.dataset.shift) * 60000); inp.value = hm(d);
    }));
  },
  async voteProposal(el) {
    const ok = el.dataset.ok === '1';
    const mine = (S.data.proposalVotes || []).find((v) => v.proposal === el.dataset.id && v.player === S.me);
    const val = mine && mine.ok === ok ? null : ok; // nochmal tippen = Stimme zurücknehmen
    let accepted = false;
    const done = await act(api.proposalVote(S.auth, el.dataset.id, S.me, val).then((r) => { accepted = r?.accepted; }));
    if (done) toast(accepted ? 'Alle einverstanden: neue Uhrzeit gilt' : val === null ? 'Stimme zurückgenommen' : ok ? 'Du bist einverstanden' : 'Du bist dagegen');
  },
  withdrawProposal(el) { act(api.propose(S.auth, el.dataset.ev, S.me, null, null, ''), 'Vorschlag zurückgezogen'); },
  decideProposal(el) {
    const ok = el.dataset.ok === '1';
    const x = S.data.proposals.find((y) => y.id === el.dataset.id);
    if (ok && !confirm(`Termin für alle auf ${hm(new Date(x.new_start))} Uhr verschieben, auch wenn noch nicht alle zugestimmt haben? Alle bekommen eine Nachricht.`)) return;
    act(api.admin(S.auth, 'proposal_decide', { id: el.dataset.id, accept: ok }), ok ? 'Uhrzeit geändert' : 'Abgelehnt');
  },
  setView(el) { S.ui.view = el.dataset.v; S.ui.calOff = 0; localStorage.setItem(VIEW_KEY, S.ui.view); rerender(); },
  calNav(el) { const d = Number(el.dataset.d); S.ui.calOff = d === 0 ? 0 : S.ui.calOff + d; if (d === 0) S.ui.day = null; rerender(); },
  pickDay(el) {
    const day = el.dataset.day;
    const p = vparts(new Date()); const [y, m] = day.split('-').map(Number);
    S.ui.calOff = (y * 12 + m - 1) - (p.y * 12 + p.mo - 1);
    S.ui.day = day; rerender();
  },
  newEvent() { openEventForm(null); },
  editEvent(el) { openEventForm(ev(el.dataset.ev)); },
  attendance(el) { openAttendance(ev(el.dataset.ev)); },
};

