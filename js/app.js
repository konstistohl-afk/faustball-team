// Faustball Team: Zustand, Laden, Rendern, Aktionen.
import { api, DEMO, configured, errText } from './api.js';
import { SITE_URL } from './config.js';
import { toast, sheetOpen } from './ui.js';
import * as start from './views/start.js';
import * as events from './views/events.js';
import * as week from './views/week.js';
import * as stats from './views/stats.js';
import * as team from './views/team.js';
import * as me from './views/me.js';

const PFX = DEMO ? 'fbteam-demo.' : 'fbteam.';
const store = {
  get: (k) => localStorage.getItem(PFX + k),
  set: (k, v) => (v == null ? localStorage.removeItem(PFX + k) : localStorage.setItem(PFX + k, v)),
};

export const S = {
  auth: { code: store.get('code') || (DEMO ? 'demo' : null), pin: store.get('pin') },
  me: store.get('me'),
  data: null,
  tab: store.get('tab') || 'termine',
  ui: { open: new Set(), week: 0, range: 'season', showPast: false },
  error: null,
};

// Team-Link ?t=<code> übernehmen
{
  const t = new URL(location.href).searchParams.get('t');
  if (t && /^[A-Za-z0-9_-]{6,64}$/.test(t)) joinTeam(t, false);
  else syncUrl();
}

/** Team-Code merken (aus Link oder eingefügt). */
export function joinTeam(code, rerender = true) {
  if (code !== S.auth.code) { S.auth = { code, pin: null }; S.me = null; store.set('pin', null); store.set('me', null); }
  store.set('code', code);
  syncUrl();
  if (rerender) render();
}

/** Der Team-Code bleibt in der Adresse (?t=…). So nimmt „Zum Home-Bildschirm“ am iPhone das Team mit,
    denn die Home-Bildschirm-App hat einen eigenen, leeren Speicher. */
function syncUrl() {
  if (DEMO) return;
  const url = new URL(location.href);
  if (S.auth.code) url.searchParams.set('t', S.auth.code); else url.searchParams.delete('t');
  if (url.href !== location.href) history.replaceState(null, '', url.pathname + url.search + url.hash);
}

export const isAdmin = () => !!S.data?.admin;
export const settings = () => ({ deadlines: { training: 3, spiel: 24, turnier: 48 }, minPlayers: 5, contact: '', ...(S.data?.team?.settings || {}) });
export const playerName = (id) => S.data?.players.find((p) => p.id === id)?.name || '?';
export const isTrainer = (p) => (typeof p === 'string' ? S.data?.players.find((x) => x.id === p) : p)?.role === 'trainer';
/** Aktive Spieler (ohne Trainer): zählen bei Zusagen, Statistik und Aufgaben. */
export const activePlayers = () => (S.data?.players || []).filter((p) => p.active && p.role !== 'trainer');
export const activeTrainers = () => (S.data?.players || []).filter((p) => p.active && p.role === 'trainer');
export const templates = () => S.data?.team?.taskTemplates || [];
export const shareLink = () => (SITE_URL && !DEMO ? SITE_URL : location.origin + location.pathname) + '?t=' + encodeURIComponent(S.auth.code) + (DEMO ? '&demo=1' : '');

export function setAuth(code, pin) {
  S.auth = { code, pin };
  store.set('code', code); store.set('pin', pin);
  syncUrl();
}
export function setMe(id) { S.me = id; store.set('me', id); }
export function logout() {
  S.auth.pin = null; S.data = null; S.me = null;
  store.set('pin', null); store.set('me', null);
  render();
}
export function setTab(t) { S.tab = t; store.set('tab', t); render(); window.scrollTo(0, 0); }

