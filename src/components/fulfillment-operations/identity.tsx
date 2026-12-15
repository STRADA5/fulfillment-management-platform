"use client";

import { createContext, useContext, type ReactNode } from "react";

const UserCode = createContext<string | null>(null);

export function FulfillmentIdentityProvider({ code, children }: { code: string | null; children: ReactNode }) {
  return <UserCode.Provider value={code}>{children}</UserCode.Provider>;
}

export function useFulfillmentUserCode() {
  return useContext(UserCode);
}
