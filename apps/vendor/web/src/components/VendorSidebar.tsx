"use client";

// The persistent shell for the vendor app (see app/(vendor)/layout.tsx and
// VendorShellIfVendor): the burgundy rail from the Figma Make "Wedding Vendor
// Dashboard" design, and the .vendor-shell root that scopes the design's
// palette and fonts (app/vendor-shell.css) to the vendor pages only.
//
// Below lg the rail becomes a top bar with a hamburger that opens the same
// nav full-screen. The design's own phone layout is a bottom tab bar, but
// eight destinations plus Settings don't fit one row at a readable size.
//
// The light/dark toggle that used to sit in the rail moved to Settings.

import { vendorName } from "@jorna/shared/lib/vendorName";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { leadPipeline, myServices, myVendor, newBookingsCount, prefetchFor, unreadDirect } from "@/lib/vendorData";
import { useDataVersion } from "@/lib/dataCache";
import { BOOKINGS_SEEN_EVENT } from "@/lib/newBookings";
import { loadAttention } from "@/lib/attention";
import { categoryLabel, type VendorDetail } from "@/lib/types";
import { dmSans, manrope } from "@jorna/shared/lib/fonts";
import { Avatar } from "@jorna/shared/components/ui";
import { JornaMark } from "@/components/JornaMark";
import { OverviewSkeleton } from "@/components/vendor/OverviewSkeleton";
import { useOverlay } from "@jorna/shared/components/useOverlay";
import { Icon, type IconName } from "@/components/vendor/Icon";
import "@/app/vendor-shell.css";

/** How often the Messages badge re-checks while the page sits still. */
const UNREAD_POLL_MS = 20_000;

interface SidebarItem {
  href: string;
  label: string;
  icon: IconName;
  match: (pathname: string) => boolean;
  badge?: "leads" | "messages" | "bookings" | "contracts";
}

const prefix = (...paths: string[]) => (pathname: string) =>
  paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

// Order agreed 2026-10-20. The vendor's profile isn't in this list: the
// profile card at the bottom of the rail opens it.
const ITEMS: SidebarItem[] = [
  { href: "/overview", label: "Overview", icon: "overview", match: prefix("/overview") },
  { href: "/my-bookings", label: "Bookings", icon: "bookings", match: prefix("/my-bookings"), badge: "bookings" },
  { href: "/leads", label: "Leads", icon: "leads", match: prefix("/leads"), badge: "leads" },
  // A thread lives at /conversation, so it keeps Messages lit too.
  {
    href: "/messages",
    label: "Messages",
    icon: "messages",
    match: prefix("/messages", "/conversation"),
    badge: "messages",
  },
  { href: "/contracts", label: "Contracts", icon: "contract", match: prefix("/contracts"), badge: "contracts" },
  { href: "/my-calendar", label: "Calendar", icon: "calendar", match: prefix("/my-calendar") },
  { href: "/my-earnings", label: "Earnings", icon: "earnings", match: prefix("/my-earnings") },
];

const onProfile = prefix("/vendor-profile");

const SETTINGS: SidebarItem = {
  href: "/settings",
  label: "Settings",
  icon: "settings",
  match: prefix("/settings"),
};

function NavLink({
  item,
  active,
  badge,
  onNavigate,
}: {
  item: SidebarItem;
  active: boolean;
  badge: number;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      // Reading ahead: by the click, the page's data is usually in hand.
      onPointerEnter={() => prefetchFor(item.href)}
      onFocus={() => prefetchFor(item.href)}
      onTouchStart={() => prefetchFor(item.href)}
      aria-current={active ? "page" : undefined}
      title={item.label}
      style={{
        color: active ? "white" : "var(--rail-ink)",
        background: active ? "var(--rail-active)" : undefined,
        boxShadow: active ? "inset 3px 0 var(--rail-gold)" : undefined,
      }}
      className="relative flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium transition hover:bg-[var(--rail-hover)] hover:text-white rail:justify-center rail:px-0"
    >
      <Icon name={item.icon} />
      <span className="rail:sr-only">{item.label}</span>
      {badge > 0 ? (
        <span
          style={{ background: "#d5b768", color: "var(--rail-bg)" }}
          className="ml-auto grid h-[21px] min-w-[21px] place-items-center rounded-[7px] px-1 text-[0.68rem] font-bold rail:absolute rail:-right-1 rail:-top-1 rail:h-[18px] rail:min-w-[18px] rail:text-[0.6rem]"
        >
          <span className="sr-only">, </span>
          {badge > 99 ? "99+" : badge}
          <span className="sr-only">
            {" "}
            {item.badge === "messages"
              ? "unread"
              : item.badge === "bookings"
                ? "new"
                : item.badge === "contracts"
                  ? "to sign"
                  : badge === 1
                    ? "needs you"
                    : "need you"}
          </span>
        </span>
      ) : null}
    </Link>
  );
}

