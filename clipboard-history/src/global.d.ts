import type { HaloWeb } from "../../.halo/app/sdk/web/halo";

declare global {
  interface Window {
    halo: HaloWeb;
  }
}

declare module "halo" {
  const halo: HaloWeb;
  export default halo;
  export { halo };
}
