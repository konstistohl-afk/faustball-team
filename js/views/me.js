// „Ich“: eigene Aufgaben & Fahrten, Person wechseln, Admin-PIN, abmelden.
import { S, isAdmin, settings, playerName, templates, setMe, setAuth, load, logout, render as rerender, activePlayers, activeTrainers } from '../app.js';
import { DEMO } from '../api.js';
import * as push from '../push.js';
import { esc, sheet, toast } from '../ui.js';
import { weekStart, weekLabel, dayDate, hm, ymd, KIND } from '../dates.js';

export function render() {
  const now = new Date();
  const ws = weekStart();
  const tpl = new Map(templates().map((t) => [t.id, t]));
  const evById = new Map(S.data.events.map((e) => [e.id, e]));
  const myTasks = S.data.tasks.filter((k) => k.player === S.me && tpl.has(k.template))
    .map((k) => {
      const e = k.event ? evById.get(k.event) : null;
      return { k, when: e ? ymd(new Date(e.starts_at)) : k.week_start, label: e ? `${dayDate(new Date(e.starts_at))} · ${e.title || KIND[e.kind]}` : 'Woche ' + weekLabel(k.week_start) };
    })
    .filter((x) => x.when >= ws && (!x.k.event || new Date(evById.get(x.k.event).starts_at) > now))
    .sort((a, b) => a.when.localeCompare(b.when));
  const myRides = S.data.rides.filter((d) => d.driver === S.me || S.data.seats.some((s) => s.ride === d.id && s.player === S.me))
    .map((d) => ({ d, e: evById.get(d.event) })).filter((x) => x.e && new Date(x.e.starts_at) > now);

  return `
  <div class="section-title">Du bist</div>
  <div class="card row">
    <span class="grow strong" style="font-size:18px">${S.me ? esc(playerName(S.me)) : '<span class="dim">nur Admin</span>'}</span>
    <button class="btn sm" data-act="switchMe">Wechseln</button>
  </div>
  ${S.me ? `<div class="section-title">Deine Aufgaben</div>
  <div class="card flat">${myTasks.map((x) => `<div class="list-row"><span class="grow">${esc(tpl.get(x.k.template).name)}<br><span class="small dim">${esc(x.label)}</span></span></div>`).join('') || '<div class="empty">Gerade nichts zu tun.</div>'}</div>
  ${myRides.length ? `<div class="section-title">Deine Fahrten</div><div class="card flat">${myRides.map(({ d, e }) => `<div class="list-row"><span class="grow">${esc(e.title || KIND[e.kind])}<br><span class="small dim">${dayDate(new Date(e.starts_at))} ${hm(new Date(e.starts_at))} · ${d.driver === S.me ? 'du fährst' : 'bei ' + esc(playerName(d.driver))}</span></span></div>`).join('')}</div>` : ''}` : ''}
  <div class="section-title">Benachrichtigungen</div>
  ${pushBox()}
  <div class="section-title">Zugang</div>
  <div class="card flat">
    ${isAdmin() ? '<div class="list-row"><span class="grow">Admin-Rechte aktiv</span><span class="badge spiel">Admin</span></div>'
      : '<button class="list-row link" style="width:100%;text-align:left;border:0" data-act="adminLogin">Admin-PIN eingeben</button>'}
    <button class="list-row link red" style="width:100%;text-align:left;border-left:0;border-right:0;border-bottom:0" data-act="signOut">Auf diesem Gerät abmelden</button>
    ${DEMO ? '<button class="list-row link red" style="width:100%;text-align:left;border-left:0;border-right:0;border-bottom:0" data-act="resetDemo">Demo-Daten zurücksetzen</button>' : ''}
  </div>
  <p class="small dimmer center">Hell/Dunkel folgt automatisch deinem Handy.<br>Tipp: „Zum Home-Bildschirm“ hinzufügen, dann ist es wie eine App.</p>`;
}

// Push-Status wird asynchron ermittelt und dann neu gezeichnet
let pst = null;
async function refreshPush() {
  const n = await push.status().catch(() => 'unsupported');
  if (n !== pst) { pst = n; if (S.tab === 'ich') rerender(); }
}