/** `link` false for the loading shell, where there's nowhere to go yet. */
function Brand({ link = true }: { link?: boolean }) {
  const Root = link ? Link : "span";
  return (
    <Root href="/overview" className="flex items-center gap-3 text-white">
      {/* The app icon's mark on its own white tile, as on a phone: straight on
          the maroon rail its purple half disappears. */}
      <span className="grid size-[35px] shrink-0 place-items-center rounded-[11px] bg-white">
        <JornaMark className="h-[24px]" />
      </span>
      <span className="serif text-[1.05rem] font-bold tracking-[-0.02em] rail:sr-only">Jorna</span>
    </Root>
  );
}

/**
 * The dashboard before it has anything to show — the rail with its real tabs
 * (Overview picked out), and OverviewSkeleton beside it. For the moments
 * before VendorSidebar can be drawn, such as the sign-in callback, where it
 * fetches nothing: VendorSidebar's badge and profile requests would go out
 * before there's a session to send. Nothing in it can be clicked.
 */
export function VendorShellSkeleton() {
  return (
    <div
      inert
      className={`vendor-shell ${dmSans.variable} ${manrope.variable} desk:grid desk:grid-cols-[236px_minmax(0,1fr)] rail:grid-cols-[76px_minmax(0,1fr)]`}
    >
      <aside
        style={{ background: "var(--rail-bg)" }}
        className="sticky top-0 hidden h-screen flex-col justify-between overflow-hidden px-[18px] pb-5 pt-[31px] desk:flex rail:px-3"
      >
        <div>
          <div className="px-2.5 pb-9 rail:px-1">
            <Brand link={false} />
          </div>
          <p style={{ color: "var(--rail-ink-soft)" }} className="px-3 pb-2.5 text-[0.65rem] font-bold uppercase tracking-[0.14em] rail:sr-only">
            Workspace
          </p>
          <div className="grid gap-1">
            {ITEMS.map((item) => (
              <NavLink key={item.href} item={item} active={item.href === "/overview"} badge={0} />
            ))}
          </div>
        </div>
        <div className="mt-8 grid gap-2">
          <NavLink item={SETTINGS} active={false} badge={0} />
          <div
            style={{ background: "var(--rail-hover)", borderColor: "var(--rail-edge)" }}
            className="flex items-center gap-2.5 rounded-xl border p-2.5 rail:justify-center rail:p-1.5"
          >
            <span style={{ background: "var(--rail-edge)" }} className="size-9 shrink-0 rounded-full" />
            <span style={{ background: "var(--rail-edge)" }} className="h-3 w-24 rounded-full rail:hidden" />
          </div>
        </div>
      </aside>
      <div style={{ background: "var(--rail-bg)" }} className="sticky top-0 z-30 flex items-center justify-between px-4 py-3 desk:hidden">
        <Brand link={false} />
        <span style={{ color: "var(--rail-ink)" }} className="grid size-11 place-items-center">
          <Icon name="menu" size={22} />
        </span>
      </div>
      <div className="min-w-0">
        <div className="mx-auto w-full max-w-[var(--container-wide)] desk:mx-0 px-4 py-7 sm:px-6 lg:px-10 lg:py-9">
          <OverviewSkeleton />
        </div>
      </div>
    </div>
  );
}

// The query string, read during render: a contract started from a lead or a
// request (/contracts/new?lead= or ?request=) belongs to Leads in the nav.
// Read this way rather than with useSearchParams, which would need its own
// Suspense boundary in this always-mounted layout; a client navigation
// re-renders the sidebar through usePathname anyway.
const subscribeToHistory = (onChange: () => void) => {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
};

