import { describe, expect, it } from "vitest";
import { contractActions } from "@/lib/contractActions";

const sent: Parameters<typeof contractActions>[0] = {
  booking_id: "booking/id",
  status: "approved",
  contract_status: "sent",
  contract_token: "preview-token",
  signed_at: null,
};

describe("contract actions", () => {
  it("routes drafts to the editor and sent, viewed, or expired contracts to negotiation", () => {
    expect(contractActions({ ...sent, contract_status: "draft" })).toMatchObject({
      editHref: "/contracts/new?edit=booking%2Fid",
      wordingHref: null,
      resend: false,
    });
    for (const contract_status of ["sent", "viewed", "expired"] as const) {
      expect(contractActions({ ...sent, contract_status })).toMatchObject({
        editHref: "/contracts/changes?id=booking%2Fid",
        wordingHref: "/contracts/new?edit=booking%2Fid&wording=1",
        resend: contract_status !== "expired",
      });
    }
  });

  it.each(["awaiting_vendor", "declined", "voided"] as const)("keeps %s contracts out of either editor", (contract_status) => {
    expect(contractActions({ ...sent, contract_status })).toMatchObject({
      editHref: null, wordingHref: null, resend: false, attach: false, void: false,
    });
  });

  it("permits attachments after signature and preserves the signed PDF for closed bookings", () => {
    const signed = { ...sent, contract_status: "signed", signed_at: "2030-05-02" } as const;
    expect(contractActions(signed)).toMatchObject({
      attach: true, pdfLabel: "Download signed PDF", editHref: null, wordingHref: null,
    });
    for (const overrides of [{ status: "cancelled" }, { payment_status: "refunded" }]) {
      expect(contractActions({ ...signed, ...overrides })).toMatchObject({
        attach: false, pdfLabel: "Download signed PDF",
      });
    }
  });

  it("does not offer a preview without a client link", () => {
    expect(contractActions({ ...sent, contract_token: "" }).view).toBe(false);
  });
});
