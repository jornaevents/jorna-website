import type { Metadata } from "next";
import { METROS, SERVICES, SITE, pagePath } from "@/lib/directoryPages";
import { DirectoryFooter, DirectoryNav } from "@/components/landing/directory";
import { Display, Eyebrow, SmartLink, wrap, LandingShell } from "@/components/landing/ui";

export const metadata: Metadata = {
  title: "South Asian wedding vendors by area — Jorna",
  description: "Indian wedding venues, caterers, photographers, decorators, DJs and henna artists in New Jersey and the Bay Area.",
  alternates: { canonical: `${SITE}/app/vendors/` },
};

export default function DirectoryIndexPage() {
  return (
    <LandingShell>
      <DirectoryNav />
      <section className={`${wrap} flex flex-col gap-6 pb-12 pt-12 lg:pt-[68px]`}>
        <Eyebrow>Where Jorna lists vendors</Eyebrow>
        <Display as="h1" size="xl" lines={["South Asian wedding vendors,", "by area"]} />
      </section>
      <section className="border-t border-(--l-line)">
        <div className={`${wrap} grid gap-10 py-12 md:grid-cols-2`}>
          {METROS.map((m) => (
            <div key={m.slug} className="flex flex-col gap-3">
              <SmartLink href={pagePath(m)} className="l-serif text-[32px] text-(--l-maroon) hover:underline">
                {m.name.replace(/^the /, "The ")}
              </SmartLink>
              <ul className="flex flex-col gap-1.5 text-[14px]">
                {SERVICES.map((s) => (
                  <li key={s.slug}>
                    <SmartLink href={pagePath(m, s)} className="text-(--l-ink) hover:text-(--l-maroon)">
                      {s.plural}
                    </SmartLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
      <DirectoryFooter />
    </LandingShell>
  );
}