export function VendorSidebar({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const search = useSyncExternalStore(subscribeToHistory, () => window.location.search, () => "");
  const fromLeads = pathname.startsWith("/contracts/new") && /[?&](lead|request)=/.test(search);
  const isActive = (item: SidebarItem) => {
    if (item.href === "/leads") return item.match(pathname) || fromLeads;
    if (item.href === "/contracts") return item.match(pathname) && !fromLeads;
    return item.match(pathname);
  };
  const { logout, user } = useAuth();
  const signedIn = Boolean(user);
  const [vendor, setVendor] = useState<VendorDetail | null>(null);
  const [leadsBadge, setLeadsBadge] = useState(0);
  const [messagesBadge, setMessagesBadge] = useState(0);
  const [bookingsBadge, setBookingsBadge] = useState(0);
  const [contractsBadge, setContractsBadge] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useOverlay<HTMLDivElement>(menuOpen, () => setMenuOpen(false));

  useEffect(() => {
    // Once per mount: this lives in app/(vendor)/layout.tsx, which Next keeps
    // mounted across vendor routes, and the name/category rarely change.
    let cancelled = false;
    myVendor()
      .then((v) => {
        if (cancelled) return;
        setVendor(v);
        // The vendor pages wait for a first package (#162, decided
        // 2026-10-14): until then it's the setup wizard only. Any package
        // counts, archived too, so a vendor who retired them all isn't sent
        // back to setup. A failed check leaves them where they are.
        if (v) {
          myServices(v.vendor_id)
            .then((svc) => {
              if (!cancelled && svc.items.length === 0) router.replace("/vendor-onboarding");
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [router]);

  const dataVersion = useDataVersion();

  useEffect(() => {
    // Re-checked on navigation so the badge follows you as you act on things:
    // the pipeline's "needs your attention", the same count the Leads page
    // shows. lib/attention's count stands in if the pipeline can't be read.
    // Once the session is known, like the pages: then this runs just after
    // the page's own load, and shares its reads instead of racing them
    // (Overview's one request, lib/vendorData).
    if (!signedIn) return;
    let cancelled = false;
    leadPipeline()
      .then((p) => {
        if (cancelled) return;
        setLeadsBadge(p.counts.needs_you);
        // Contracts the client signed, waiting on the vendor's signature: the
        // step that books it, which "1 lead needs you" hid (walkthrough #22).
        setContractsBadge(p.items.filter((i) => !i.archived && i.attention_reason === "countersign").length);
      })
      .catch(() =>
        loadAttention()
          .then((items) => !cancelled && setLeadsBadge(items.length))
          .catch(() => {}),
      );
    unreadDirect()
      .then((r) => !cancelled && setMessagesBadge(r.unread_count))
      .catch(() => {});
    // Bookings a client signed that the vendor hasn't opened (backend
    // DECISIONS #30). Opening one on the Bookings page doesn't navigate, so
    // that page says so with an event and the count is read again — past the
    // remembered one, since marking it seen was a write (lib/dataCache).
    const loadNew = () =>
      newBookingsCount()
        .then((r) => !cancelled && setBookingsBadge(typeof r.count === "number" ? r.count : 0))
        .catch(() => {});
    loadNew();
    window.addEventListener(BOOKINGS_SEEN_EVENT, loadNew);
    return () => {
      cancelled = true;
      window.removeEventListener(BOOKINGS_SEEN_EVENT, loadNew);
    };
  }, [pathname, dataVersion, signedIn]);

  // A new message arrives without any navigation, so the Messages badge also
  // re-checks every 20s while the tab is in view and as soon as it's back.
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    const recheck = () => {
      if (document.visibilityState !== "visible") return;
      unreadDirect(true)
        .then((r) => !cancelled && setMessagesBadge(r.unread_count))
        .catch(() => {});
    };
    const timer = window.setInterval(recheck, UNREAD_POLL_MS);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [signedIn]);

  const name = vendorName(vendor);
  const category = vendor?.category ? categoryLabel(vendor.subcategory || vendor.category) : null;
  const badgeFor = (item: SidebarItem) =>
    item.badge === "leads"
      ? leadsBadge
      : item.badge === "messages"
        ? messagesBadge
        : item.badge === "bookings"
          ? bookingsBadge
          : item.badge === "contracts"
            ? contractsBadge
            : 0;
  const close = () => setMenuOpen(false);

  const mainNav = (onNavigate?: () => void) => (
    <div>
      <p style={{ color: "var(--rail-ink-soft)" }} className="px-3 pb-2.5 text-[0.65rem] font-bold uppercase tracking-[0.14em] rail:sr-only">
        Workspace
      </p>
      <nav aria-label="Vendor" className="grid gap-1">
        {ITEMS.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            active={isActive(item)}
            badge={badgeFor(item)}
            onNavigate={onNavigate}
          />
        ))}
      </nav>
    </div>
  );

  const footer = (onNavigate?: () => void) => (
    <div className="mt-8 grid gap-2">
      <NavLink item={SETTINGS} active={SETTINGS.match(pathname)} badge={0} onNavigate={onNavigate} />
      <Link
        href="/vendor-profile"
        onClick={onNavigate}
        aria-label={`Your profile: ${name || "Your business"}`}
        aria-current={onProfile(pathname) ? "page" : undefined}
        style={{
          background: "var(--rail-hover)",
          borderColor: onProfile(pathname) ? "var(--rail-gold)" : "var(--rail-edge)",
        }}
        className="flex items-center gap-2.5 rounded-xl border p-2.5 text-white transition hover:brightness-110 rail:justify-center rail:p-1.5"
      >
        <Avatar src={vendor?.pfp_url} name={name} size={36} />
        <span className="grid min-w-0 rail:sr-only">
          <strong className="truncate text-[0.8rem]">{name || "Your business"}</strong>
          {category ? (
            <small style={{ color: "var(--rail-ink-soft)" }} className="mt-0.5 truncate text-[0.7rem]">
              {category}
            </small>
          ) : null}
        </span>
      </Link>
      <button
        type="button"
        onClick={() => logout()}
        style={{ color: "var(--rail-ink-soft)" }}
        title="Sign out"
        className="flex items-center gap-2.5 px-3 py-2 text-xs transition hover:text-white rail:justify-center rail:px-0"
      >
        <Icon name="logout" size={16} />
        <span className="rail:sr-only">Sign out</span>
      </button>
    </div>
  );

  return (
    <div className={`vendor-shell ${dmSans.variable} ${manrope.variable} desk:grid desk:grid-cols-[236px_minmax(0,1fr)] rail:grid-cols-[76px_minmax(0,1fr)]`}>
      <aside style={{ background: "var(--rail-bg)" }} className="hidden desk:block">
        <div className="sticky top-0 flex h-dvh flex-col justify-between overflow-y-auto px-[18px] pb-5 pt-[31px] rail:px-3">
          <div>
            <div className="px-2.5 pb-9 rail:px-1">
              <Brand />
            </div>
            {mainNav()}
          </div>
          {footer()}
        </div>
      </aside>

      {/* Phones and tablets: a top bar, and the same nav as a full-screen sheet. */}
      <div
        style={{ background: "var(--rail-bg)" }}
        className="sticky top-0 z-30 flex items-center justify-between px-4 py-3 desk:hidden"
      >
        <Brand />
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Menu"
          aria-expanded={menuOpen}
          style={{ color: "var(--rail-ink)" }}
          className="relative grid size-11 place-items-center rounded-[10px]"
        >
          <Icon name="menu" size={22} />
          {leadsBadge + messagesBadge + bookingsBadge > 0 ? (
            <span
              aria-hidden="true"
              style={{ background: "var(--rail-gold)" }}
              className="absolute right-2 top-2 size-2 rounded-full"
            />
          ) : null}
        </button>
      </div>
      {menuOpen ? (
        <div
          ref={menuRef}
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          style={{ background: "var(--rail-bg)" }}
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 desk:hidden"
        >
          <div className="flex items-center justify-between pb-6">
            <Brand />
            <button
              type="button"
              onClick={close}
              aria-label="Close menu"
              style={{ color: "var(--rail-ink)" }}
              className="grid size-11 place-items-center rounded-[10px]"
            >
              <Icon name="close" size={22} />
            </button>
          </div>
          {mainNav(close)}
          {footer(close)}
        </div>
      ) : null}

      <div className="min-w-0">
        <div className="mx-auto w-full max-w-[var(--container-wide)] desk:mx-0 px-4 py-7 sm:px-6 lg:px-10 lg:py-9">{children}</div>
      </div>
    </div>
  );
}
