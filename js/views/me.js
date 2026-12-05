// „Ich“: eigene Aufgaben & Fahrten, Person wechseln, Admin-PIN, abmelden.
import { S, isAdmin, playerName, templates, setMe, setAuth, load, logout, render as rerender, activePlayers } from '../app.js';
import { DEMO } from '../api.js';
import { esc, sheet, toast } from '../ui.js';
import { weekStart, weekLabel, dayDate, hm, KIND } from '../dates.js';

export function render() {
  const now = new Date();
  const ws = weekStart();
  const tpl = new Map(templates().map((t) => [t.id, t]));
  const evById = new Map(S.data.events.map((e) => [e.id, e]));
  const myTasks = S.data.tasks.filter((k) => k.player === S.me && tpl.has(k.template))
    .map((k) => {
      const e = k.event ? evById.get(k.event) : null;
      return { k, when: e ? e.starts_at.slice(0, 10) : k.week_start, label: e ? `${dayDate(new Date(e.starts_at))} · ${e.title || KIND[e.kind]}` : 'Woche ' + weekLabel(k.week_start) };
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
  <div class="section-title">Zugang</div>
  <div class="card flat">
    ${isAdmin() ? '<div class="list-row"><span class="grow">Admin-Rechte aktiv</span><span class="badge spiel">Admin</span></div>'
      : '<button class="list-row link" style="width:100%;text-align:left;border:0" data-act="adminLogin">Admin-PIN eingeben</button>'}
    <button class="list-row link red" style="width:100%;text-align:left;border-left:0;border-right:0;border-bottom:0" data-act="signOut">Auf diesem Gerät abmelden</button>
    ${DEMO ? '<button class="list-row link red" style="width:100%;text-align:left;border-left:0;border-right:0;border-bottom:0" data-act="resetDemo">Demo-Daten zurücksetzen</button>' : ''}
  </div>
  <p class="small dimmer center">Hell/Dunkel folgt automatisch deinem Handy.<br>Tipp: „Zum Home-Bildschirm“ hinzufügen, dann ist es wie eine App.</p>`;
}

export const actions = {
  switchMe() {
    const ps = activePlayers();
    sheet('Wer bist du?', `<div class="card flat">${ps.map((p) => `<label class="list-row"><span class="grow">${esc(p.name)}</span><input type="radio" name="p" value="${p.id}" ${p.id === S.me ? 'checked' : ''}></label>`).join('')}
      ${isAdmin() ? `<label class="list-row"><span class="grow dim">Ich spiele nicht mit (nur Admin)</span><input type="radio" name="p" value="" ${!S.me ? 'checked' : ''}></label>` : ''}</div>`, {
      onSubmit: (f) => { setMe(new FormData(f).get('p') || null); rerender(); },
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
        toast('Admin-Rechte aktiv'); rerender();
      },
    });
  },
  signOut() { if (confirm('Abmelden? Du brauchst dann wieder die PIN.')) logout(); },
  async resetDemo() {
    const m = await import('../mock.js'); m.reset(); location.reload();
  },
};