function pushBox() {
  if (pst === null) { refreshPush(); return '<div class="card notif-hint">prüfe …</div>'; }
  const p = push.prefs();
  const msg = {
    demo: 'In der Demo gibt es keine Benachrichtigungen.',
    'ios-browser': 'Am iPhone gehen Benachrichtigungen nur in der App am Home-Bildschirm: in Safari „Teilen → Zum Home-Bildschirm“, dann die App von dort öffnen und hier einschalten.',
    unsupported: 'Dieser Browser kann keine Benachrichtigungen.',
    denied: 'Benachrichtigungen sind blockiert. Am iPhone: Einstellungen → Mitteilungen → Faustball → Mitteilungen erlauben. Danach hier nochmal einschalten.',
  }[pst];
  if (msg) return `<div class="card notif-hint">${msg}${pst === 'denied' ? '<br><button class="btn sm mt" data-act="pushOn">Nochmal versuchen</button>' : ''}</div>`;
  if (pst === 'off') return `<div class="card">
    <p class="small dim" style="margin:0 0 10px">Erinnerung, wenn du noch nicht abgestimmt hast, kurz vor dem Training und wenn sich eine Uhrzeit ändert.</p>
    <button class="btn primary block" data-act="pushOn">Benachrichtigungen einschalten</button></div>`;
  const row = (k, t, d) => `<label class="list-row"><span class="grow">${t}<br><span class="small dim">${d}</span></span>
    <span class="switch"><input type="checkbox" data-change="pushPref" data-k="${k}" ${p[k] ? 'checked' : ''}><span></span></span></label>`;
  return `<div class="card flat">
    ${S.me ? row('vote', 'Noch abstimmen', `${settings().remindVoteHours ?? 12} h bevor die Frist abläuft, falls du noch nicht geantwortet hast`) : ''}
    ${S.me ? row('start', 'Termin-Erinnerung', `${settings().remindStartHours ?? 3} h vor Beginn, außer du hast abgesagt`) : ''}
    ${row('news', 'Änderungen', 'Zeit-Vorschläge aus dem Team, angenommen/abgelehnt, neue Uhrzeit')}
    <button class="list-row link red" style="width:100%;text-align:left;border-left:0;border-right:0;border-bottom:0" data-act="pushOff">Auf diesem Gerät ausschalten</button>
  </div>`;
}

export const actions = {
  async pushOn() {
    try { await push.enable(S.auth, S.me || null); toast('Benachrichtigungen an'); }
    catch (e) { toast(e.code === 'push-denied' ? 'Nicht erlaubt. Bitte in den Einstellungen freigeben.' : 'Ging nicht: ' + (e.code || e.message)); }
    pst = null; rerender();
  },
  async pushOff() {
    await push.disable(S.auth).catch(() => {});
    pst = null; rerender(); toast('Benachrichtigungen aus');
  },
  async pushPref(el) {
    const p = { ...push.prefs(), [el.dataset.k]: el.checked };
    try { await push.resync(S.auth, S.me || null, p); } catch { toast('Konnte nicht speichern'); el.checked = !el.checked; }
  },
  switchMe() {
    const ps = [...activePlayers(), ...activeTrainers()];
    sheet('Wer bist du?', `<div class="card flat">${ps.map((p) => `<label class="list-row"><span class="grow">${esc(p.name)}${p.role === 'trainer' ? ' <span class="badge trainer">Trainer</span>' : ''}</span><input type="radio" name="p" value="${p.id}" ${p.id === S.me ? 'checked' : ''}></label>`).join('')}
      ${isAdmin() ? `<label class="list-row"><span class="grow dim">Ich spiele nicht mit (nur Admin)</span><input type="radio" name="p" value="" ${!S.me ? 'checked' : ''}></label>` : ''}</div>`, {
      onSubmit: (f) => { setMe(new FormData(f).get('p') || null); push.resync(S.auth, S.me || null).catch(() => {}); rerender(); },
    });
  },
  adminLogin() {
    sheet('Admin-PIN', '<input name="pin" class="pin-input" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="••••">', {
      submit: 'Anmelden',
      onSubmit: async (f) => {
        const old = S.auth.pin;
        setAuth(S.auth.code, f.pin.value.trim());
        await load({ quiet: true });
        if (!S.data?.admin) {
          setAuth(S.auth.code, old); await load({ quiet: true }); toast('Admin-PIN stimmt nicht'); return false;
        }
        toast('Admin-Rechte aktiv'); push.resync(S.auth, S.me || null).catch(() => {}); rerender();
      },
    });
  },
  signOut() { if (confirm('Abmelden? Du brauchst dann wieder die PIN.')) logout(); },
  async resetDemo() {
    const m = await import('../mock.js'); m.reset(); location.reload();
  },
};
