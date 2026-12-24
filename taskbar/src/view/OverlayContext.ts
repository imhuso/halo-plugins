import { createContext, useContext } from "react";
export const OverlayCtx = createContext<() => void>(() => {});
export const useInvalidate = (): (() => void) => useContext(OverlayCtx);
