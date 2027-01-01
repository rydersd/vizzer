import { dismissDossier, dossier, dbody } from "./dossier.js";
import { showPanel } from "./panel.js";

let lastAsked = -Infinity, pending = false;
const host = document.getElementById('checks');
const menu = document.getElementById('checks-menu');

function openChecks(commit) {
  if (dismissDossier({focusCanvas:false}) === false) return;
  document.getElementById('viewmenu').open = false;
  dossier.classList.add('open');
  dossier.setAttribute('aria-hidden', 'false');
  document.documentElement.classList.add('dossier-open');
  dbody.scrollTop = 0;
  showPanel({kind:'checks', key:`checks:${commit || ''}`, commit}, {});
  if (!commit) document.getElementById('close').focus();
}

function publish(payload) {
  const focused = host.contains(document.activeElement);
  host.hidden = !payload?.chip;
  menu.hidden = !payload;
  window.VizzerReact?.publishChecks?.(payload, openChecks);
  window.VizzerReact?.renderRegion('checks', payload, {open: () => openChecks()});
  if (focused && host.hidden) document.getElementById('viewsbutton')?.focus();
}

async function refreshChecks() {
  if (document.hidden || pending || performance.now() - lastAsked < 14000) return;
  lastAsked = performance.now();
  pending = true;
  try {
    const response = await fetch('/api/checks', {cache:'no-store', signal:AbortSignal.timeout(10000), headers:{accept:'application/json'}});
    publish(response.ok ? await response.json() : null);
  } catch (_) {
    publish(null);
  } finally {
    pending = false;
  }
}

function startChecks() {
  if (!SERVED || !host || !menu) return;
  menu.addEventListener('click', () => openChecks());
  document.addEventListener('visibilitychange', refreshChecks);
  refreshChecks();
  setInterval(refreshChecks, 15000);
}

export { startChecks };
