import type { Contract } from "@/lib/types";
import { canAttachDocument, isDeadVendorBooking } from "@/lib/vendorPlan";

type ContractActionData = Pick<Contract, "booking_id" | "contract_status" | "signed_at" | "status" | "payment_status" | "contract_token">;

export const contractLifecycle = (c: Pick<Contract, "contract_status" | "signed_at">) =>
  c.contract_status ?? (c.signed_at ? "signed" : "sent");

export const contractChangesHref = (bookingId: string) =>
  `/contracts/changes?id=${encodeURIComponent(bookingId)}`;

export function contractActions(c: ContractActionData) {
  const lifecycle = contractLifecycle(c);
  const signed = Boolean(c.signed_at);
  const waitingForClient = lifecycle === "sent" || lifecycle === "viewed";
  const closed = lifecycle === "voided" || lifecycle === "declined" || isDeadVendorBooking(c);
  const editable = !signed && !closed && (lifecycle === "draft" || waitingForClient || lifecycle === "expired");
  const editorHref = `/contracts/new?edit=${encodeURIComponent(c.booking_id)}`;

  return {
    view: Boolean(c.contract_token) && lifecycle !== "draft" && !closed,
    pdfLabel: signed ? "Download signed PDF" : "Download PDF",
    editHref: editable ? (lifecycle === "draft" ? editorHref : contractChangesHref(c.booking_id)) : null,
    wordingHref: editable && lifecycle !== "draft" ? `${editorHref}&wording=1` : null,
    resend: editable && waitingForClient,
    attach: signed && !closed && canAttachDocument(c),
    void: editable,
  };
}
