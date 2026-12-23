// The vendor-shell route group: everything under here renders inside the
// persistent sidebar (VendorSidebar) instead of the shared marketing/
// marketplace header (SiteHeader, hidden on these routes by ChromeGate).
// A route group adds no URL segment, so every page moved in here (dashboard,
// bookings, contracts, clients, calendar, earnings, settings) kept its URL.
// Messages is shared with clients and gets the sidebar a different way — see
// VendorShellIfVendor.
import type { Metadata } from "next";
import { VendorSidebar } from "@/components/VendorSidebar";

// Not the client-facing "Plan your celebration" every tab said before
// (staging walkthrough #24).
export const metadata: Metadata = { title: "Jorna for vendors" };

export default function VendorShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <VendorSidebar>{children}</VendorSidebar>;
}
