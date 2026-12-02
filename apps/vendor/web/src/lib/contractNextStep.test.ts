import { describe, expect, it } from "vitest";
import { contractNextStep, installmentToConfirm } from "@/lib/contractNextStep";
import type { Installment } from "@/lib/types";

const contract: Parameters<typeof contractNextStep>[0] = {
  contract_status: "sent",
  signed_at: null,
};
const links = { chat: true, start: true };

function installment(id: string, dates: Partial<Pick<Installment, "marked_paid_at" | "confirmed_at">> = {}): Installment {
  return {
    id,
    label: id,
    amount_cents: 10000,
    due_type: "on_signing",
    due_date: null,
    due_days: null,
    due_on: null,
    marked_paid_at: null,
    confirmed_at: null,
    ...dates,
  };
}

describe("contractNextStep", () => {
  it.each([
    ["draft", "send", "edit"],
    ["sent", "chat", "edit"],
    ["viewed", "chat", "edit"],
    ["awaiting_vendor", "sign", "decline"],
    ["expired", "resend", "void"],
    ["declined", null, "start"],
    ["voided", null, "start"],
  ] as const)("maps %s to the intended actions", (status, primary, secondary) => {
    expect(contractNextStep({ ...contract, contract_status: status }, links)).toMatchObject({
      state: status, primary, secondary,
    });
  });

  it.each(["sent", "viewed"] as const)("prioritizes pending client changes over %s", (status) => {
    expect(contractNextStep({
      ...contract,
      contract_status: status,
      negotiation: { turn: "vendor", round: 3, waiting_vendor: 2, waiting_client: 0 },
    }, links)).toMatchObject({ state: "changes", waiting: 2, primary: "answer", secondary: "chat" });
  });

  it("keeps older proposals answerable", () => {
    expect(contractNextStep({ ...contract, proposal_status: "open" }, links)).toMatchObject({
      state: "changes", primary: "answer", secondary: "chat",
    });
    expect(contractNextStep({
      ...contract,
      proposal_status: "open",
      negotiation: { turn: "client", round: 1, waiting_vendor: 0, waiting_client: 0 },
    }, links)).toMatchObject({ state: "changes", primary: "answer", secondary: "chat" });
  });

  it("omits actions whose chat or lead could not be verified", () => {
    const noLinks = { chat: false, start: false };
    expect(contractNextStep(contract, noLinks)).toMatchObject({ primary: null, secondary: "edit" });
    expect(contractNextStep({ ...contract, proposal_status: "open" }, noLinks)).toMatchObject({
      primary: "answer", secondary: null,
    });
    expect(contractNextStep({ ...contract, contract_status: "voided" }, noLinks)).toMatchObject({
      primary: null, secondary: null,
    });
  });

  const signed = { ...contract, contract_status: "signed", signed_at: "2026-11-28" } as const;

  it("offers every outstanding installment by ID, including one the client has yet to mark sent", () => {
    const unmarked = installment("deposit");
    const marked = installment("second", { marked_paid_at: "2026-11-29" });
    const received = installment("balance", { confirmed_at: "2026-11-30" });
    expect(contractNextStep({ ...signed, payment_schedule: [unmarked, marked, received] }, links)).toMatchObject({
      state: "signed", primary: "confirm", secondary: "chat", outstanding: [unmarked, marked],
    });
  });

  it("leaves legacy payments and fully received schedules without a confirmation action", () => {
    expect(contractNextStep(signed, links)).toMatchObject({ primary: null, secondary: "chat", outstanding: [] });
    expect(contractNextStep({
      ...signed, payment_schedule: [installment("deposit", { confirmed_at: "2026-11-30" })],
    }, links)).toMatchObject({ primary: null, secondary: "chat", outstanding: [] });
  });

  it("uses signed_at as a legacy fallback and does not offer confirmation on voided contracts", () => {
    const payment_schedule = [installment("deposit")];
    expect(contractNextStep({ ...signed, contract_status: null, payment_schedule }, links)).toMatchObject({
      state: "signed", primary: "confirm",
    });
    expect(contractNextStep({ ...signed, contract_status: "voided", payment_schedule }, links)).toMatchObject({
      state: "voided", primary: null, secondary: "start",
    });
  });
});

describe("installmentToConfirm", () => {
  it("requires a matching selection and never falls through to a different installment", () => {
    const deposit = installment("deposit");
    const balance = installment("balance");
    expect(installmentToConfirm(2, [deposit, balance], "")).toBeUndefined();
    expect(installmentToConfirm(2, [deposit, balance], "balance")).toBe(balance);
    expect(installmentToConfirm(2, [deposit], "balance")).toBeUndefined();
    expect(installmentToConfirm(2, [deposit], "deposit")).toBe(deposit);
  });

  it("uses the sole installment on a single-payment schedule while it is outstanding", () => {
    const payment = installment("total");
    expect(installmentToConfirm(1, [payment], "")).toBe(payment);
    expect(installmentToConfirm(1, [], "")).toBeUndefined();
  });
});
