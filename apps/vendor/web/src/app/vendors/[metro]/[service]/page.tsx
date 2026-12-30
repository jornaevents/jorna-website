// "Indian wedding photographers in New Jersey" and the rest — see
// lib/directoryPages.ts. Built once per deploy; the list links to each
// vendor's live page in the client app.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { clientAppUrl } from "@/lib/clientApp";
import {
  METROS,
  SERVICES,
  SITE,
  findMetro,
  findService,
  pagePath,
  vendorsFor,
} from "@/lib/directoryPages";
import { DirectoryFooter, DirectoryNav } from "@/components/landing/directory";
import { Display, Eyebrow, Lede, PillLink, Questions, SmartLink, wrap, LandingShell } from "@/components/landing/ui";

export const dynamicParams = false;

export function generateStaticParams() {
  return METROS.flatMap((m) => SERVICES.map((s) => ({ metro: m.slug, service: s.slug })));
}

type Params = Promise<{ metro: string; service: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { metro: m, service: s } = await params;
  const metro = findMetro(m);
  const service = findService(s);
  if (!metro || !service) return {};
  const title = `${service.plural} ${metro.inName} — Jorna`;
  return {
    title,
    description: `${service.intro} Compare ${service.short} ${metro.inName}, see prices, and get their contact details on Jorna.`,
    alternates: { canonical: `${SITE}/app${pagePath(metro, service)}` },
    openGraph: { title, url: `${SITE}/app${pagePath(metro, service)}` },
  };
}

export default async function DirectoryServicePage({ params }: { params: Params }) {
  const { metro: m, service: s } = await params;
  const metro = findMetro(m);
  const service = findService(s);
  if (!metro || !service) notFound();
  const vendors = await vendorsFor(metro, service);
  const browse = clientAppUrl(`/marketplace?service=${service.key}`);

  return (
    <LandingShell>
      <DirectoryNav />

      <section className={`${wrap} flex flex-col gap-6 pb-12 pt-12 lg:pt-[68px]`}>
        <nav aria-label="Breadcrumb" className="text-[12px] text-(--l-ink-soft)">
          <SmartLink href="/vendors/" className="hover:underline">Vendors</SmartLink>
          {" / "}
          <SmartLink href={pagePath(metro)} className="hover:underline">{metro.name.replace(/^the /, "")}</SmartLink>
        </nav>
        <Eyebrow>{metro.towns.slice(0, 5).join(" · ")}</Eyebrow>
        <Display as="h1" size="xl" lines={[service.plural, metro.inName]} />
        <div className="max-w-[720px]">
          <Lede>{service.intro}</Lede>
        </div>
        <div className="flex flex-wrap items-center gap-5">
          <PillLink href={clientAppUrl("/login?mode=register")}>Plan your event on Jorna</PillLink>
          <SmartLink href={browse} className="text-[13px] text-(--l-maroon) underline underline-offset-4">
            Browse with prices and filters →
          </SmartLink>
        </div>
      </section>

      <section className="border-t border-(--l-line)">
        <div className={`${wrap} flex flex-col gap-6 py-12`}>
          <h2 className="l-serif text-[30px] text-(--l-maroon)">
            {vendors.length > 0 ? `${vendors.length} on Jorna` : "Coming soon"}
          </h2>
          {vendors.length > 0 ? (
            <ul className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
              {vendors.map((v) => (
                <li key={v.vendorId} className="border-t border-(--l-line) py-4">
                  <SmartLink
                    href={clientAppUrl(`/vendor?id=${v.vendorId}`)}
                    className="text-[16px] font-medium text-(--l-ink) hover:text-(--l-maroon)"
                  >
                    {v.name}
                  </SmartLink>
                  <p className="text-[13px] text-(--l-ink-soft)">
                    {[v.serviceName, v.location].filter(Boolean).join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-(--l-ink-soft)">
              We&apos;re adding {service.short} {metro.inName} now.{" "}
              <SmartLink href={browse} className="text-(--l-maroon) underline">See everyone on Jorna</SmartLink>.
            </p>
          )}
          <p className="text-[12px] text-(--l-ink-soft)">
            Prices are the vendor&apos;s own when they publish them, otherwise a typical range for the area. Contact details
            are on each vendor&apos;s page once you sign in.
          </p>
        </div>
      </section>

      <Questions
        lines={["Before you", "reach out"]}
        body={`What families ${metro.inName} usually ask ${service.short} first.`}
        items={service.questions}
      />

      <section className="border-t border-(--l-line)">
        <div className={`${wrap} flex flex-col gap-4 py-12`}>
          <h2 className="text-[13px] font-semibold text-(--l-ink)">More {metro.inName}</h2>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
            {SERVICES.filter((other) => other.slug !== service.slug).map((other) => (
              <li key={other.slug}>
                <SmartLink href={pagePath(metro, other)} className="text-(--l-maroon) underline underline-offset-4">
                  {other.plural}
                </SmartLink>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <DirectoryFooter />
    </LandingShell>
  );
}
