"use client";

// Pages that draw their own top bar — the entry screens (components/entry) —
// don't get the site's header and footer as well.

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const OWN_CHROME = ["/login", "/verify-email"];

/** Pages sized to exactly one screen (a chat): a footer below them is only
 *  something for the window to scroll to. */
export const ONE_SCREEN = ["/conversation", "/messages"];

export function ChromeGate({ children, alsoHideOn = [] }: { children: ReactNode; alsoHideOn?: string[] }) {
  const path = usePathname()?.replace(/\/$/, "") || "/";
  return OWN_CHROME.includes(path) || alsoHideOn.includes(path) ? null : <>{children}</>;
}
