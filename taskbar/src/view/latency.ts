// These are scheduling/bridge timings, not proof that a compositor frame was presented.
export function logLatency(stage: string, started: number, detail = ""): void {
  const message = `[taskbar.latency] ${stage} ms=${(performance.now() - started).toFixed(2)} ${detail}`;
  if (typeof window.halo?.log === "function") window.halo.log(message, "info");
}
export function traceBridge<T>(stage: string, operation: () => Promise<T>): Promise<T> {
  const started = performance.now();
  return operation().finally(() => logLatency(stage, started));
}
