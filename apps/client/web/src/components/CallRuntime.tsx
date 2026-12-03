"use client";

// Audio calls for the signed-in person, on every page (backend DECISIONS
// #62): the shared CallProvider with this app's own auth.

import type { ReactNode } from "react";
import { CallProvider } from "@jorna/shared/components/calls/CallProvider";
import { useAuth } from "@/lib/auth";

export function CallRuntime({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return <CallProvider userId={user?.user_id ?? null}>{children}</CallProvider>;
}
