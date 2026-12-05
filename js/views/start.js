// Einstieg: nicht eingerichtet · neues Team · PIN · „Wer bist du?“
import { S, render, load, setAuth, setMe, setTab, activePlayers, activeTrainers, joinTeam } from '../app.js';
import { api, DEMO, errText } from '../api.js';
import { esc, toast } from '../ui.js';

const hero = (title, text) => `<div class="hero"><img class="logo" src="icons/icon-192.png" alt=""><h2>${esc(title)}</h2><p>${text}</p></div>`;
const demoUrl = () => location.pathname + '?demo=1';

export function notConfigured() {
  return hero('Faustball Team', 'Die App ist noch nicht mit der Datenbank verbunden.') + `
    <div class="card small dim">
      <ol style="margin:0;padding-left:18px;line-height:1.7">
        <li>In Supabase den Inhalt von <b>supabase.sql</b> im SQL-Editor ausführen.</li>
        <li>Project URL und anon-Key in <b>js/config.js</b> eintragen.</li>
        <li>Neu laden, dann Team anlegen.</li>
      </ol>
    </div>
    <a class="btn block primary" style="display:block;text-align:center;text-decoration:none" href="${demoUrl()}">Demo ausprobieren</a>`;
}

export function noTeam() {
  return hero('Team beitreten', 'Füg den Team-Link ein, den du in der Gruppe bekommen hast.') + `
    <form class="card" data-submit="joinTeam">
      <label class="field"><span>Team-Link</span><input name="link" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…github.io/faustball-team/?t=…"></label>
      <button class="btn primary block">Weiter</button>
    </form>
    <p class="small dim center" style="margin-top:-2px">Tipp fürs iPhone: Team-Link in Safari öffnen, dann „Teilen → Zum Home-Bildschirm“.<br>Die App kennt dann euer Team, du gibst nur einmal die PIN ein.</p>
    <div class="section-title" style="margin-top:28px">Trainer: neues Team</div>
    <form class="card" data-submit="createTeam">
      <label class="field"><span>Teamname</span><input name="name" required placeholder="z. B. ÖTB Drösing 1" maxlength="60"></label>
      <div class="grid2">
        <label class="field"><span>Spieler-PIN (für alle)</span><input name="pin" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" required placeholder="4–8 Ziffern"></label>
        <label class="field"><span>Admin-PIN (nur du)</span><input name="admin" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" required placeholder="4–8 Ziffern"></label>
      </div>
      <button class="btn block">Team anlegen</button>
    </form>
    <p class="small dim center"><a href="${demoUrl()}" class="link">Demo ansehen</a></p>`;
}

export function pin() {
  return hero('Willkommen', DEMO ? 'Demo: Spieler-PIN <b>1234</b>, Admin-PIN <b>9999</b>' : 'Gib die Team-PIN ein, die in der Gruppe steht.') + `
    <form class="card" data-submit="enterPin">
      <input name="pin" class="pin-input" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="8" placeholder="••••" aria-label="PIN" autofocus>
      <button class="btn primary block mt">Weiter</button>
    </form>
    ${DEMO ? '' : '<p class="center"><button class="link" data-act="otherTeam">Anderes Team / neues Team anlegen</button></p>'}`;
}

export function pick() {
  const ps = activePlayers(); const ts = activeTrainers();
  const btns = (l) => `<div class="pick">${l.map((p) => `<button data-act="pickMe" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>`;
  return hero('Wer bist du?', 'Tipp einmal auf deinen Namen. Das Handy merkt sich das.') + (ps.length || ts.length
    ? btns(ps) + (ts.length ? `<div class="section-title" style="margin-top:20px">Trainer</div>${btns(ts)}` : '')
    : '<div class="empty">Noch niemand im Kader. Der Trainer muss erst die Namen eintragen.</div>');
}

const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

export const actions = {
  joinTeam(form) {
    const v = String(new FormData(form).get('link') || '').trim();
    const m = v.match(/[?&]t=([A-Za-z0-9_-]{6,64})/) || v.match(/^([A-Za-z0-9_-]{6,64})$/);
    if (!m) { toast('Das sieht nicht wie ein Team-Link aus'); return; }
    joinTeam(m[1]);
  },
  async createTeam(form) {
    const f = Object.fromEntries(new FormData(form));
    if (!/^\d{4,8}$/.test(f.pin) || !/^\d{4,8}$/.test(f.admin)) { toast('PINs: 4 bis 8 Ziffern'); return; }
    if (f.pin === f.admin) { toast('Die beiden PINs müssen verschieden sein'); return; }
    const code = 'fb' + rand() + rand();
    try {
      await api.setup(code, f.pin, f.admin, f.name);
      setAuth(code, f.admin);
      S.tab = 'team';
      await load();
      toast('Team angelegt. Trag jetzt den Kader ein.');
    } catch (e) { toast(errText(e)); }
  },
  async enterPin(form) {
    const p = String(new FormData(form).get('pin') || '').trim();
    if (!p) return;
    setAuth(S.auth.code, p);
    await load();
    if (!S.data && !S.error) toast('PIN stimmt nicht');
  },
  otherTeam() {
    if (!confirm('Dieses Team auf dem Gerät vergessen?')) return;
    localStorage.removeItem('fbteam.code'); S.auth = { code: null, pin: null };
    const url = new URL(location.href); url.searchParams.delete('t'); history.replaceState(null, '', url.pathname + url.search);
    render();
  },
  pickMe(el) { setMe(el.dataset.id); setTab('termine'); },
};
