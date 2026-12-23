"use client";

// The one header button every vendor page carries (it was a "New" menu).
// It replaced four buttons — "New contract", "New lead", "New booking" — that all opened the
// same contract editor under different names.
//
// It now only shares the inquiry form, so a client can reach out (what they
// send lands on Leads as an inquiry). Contracts aren't started here: they
// live in the client's chat, so they're sent from a lead or from Messages'
// side panel (2026-11-07, backend DECISIONS #48).

import { useEffect, useState } from "react";
import { myVendor } from "@/lib/vendorData";
import { InquiryShareDrawer } from "@/components/vendor/InquiryShare";
import { primaryClass } from "@/components/vendor/ui";
import { Icon } from "@/components/vendor/Icon";

/** A menu with one choice in it was a click for nothing (staging walkthrough
 *  #30): the button shares the inquiry form itself. */
export function NewMenu() {
  const [sharing, setSharing] = useState(false);
  // The form's link needs the vendor's id. Every page with this button has
  // already asked for the vendor, so this is the remembered answer, not
  // another request.
  const [vendorId, setVendorId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    myVendor()
      .then((v) => !cancelled && setVendorId(v?.vendor_id ?? null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="relative shrink-0">
      <button type="button" disabled={!vendorId} onClick={() => setSharing(true)} className={primaryClass}>
        <Icon name="plus" size={16} />
        Share inquiry form
      </button>
      {vendorId ? <InquiryShareDrawer open={sharing} vendorId={vendorId} onClose={() => setSharing(false)} /> : null}
    </div>
  );
}
