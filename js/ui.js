// Kleine UI-Helfer: Escaping, Toast, Bottom-Sheet.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

let current = null;
export const sheetOpen = () => !!current;

/** Öffnet ein Sheet. onSubmit(form) wird beim Absenden aufgerufen; true/undefined schließt. */
export function sheet(title, body, { submit = 'Speichern', onSubmit, danger, onDanger, cancel = 'Abbrechen' } = {}) {
  closeSheet();
  const root = document.getElementById('sheet-root');
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
    <div class="grab"></div>
    <h3><span class="grow">${esc(title)}</span></h3>
    ${body}
    ${danger ? `<button type="button" class="btn block danger mt" data-sheet-danger>${esc(danger)}</button>` : ''}
    <div class="actions">
      ${cancel ? `<button type="button" class="btn" data-sheet-cancel>${esc(cancel)}</button>` : ''}
      ${onSubmit ? `<button type="submit" class="btn primary">${esc(submit)}</button>` : ''}
    </div>
  </form>`;
  root.append(bg);
  const form = bg.querySelector('form');
  current = bg;
  bg.addEventListener('click', (e) => { if (e.target === bg) closeSheet(); });
  form.querySelector('[data-sheet-cancel]')?.addEventListener('click', closeSheet);
  form.querySelector('[data-sheet-danger]')?.addEventListener('click', async () => {
    if ((await onDanger?.(form)) !== false) closeSheet();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn && (btn.disabled = true);
    try {
      if ((await onSubmit?.(form)) !== false) closeSheet();
    } finally { btn && (btn.disabled = false); }
  });
  const first = form.querySelector('input:not([type=checkbox]):not([type=hidden]), select, textarea');
  if (first && matchMedia('(pointer: fine)').matches) first.focus();
  return form;
}

export function closeSheet() {
  current?.remove();
  current = null;
  document.dispatchEvent(new Event('sheetclosed'));
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

export const clock = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
export const lock = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
