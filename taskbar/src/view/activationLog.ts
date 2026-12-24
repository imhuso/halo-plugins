import type { HaloWeb } from "../../../.halo/app/sdk/web/halo";

export function activationLog(host: HaloWeb, stage: string, detail: Record<string, unknown>): void {
  if (typeof host.log === "function") void host.log(`[taskbar.activation] ${stage} ${JSON.stringify(detail)}`, "info").catch(() => {});
}