let loading = null;
export async function load({ quiet = false } = {}) {
  if (!S.auth.code || !S.auth.pin) { render(); return; }
  if (loading) return loading;
  const status = document.getElementById('status');
  if (!quiet) status.textContent = 'lädt …';
  loading = (async () => {
    try {
      S.data = await api.get(S.auth.code, S.auth.pin);
      S.error = null;
      if (S.me && !S.data.players.some((p) => p.id === S.me)) setMe(null);
      if (S.data.admin) team.autoRotate().then((did) => { if (did) load({ quiet: true }); });
      status.textContent = '';
    } catch (e) {
      if (e.code === 'pin' || e.code === 'locked') { S.auth.pin = null; store.set('pin', null); S.data = null; toast(errText(e)); }
      else { S.error = errText(e); status.textContent = e.code === 'offline' ? 'offline' : ''; }
    } finally { loading = null; }
    if (!(quiet && (sheetOpen() || editing()))) render();
  })();
  return loading;
}

const editing = () => {
  const a = document.activeElement;
  return a && ['INPUT', 'SELECT', 'TEXTAREA'].includes(a.tagName) && document.getElementById('view').contains(a);
};

/** Führt eine Änderung aus, lädt neu und zeigt Erfolg/Fehler. Gibt true bei Erfolg zurück. */
export async function act(promise, okMsg) {
  try {
    await promise;
    await load({ quiet: true });
    render();
    if (okMsg) toast(okMsg);
    return true;
  } catch (e) {
    toast(errText(e));
    if (e.code === 'pin') logout();
    else await load({ quiet: true });
    return false;
  }
}

const VIEWS = { termine: events, statistik: stats, team, ich: me };
const ACTIONS = { ...start.actions, ...events.actions, ...week.actions, ...stats.actions, ...team.actions, ...me.actions };

export function render() {
  const view = document.getElementById('view');
  const tabs = document.getElementById('tabs');
  const title = document.getElementById('title');
  let html;
  let showTabs = false;
  if (!configured()) html = start.notConfigured();
  else if (!S.auth.code) html = start.noTeam();
  else if (!S.auth.pin) html = start.pin();
  else if (!S.data) html = S.error ? `<div class="empty">${S.error}<br><button class="btn mt" data-act="reload">Nochmal versuchen</button></div>` : '<div class="empty">lädt …</div>';
  else if (!S.me && !isAdmin()) html = start.pick();
  else {
    showTabs = true;
    if (S.tab === 'team' && !isAdmin()) S.tab = 'termine';
    html = (VIEWS[S.tab] || events).render();
  }
  title.textContent = S.data?.team?.name || 'Team';
  document.title = (S.data?.team?.name ? S.data.team.name + ' · ' : '') + 'Faustball Team';
  view.innerHTML = (DEMO && showTabs ? '<div class="demo-bar">Demo-Modus · Daten nur auf diesem Gerät</div>' : '') + html;
  view.classList.toggle('no-tabs', !showTabs);
  tabs.hidden = !showTabs;
  tabs.querySelectorAll('.tab').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === S.tab);
    if ('admin' in b.dataset) b.hidden = !isAdmin();
  });
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { setTab(tab.dataset.tab); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el) ACTIONS[el.dataset.change]?.(el, e);
});
document.addEventListener('submit', (e) => {
  const el = e.target.closest('form[data-submit]');
  if (el) { e.preventDefault(); ACTIONS[el.dataset.submit]?.(el, e); }
});

ACTIONS.reload = () => load();
ACTIONS.toggle = (el) => {
  const k = el.dataset.key;
  S.ui.open.has(k) ? S.ui.open.delete(k) : S.ui.open.add(k);
  render();
};

// Aktualisieren: beim Zurückkommen und alle 30 s, solange sichtbar
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load({ quiet: true }); });
setInterval(() => { if (document.visibilityState === 'visible' && S.data) load({ quiet: true }); }, 30000);
document.addEventListener('sheetclosed', () => { if (S.data) render(); });

// Service Worker mit Update-Banner
if ('serviceWorker' in navigator && !new URLSearchParams(location.search).has('nosw') && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const banner = (w) => {
      if (document.querySelector('.update-banner')) return;
      const el = document.createElement('div');
      el.className = 'update-banner';
      el.innerHTML = '<span>Neue Version verfügbar</span><button class="btn primary sm">Jetzt laden</button>';
      el.querySelector('button').onclick = () => w.postMessage('SKIP_WAITING');
      document.body.append(el);
    };
    if (reg.waiting && navigator.serviceWorker.controller) banner(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) banner(w); });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
}

render();
load();
