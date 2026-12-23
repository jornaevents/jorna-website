import { listBundles, listConversations, listEvents } from "./jorna";

/**
 * Where a client goes after signing in when nothing asked for a particular
 * page. A contract waiting in a chat comes first: the chat it was sent in,
 * where they open and sign it (staging walkthrough #8 — a client with a
 * contract to sign was put in the Plan wizard). Then their dashboard once
 * they've started at all (a plan, an event, or a chat with a vendor about
 * a booking), the Plan wizard before that. It used to be the wizard for
 * everyone, which put a returning client back at step one of a celebration
 * they'd already planned.
 *
 * If the lookup fails, the wizard — the safe answer for someone new, and one
 * tab away from the dashboard for anyone else.
 */
export async function clientLanding(): Promise<string> {
  try {
    const [bundles, events, chats] = await Promise.all([
      listBundles(),
      listEvents(),
      listConversations().catch(() => []),
    ]);
    const toSign = chats
      .filter((c) => c.label?.stage === "negotiation")
      .sort((a, b) => (b.last_message?.created_at ?? "").localeCompare(a.last_message?.created_at ?? ""))[0];
    if (toSign) return `/conversation/?id=${encodeURIComponent(toSign.conversation_id)}`;
    const started =
      bundles.length > 0 || events.length > 0 || chats.some((c) => c.label?.stage === "booked" || c.label?.stage === "inquiry");
    return started ? "/bundles" : "/plan";
  } catch {
    return "/plan";
  }
}

/**
 * Where a successful login is allowed to send someone.
 *
 * `next` comes straight off the URL, so a crafted link — mailed, messaged, or
 * just shared — can put anything there. Without this, a login that succeeds
 * for real would hand the browser off to whatever the link named, right after
 * the one moment a phishing page most wants to borrow credibility from.
 * Anything but a single leading slash (a bare path, no scheme, no host) is
 * rejected in favour of the same default an absent `next` already gets.
 *
 * Null means nothing asked for a page: the sign-in then picks one by whether
 * the client has started planning (clientLanding).
 */
export function safeNext(raw: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("://")) {
    return null;
  }
  return raw;
}
