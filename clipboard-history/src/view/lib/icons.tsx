import type { ReactNode } from "react";

const halo = window.halo;

export function Icon({ name, size = 16, fill = false }: { name: string; size?: number; fill?: boolean }): ReactNode {
  return (
    <span
      className="ico"
      dangerouslySetInnerHTML={{ __html: halo.icon(name, { size, fill }) }}
    />
  );
}

