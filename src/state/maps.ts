import { createContext } from "react";
import type { Session } from "./library";
export const MapStorage = createContext<{ maps: Session["maps"]; save(id: string, value?: unknown): void }>({
  maps: [], save() {},
});
