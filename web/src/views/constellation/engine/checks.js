import "./hub_link.js"; // runs first
import { dismissDossier, dossier, dbody } from "./dossier.js";
import { showPanel } from "./panel.js";

let checksAsked = -Infinity, checksPending = false;
const checksHost = document.getElementById('checks');
const checksMenu = document.getElementById('checks-menu');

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

function showChecks(payload) {
  const focused = checksHost.contains(document.activeElement);
  checksHost.hidden = !payload?.chip;
  checksMenu.hidden = !payload;
  window.VizzerReact?.publishChecks?.(payload, openChecks);
  window.VizzerReact?.renderRegion('checks', payload, {open: () => openChecks()});
  if (focused && checksHost.hidden) document.getElementById('viewsbutton')?.focus();
}

async function refreshChecks() {
  if (document.hidden || checksPending || performance.now() - checksAsked < 14000) return;
  checksAsked = performance.now();
  checksPending = true;
  try {
    const response = await fetch('/api/checks', {cache:'no-store', signal:AbortSignal.timeout(10000), headers:{accept:'application/json'}});
    showChecks(response.ok ? await response.json() : null);
  } catch (_) {
    showChecks(null);
  } finally {
    checksPending = false;
  }
}

function startChecks() {
  if (!SERVED || !checksHost || !checksMenu) return;
  checksMenu.addEventListener('click', () => openChecks());
  addEventListener('visibilitychange', refreshChecks); // it bubbles to the window
  refreshChecks();
  setInterval(refreshChecks, 15000);
}

export { startChecks };
