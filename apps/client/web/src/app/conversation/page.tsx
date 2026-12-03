"use client";

// A chat used to be its own page. It's now opened inside Messages, beside the
// list of the event's chats (2026-12-03), so old links — emails, push
// notifications, MessageVendorButton, AskVendor — land there instead.

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChatSkeleton } from "@/components/Skeletons";

function Redirect() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  useEffect(() => {
    router.replace(id ? `/messages?c=${encodeURIComponent(id)}` : "/messages");
  }, [id, router]);
  return <ChatSkeleton />;
}

export default function ConversationPage() {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <Redirect />
    </Suspense>
  );
}
