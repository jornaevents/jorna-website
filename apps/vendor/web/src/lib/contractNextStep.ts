import type { Contract, Installment } from "@/lib/types";
import { contractLifecycle } from "@/lib/contractActions";
import { changesWaiting } from "@/lib/vendorPlan";

type NextStepContract = Pick<Contract, "contract_status" | "signed_at" | "negotiation" | "proposal_status" | "payment_schedule">;
type Action = "send" | "edit" | "chat" | "answer" | "sign" | "decline" | "confirm" | "resend" | "void" | "start";

export function contractNextStep(c: NextStepContract, { chat, start }: { chat: boolean; start: boolean }) {
  const status = contractLifecycle(c);
  const waiting = status === "sent" || status === "viewed" ? changesWaiting(c) : 0;
  const outstanding = c.payment_schedule?.filter((installment) => !installment.confirmed_at) ?? [];
  const chatAction = chat ? "chat" : null;

  function step(state: typeof status | "changes", primary: Action | null, secondary: Action | null) {
    return { status, state, primary, secondary, waiting, outstanding };
  }

  switch (status) {
    case "draft":
      return step(status, c.signed_at ? null : "send", c.signed_at ? null : "edit");
    case "sent":
    case "viewed":
      if (waiting || (!c.signed_at && c.proposal_status === "open")) return step("changes", "answer", chatAction);
      return step(status, chatAction, c.signed_at ? null : "edit");
    case "awaiting_vendor":
      return step(status, "sign", "decline");
    case "signed":
      return step(status, c.signed_at && outstanding.length ? "confirm" : null, chatAction);
    case "expired":
      return step(status, c.signed_at ? null : "resend", c.signed_at ? null : "void");
    case "declined":
    case "voided":
      return step(status, null, start ? "start" : null);
  }
  return step(status, null, null);
}

export function installmentToConfirm(scheduleSize: number, outstanding: Installment[], selectedId: string) {
  return scheduleSize === 1 ? outstanding[0] : outstanding.find((installment) => installment.id === selectedId);
}
