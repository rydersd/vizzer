import { lerp } from "./numbers";

/** One paced chain for both moving sheets. The wait includes the time spent painting. */
export class Movement {
  private frame = 0;
  private timer = 0;
  private last = 0;
  private cost = 0;
  private running = false;

  start(step: (seconds: number) => void): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      this.frame = 0;
      if (!this.running) return;
      const started = performance.now();
      step(Math.min(0.1, Math.max(0, (now - this.last) / 1000)));
      this.last = now;
      const cost = performance.now() - started;
      this.cost = this.cost ? lerp(this.cost, cost, 0.2) : cost;
      if (!this.running) return;
      const wait = Math.max(1000 / 30 - 5, 7 * this.cost) - cost;
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        if (this.running) this.frame = requestAnimationFrame(tick);
      }, Math.max(0, wait));
    };
    this.frame = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = this.timer = 0;
  }
}
