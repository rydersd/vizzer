import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

const READ_TIME = 9000;
const FOLD_TIME = 760;
/** The rows leave one after another, and so do the marks of a row. */
const ROW_DELAY = 90, MARK_DELAY = 28;

export interface KeyRow {
  name: string;
  text: string;
  marks: readonly ReactNode[];
  /** The button slot where these marks gather, if they have one. */
  slot?: number;
}

/**
 * The key and its button live in different cells, but share one reading count and one movement.
 * Whether it is open is kept on the page's elements, not in React, so that a press does not render the whole view again.
 */
export function useLandKey(kind: string, rows: readonly KeyRow[], icon: readonly ReactNode[], note: string, enabled: boolean) {
  const id = useId(), box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const panel = box.current, trigger = button.current;
    if (!panel || !trigger) return;
    const storage = `vizzer:${kind}-key-seen`, motion = matchMedia("(prefers-reduced-motion: reduce)");
    let first = true;
    try { first = !localStorage.getItem(storage); } catch { /* Read it on this visit. */ }
    let open = first, remaining = READ_TIME, started: number | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false, seen = !first, jobs: Animation[] = [], copies: SVGSVGElement[] = [];
    const pointers = new Set<EventTarget>();
    const page = () => !document.hidden && !document.documentElement.hasAttribute("data-story-page");
    const say = () => {
      trigger.setAttribute("aria-expanded", String(open));
      trigger.querySelector(".land-key-word")!.textContent = open ? "Hide key" : "Show key";
    };
    const stopCount = () => {
      clearTimeout(timer);
      timer = undefined;
      if (started !== null) remaining -= performance.now() - started;
      started = null;
    };
    const clearMovement = () => {
      for (const job of jobs) job.cancel();
      for (const copy of copies) copy.remove();
      jobs = [];
      copies = [];
      delete panel.dataset.moving;
      delete trigger.dataset.moving;
    };
    const finish = () => {
      clearMovement();
      panel.hidden = !open;
      panel.inert = !open;
      if (!open) pointers.delete(panel);
    };
    const move = (to: boolean) => {
      open = to;
      say();
      // The box leaves the page, so the keyboard goes to the button that brings it back.
      if (!open && panel.contains(document.activeElement)) trigger.focus({ preventScroll: true });
      panel.inert = !open;
      if (motion.matches) { finish(); return; }
      if (jobs.length) {
        // Not reverse(): at the very start or end it would first jump to the other side.
        for (const job of jobs) job.playbackRate *= -1;
        return;
      }
      panel.hidden = false;
      // Copies can cross the edge of the scrolling key on their way to the button.
      const slots = [...trigger.querySelectorAll<SVGSVGElement>("svg")].map((mark) => mark.getBoundingClientRect());
      for (const row of panel.querySelectorAll<HTMLElement>(".land-key-row[data-slot]")) {
        const target = slots[Number(row.dataset.slot)];
        if (!target) continue;
        [...row.querySelectorAll<SVGSVGElement>("svg")].forEach((mark, index) => {
          const from = mark.getBoundingClientRect();
          if (!from.width || from.bottom <= panel.getBoundingClientRect().top || from.top >= panel.getBoundingClientRect().bottom) return;
          const copy = mark.cloneNode(true) as SVGSVGElement;
          copy.classList.add("land-key-flight");
          Object.assign(copy.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
          document.body.append(copy);
          copies.push(copy);
          const x = target.left + (target.width - from.width) / 2 - from.left;
          const y = target.top + (target.height - from.height) / 2 - from.top;
          jobs.push(copy.animate([
            { transform: "none", opacity: 1 },
            { transform: `translate(${x / 2}px,${y / 2 - 30 - index * 3}px) rotate(${index % 2 ? 14 : -12}deg)`, opacity: 1, offset: 0.5 },
            { transform: `translate(${x}px,${y}px) scale(${target.width / from.width},${target.height / from.height})`, opacity: index ? 0 : 1 },
          ], { duration: FOLD_TIME, delay: Number(row.dataset.slot) * ROW_DELAY + index * MARK_DELAY, easing: "cubic-bezier(.5,0,.2,1)", fill: "both" }));
        });
      }
      panel.dataset.moving = "";
      trigger.dataset.moving = "";
      jobs.push(panel.animate([{ opacity: 1 }, { opacity: 0, offset: 0.32 }, { opacity: 0 }], { duration: FOLD_TIME, fill: "both" }));
      // Opening starts where closing ends, and every mark arrives as it once left.
      const whole = Math.max(...jobs.map((job) => Number(job.effect!.getComputedTiming().endTime)));
      for (const job of jobs) {
        if (open) { job.playbackRate = -1; job.currentTime = whole; }
        job.onfinish = () => {
          if (jobs.length && jobs.every((item) => item.playState === "finished")) finish();
        };
      }
    };
    const count = () => {
      stopCount();
      if (open && page() && !seen) {
        seen = true;
        try { localStorage.setItem(storage, "1"); } catch { /* The count still works. */ }
      }
      if (!first || !open || !page() || pointers.size || panel.matches(":focus-visible,:has(:focus-visible)") || trigger.matches(":focus-visible")) return;
      if (remaining <= 0) { first = false; move(false); return; }
      started = performance.now();
      timer = setTimeout(count, remaining);
    };
    const enter = (event: PointerEvent) => { if (event.pointerType !== "touch") { pointers.add(event.currentTarget!); count(); } };
    const leave = (event: PointerEvent) => { pointers.delete(event.currentTarget!); count(); };
    const press = () => { first = false; stopCount(); move(!open); count(); };
    const focus = () => queueMicrotask(() => { if (!disposed) count(); });
    const preference = () => { if (motion.matches && jobs.length) finish(); };
    const pages = new MutationObserver(count);
    const size = new ResizeObserver(() => {
      panel.parentElement?.style.setProperty("--land-key-height", `${panel.offsetHeight}px`);
    });
    // The marks fly to where the button was when they left. If the view changes its size meanwhile, they arrive at once.
    const view = new ResizeObserver(() => { if (jobs.length) finish(); });
    say();
    finish();
    size.observe(panel);
    view.observe(panel.parentElement!);
    pages.observe(document.documentElement, { attributes: true, attributeFilter: ["data-story-page"] });
    document.addEventListener("visibilitychange", count);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", focus);
    document.addEventListener("keydown", focus);
    document.addEventListener("pointerdown", focus);
    motion.addEventListener("change", preference);
    trigger.addEventListener("click", press);
    for (const element of [panel, trigger] as HTMLElement[]) {
      element.addEventListener("pointerenter", enter);
      element.addEventListener("pointerleave", leave);
    }
    count();
    return () => {
      disposed = true;
      first = false;
      stopCount();
      clearMovement();
      size.disconnect();
      view.disconnect();
      pages.disconnect();
      document.removeEventListener("visibilitychange", count);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", focus);
      document.removeEventListener("keydown", focus);
      document.removeEventListener("pointerdown", focus);
      motion.removeEventListener("change", preference);
      trigger.removeEventListener("click", press);
      for (const element of [panel, trigger] as HTMLElement[]) {
        element.removeEventListener("pointerenter", enter);
        element.removeEventListener("pointerleave", leave);
      }
    };
  }, [enabled, kind]);

  return {
    box: <div ref={box} id={id} className="land-key" role="region" aria-label="Key" tabIndex={0} hidden>
      {rows.map(({ name, text, marks, slot }) => <div className="land-key-row" key={name} data-slot={slot}>
        {!!marks.length && <span className="land-key-marks" aria-hidden="true">{marks}</span>}
        <p>{name && <strong>{name}</strong>} {text}</p>
      </div>)}
      <p className="land-key-note">{note}</p>
    </div>,
    button: <button ref={button} type="button" className="land-key-button" aria-expanded={false} aria-controls={id}>
      <span className="land-key-slots" aria-hidden="true">{icon}</span><span className="land-key-word">Show key</span>
    </button>,
  };
}
