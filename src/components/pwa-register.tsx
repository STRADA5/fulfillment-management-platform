"use client";

import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    if (!window.isSecureContext) return;
    if (process.env.NODE_ENV !== "production") {
      void navigator.serviceWorker.getRegistration("/").then(registration => {
        if (registration?.active && new URL(registration.active.scriptURL).pathname === "/sw.js") return registration.unregister();
      }).catch(() => undefined);
      return;
    }
    void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Installation remains available without offline caching when the
      // browser blocks service workers or the host does not support them.
    });
  }, []);

  return null;
}
