// Wochen-Aufgaben (Dressen waschen, Halle aufsperren …) – Block oben auf der Termin-Seite.
import { S, isAdmin, playerName, templates, render } from '../app.js';
import { esc } from '../ui.js';
import { weekStart, addDays, isoWeek, parseYmd, weekLabel } from '../dates.js';

export const currentWeek = () => addDays(weekStart(), 7 * S.ui.week);

export function renderWeek() {
  const tpl = templates().filter((t) => t.scope === 'week');
  if (!tpl.length) return '';
  const ws = currentWeek();
  const adm = isAdmin();
  const label = S.ui.week === 0 ? 'Diese Woche' : S.ui.week === 1 ? 'Nächste Woche' : S.ui.week === -1 ? 'Letzte Woche' : 'KW ' + isoWeek(parseYmd(ws));
  return `<div class="section-title"><span class="grow">Wochen-Aufgaben</span></div>
  <div class="card">
    <div class="week-nav">
      <button class="icon-btn" data-act="weekNav" data-d="-1" aria-label="Woche zurück" ${S.ui.week <= -4 ? 'disabled' : ''}>‹</button>
      <div class="t">${label} <span class="s">KW ${isoWeek(parseYmd(ws))} · ${weekLabel(ws)}</span></div>
      <button class="icon-btn" data-act="weekNav" data-d="1" aria-label="Woche vor" ${S.ui.week >= 12 ? 'disabled' : ''}>›</button>
    </div>
    ${tpl.map((t) => {
      const k = S.data.tasks.find((x) => x.template === t.id && x.week_start === ws);
      const who = k?.player;
      const cls = who ? (who === S.me ? ' me' : '') : ' open';
      const name = who ? (who === S.me ? 'Du' : esc(playerName(who))) : 'offen';
      return `<div class="wtask">
        <div class="grow"><div>${esc(t.name)}</div>
          ${adm ? `<button class="link who-tag${cls}" data-act="assignTask" data-tpl="${t.id}" data-week="${ws}">${name}</button>` : `<div class="who-tag${cls}">${name}</div>`}
        </div>
        ${!S.me ? '' : who === S.me ? `<button class="btn sm danger" data-act="takeTask" data-tpl="${t.id}" data-week="${ws}" data-take="0">Abgeben</button>`
          : !who ? `<button class="btn sm" data-act="takeTask" data-tpl="${t.id}" data-week="${ws}" data-take="1">Übernehme ich</button>` : ''}
      </div>`;
    }).join('')}
  </div>`;
}

export const actions = {
  weekNav(el) { S.ui.week += Number(el.dataset.d); render(); },
};
