"use client";

import { createContext, useContext } from "react";
import type { MeData } from "@/lib/api";

/** Usuario logueado, ya cargado por el layout del panel. */
export const MeContext = createContext<{
  me: MeData;
  updateMe: (data: Partial<MeData>) => void;
} | null>(null);

export function useMe() {
  const value = useContext(MeContext);
  if (!value) throw new Error("useMe solo funciona dentro del panel");
  return value;
}
