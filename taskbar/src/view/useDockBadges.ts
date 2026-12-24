import { useEffect, useState } from "react";
import { halo } from "./host";

export function useDockBadges(enabled: boolean): Record<string, string> {
  const [badges, setBadges] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const result = await halo().dock.badges();
        if (active) setBadges(Object.fromEntries(result.badges.map(badge => [badge.bundleId, badge.label])));
      } catch {
        if (active) setBadges({});
      } finally {
        if (active) timer = window.setTimeout(() => { void refresh(); }, 5000);
      }
    };
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [enabled]);
  return enabled ? badges : {};
}
