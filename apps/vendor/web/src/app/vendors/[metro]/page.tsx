import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { clientAppUrl } from "@/lib/clientApp";
import { METROS, SERVICES, SITE, findMetro, pagePath } from "@/lib/directoryPages";
import { DirectoryFooter, DirectoryNav } from "@/components/landing/directory";
import { Display, Eyebrow, Lede, PillLink, SmartLink, wrap, LandingShell } from "@/components/landing/ui";

export const dynamicParams = false;

export function generateStaticParams() {
  return METROS.map((m) => ({ metro: m.slug }));
}

type Params = Promise<{ metro: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const metro = findMetro((await params).metro);
  if (!metro) return {};
  return {
    title: `South Asian wedding vendors ${metro.inName} — Jorna`,
    description: `Indian wedding venues, caterers, photographers, decorators, DJs and henna artists ${metro.inName}. Compare them and plan your event on Jorna.`,
    alternates: { canonical: `${SITE}/app${pagePath(metro)}` },
  };
}

export default async function DirectoryMetroPage({ params }: { params: Params }) {
  const metro = findMetro((await params).metro);
  if (!metro) notFound();
  return (
    <LandingShell>
      <DirectoryNav />
      <section className={`${wrap} flex flex-col gap-6 pb-12 pt-12 lg:pt-[68px]`}>
        <Eyebrow>{metro.towns.join(" · ")}</Eyebrow>
        <Display as="h1" size="xl" lines={["South Asian wedding vendors", metro.inName]} />
        <div className="max-w-[720px]">
          <Lede>
            Everyone you need for a mehndi, sangeet, wedding or reception {metro.inName}, in one place, with prices and a
            planner that keeps track of who you&apos;ve contacted and booked.
          </Lede>
        </div>
        <PillLink href={clientAppUrl("/login?mode=register")}>Plan your event on Jorna</PillLink>
      </section>
      <section className="border-t border-(--l-line)">
        <ul className={`${wrap} grid gap-x-10 py-12 sm:grid-cols-2 lg:grid-cols-3`}>
          {SERVICES.map((s) => (
            <li key={s.slug} className="flex flex-col gap-2 border-t border-(--l-line) py-6">
              <SmartLink href={pagePath(metro, s)} className="l-serif text-[26px] text-(--l-maroon) hover:underline">
                {s.plural}
              </SmartLink>
              <p className="text-[13px] leading-[1.7] text-(--l-ink-soft)">{s.intro}</p>
            </li>
          ))}
        </ul>
      </section>
      <DirectoryFooter />
    </LandingShell>
  );
}
