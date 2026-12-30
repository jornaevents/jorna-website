"use client";

import { useEffect } from "react";
import { recordView } from "./jorna";
import { visitorId, type ContactSurface } from "./listing";

/** Count a vendor or package page view once it has loaded (backend
 *  DECISIONS #77). Member vendors too, for their numbers later. */
export function useRecordView(
  vendorId: string | null | undefined,
  where: { surface: ContactSurface; serviceId?: string | null; eventId?: string | null },
) {
  const { surface, serviceId, eventId } = where;
  useEffect(() => {
    if (!vendorId) return;
    void recordView(vendorId, {
      visitor_id: visitorId(),
      surface,
      service_id: serviceId ?? null,
      event_id: eventId ?? null,
    });
  }, [vendorId, surface, serviceId, eventId]);
}
