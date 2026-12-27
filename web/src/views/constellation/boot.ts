/**
 * Keep failure reporting outside the application bundle.  This file is built
 * as constellation-boot.js and intentionally has no React dependency: a
 * syntax error in constellation.js must still leave a useful page behind.
 */
export function installConstellationBoot(scope: Window & typeof globalThis = window): void {
  const boot = scope.document.getElementById("boot");
  if (!boot) return;

  const fail = (detail?: unknown) => {
    boot.hidden = false;
    boot.className = "error";
    boot.textContent = `Vizzer could not start.\n${detail || "Unknown browser error"}`;
  };
  scope.addEventListener("error", (event) => {
    const error = event as ErrorEvent;
    fail(error.message || error.error?.message);
  }, true);
  scope.addEventListener("unhandledrejection", (event) => {
    const reason = (event as PromiseRejectionEvent).reason;
    fail(reason && (reason.message || String(reason)));
  });
  scope.__vizzerBoot = { ready: () => { boot.hidden = true; }, fail };
}

declare global {
  interface Window {
    __vizzerBoot?: { ready(): void; fail(detail?: unknown): void };
  }
}

installConstellationBoot();
