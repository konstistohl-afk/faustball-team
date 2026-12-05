// Statistik: Trainingsbeteiligung pro Spieler, Verlauf, Absagegründe, Aufgaben-Verteilung.
import { S, render as rerender, settings, isAdmin, setTab } from '../app.js';
import { esc } from '../ui.js';
import { computeStats, taskCounts } from '../stats.js';
import { parseYmd, shortYmd } from '../dates.js';

export function render() {
  const st = settings();
  const range = S.ui.range === 'season' && !st.seasonStart ? 'all' : S.ui.range;
  const x = computeStats(S.data, range);
  const counts = taskCounts(S.data, x.from);
  const seg = (v, l) => `<button type="button" class="${range === v ? 'on' : ''}" data-act="range" data-v="${v}">${l}</button>`;

  return `<div class="seg" style="margin:8px 0 14px">${seg('4w', '4 Wochen')}${st.seasonStart ? seg('season', 'Saison') : ''}${seg('all', 'Gesamt')}</div>
  ${x.from ? `<div class="small dim" style="margin:-6px 4px 10px">seit ${shortYmd(x.from)}${parseYmd(x.from).getFullYear()}</div>` : ''}
  <div class="kpis">
    <div class="kpi"><div class="v">${x.trainings}</div><div class="l">Trainings</div></div>
    <div class="kpi"><div class="v">${x.avg.toFixed(1).replace('.', ',')}</div><div class="l">Ø pro Training</div></div>
    <div class="kpi"><div class="v">${x.games}</div><div class="l">Spiele/Turniere</div></div>
  </div>
  ${isAdmin() && x.unconfirmed ? `<div class="card small row"><span class="grow">${x.unconfirmed} Training${x.unconfirmed === 1 ? '' : 's'} ohne bestätigte Anwesenheit. Die Statistik nimmt dort die Zusagen.</span><button class="btn sm" data-act="goPast">Bestätigen</button></div>` : ''}
  ${x.weekly.length > 1 ? chart(x.weekly) : ''}
  <div class="section-title">Trainingsbeteiligung</div>
  ${x.trainings ? `<div class="card flat">${x.rows.map((r, i) => `<div class="rank">
      <span class="n">${i + 1}</span>
      <span class="strong ellipsis">${esc(r.player.name)}${r.player.id === S.me ? ' <span class="dimmer">(du)</span>' : ''}</span>
      <span class="pct">${r.pct} %</span>
      <span class="bar"><i style="width:${r.pct}%"></i></span>
      <span class="meta"><span>${r.trainings}/${x.trainings} Trainings</span>${x.games ? `<span>${r.games}/${x.games} Spiele</span>` : ''}
        ${r.streak >= 3 ? `<span>Serie ${r.streak}</span>` : ''}${r.noAnswer ? `<span>${r.noAnswer}× keine Antwort</span>` : ''}
        <span class="dots" title="letzte Trainings">${r.last.map((v) => `<i class="${v}"></i>`).join('')}</span></span>
    </div>`).join('')}</div>` : '<div class="card empty">Noch keine vergangenen Trainings im Zeitraum.</div>'}
  ${Object.keys(x.reasons).length ? `<div class="section-title">Absagen nach Grund</div>
    <div class="card"><div class="reasons">${Object.entries(x.reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="chip">${esc(k)} <b>${v}</b></span>`).join('')}</div></div>` : ''}
  <div class="section-title">Aufgaben-Verteilung</div>
  <div class="card flat">${[...counts.entries()].map(([pid, n]) => ({ p: S.data.players.find((p) => p.id === pid), n }))
    .filter((r) => r.p?.active).sort((a, b) => a.n.done - b.n.done || a.n.planned - b.n.planned || a.p.name.localeCompare(b.p.name))
    .map((r) => `<div class="list-row"><span class="grow">${esc(r.p.name)}</span>${r.n.planned ? `<span class="small dim">+${r.n.planned} geplant</span>` : ''}<span class="strong" style="min-width:34px;text-align:right">${r.n.done}×</span></div>`).join('') || '<div class="empty">Noch keine Aufgaben.</div>'}</div>
  <p class="small dimmer center" style="margin-top:-4px">Gezählt wird bis inkl. dieser Woche. Später eingeteilte Wochen stehen als „geplant“ daneben.</p>
  <p class="small dimmer center">Zählt Zusagen. Wenn der Admin die Anwesenheit korrigiert, gilt die Korrektur.</p>`;
}

function chart(weekly) {
  const W = 320; const H = 120; const pad = 18;
  const max = Math.max(...weekly.map((w) => w.avg), 1);
  const bw = (W - pad) / weekly.length;
  return `<div class="section-title">Ø Anwesende pro Woche</div><div class="card chart">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Durchschnittlich Anwesende pro Trainingswoche">
      ${weekly.map((w, i) => {
        const h = Math.max(2, (w.avg / max) * (H - 34));
        const x = pad + i * bw + bw * 0.18;
        return `<rect class="b" x="${x.toFixed(1)}" y="${(H - 16 - h).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${h.toFixed(1)}" rx="3"><title>${w.avg.toFixed(1)}</title></rect>
          <text class="ax" x="${(x + bw * 0.32).toFixed(1)}" y="${(H - 19 - h).toFixed(1)}" text-anchor="middle">${Math.round(w.avg)}</text>
          ${i % Math.ceil(weekly.length / 6) === 0 ? `<text class="ax" x="${(x + bw * 0.32).toFixed(1)}" y="${H - 3}" text-anchor="middle">${shortYmd(w.week)}</text>` : ''}`;
      }).join('')}
    </svg></div>`;
}

export const actions = {
  range(el) { S.ui.range = el.dataset.v; rerender(); },
  goPast() { S.ui.open.add('past'); setTab('termine'); },
};
