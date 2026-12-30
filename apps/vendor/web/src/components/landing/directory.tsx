// The header and footer of the city and service pages (app/vendors): the
// For clients page's, with links that work from a page that isn't it.

import { clientAppUrl } from "@/lib/clientApp";
import { LandingFooter, LandingNav } from "@/components/landing/ui";
import { METROS, pagePath } from "@/lib/directoryPages";

export function DirectoryNav() {
  return (
    <LandingNav
      audience="For celebrants"
      links={[
        { label: "How it works", href: "/for-clients#how-it-works" },
        { label: "Find vendors", href: clientAppUrl("/marketplace") },
        { label: "For vendors", href: "/for-vendors" },
      ]}
      signIn="/login"
      getStarted={clientAppUrl("/login?mode=register")}
      action={{ label: "Plan your celebration", href: clientAppUrl("/login?mode=register") }}
    />
  );
}

export function DirectoryFooter() {
  return (
    <LandingFooter
      tagline="Your celebration, brought together with the right offerings."
      groups={[
        {
          title: "Vendors by area",
          links: METROS.map((m) => ({ label: m.name.replace(/^the /, "The "), href: pagePath(m) })),
        },
        {
          title: "Explore Jorna",
          links: [
            { label: "For clients", href: "/for-clients" },
            { label: "For vendors", href: "/for-vendors" },
          ],
        },
        { title: "The essentials", links: [{ label: "Help & FAQs", href: "/help/" }] },
      ]}
    />
  );
}
