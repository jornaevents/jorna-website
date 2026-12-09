"use client";

import { useEffect, useState } from "react";
import {
  Display,
  Eyebrow,
  LandingFooter,
  LandingNav,
  LandingShell,
  Lede,
  PillLink,
  Questions,
  SectionIntro,
  SmartLink,
  Steps,
  wrap,
} from "@/components/landing/ui";
import { useAuth } from "@/lib/auth";
import { FeatureCarousel } from "./feature-carousel";
import { businessFeatures, contractFeatures, storefrontFeatures } from "./features";

const assets = "/app/img/for-vendors";
/** The slide the #bookings link and the footer's "Bookings overview" open. */
const bookingsSlide = businessFeatures.findIndex((slide) => slide.label === "Bookings");
const contact = "mailto:jornaevents@gmail.com";
const section = `${wrap} flex scroll-mt-4 flex-col gap-6 py-16 lg:gap-8 lg:py-24`;
const sectionCopy = "text-[17px] leading-[1.65] text-(--l-ink-soft)";
const sectionLabel = "text-[11px] leading-[1.65] text-[#946620]";
const sectionTitle = "l-serif text-[clamp(36px,4.1vw,58px)] font-medium leading-[normal] text-(--l-maroon)";

const FAQ = [
  {
    q: "What can I showcase on my storefront?",
    a: "Present your portfolio alongside your services and products. Describe what you offer, the celebrations you work on and the locations you serve.",
  },
  {
    q: "How can relevant clients discover my business?",
    a: "Your work and offering help clients explore vendors for their celebration. Details such as category, location and event needs give your business useful context.",
  },
  {
    q: "Can I manage bookings on Jorna?",
    a: "Yes. Keep your event bookings together and see the client, celebration details and associated contract status in your workspace.",
  },
  {
    q: "Can I create my own booking contracts?",
    a: "Yes. Create and manage contracts for your bookings, including the agreed services or products, price and deposit terms. Review the details with your client before signing.",
  },
  {
    q: "When should clients pay a deposit?",
    a: "Agree on the price and deposit in the signed booking contract before the client pays. Keep the agreed terms with the booking so both sides have a clear reference.",
  },
];

function CelebrationPhoto({ className, eager = false }: { className: string; eager?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- local static export asset
    <img
      src={`${assets}/celebration.png`}
      alt="A candlelit reception table with marigolds, roses and dahlias"
      width={1024}
      height={1024}
      loading={eager ? "eager" : "lazy"}
      className={`object-cover ${className}`}
    />
  );
}

/** The Figma crop is positioned within a frame that scales with the page width. */
function WorkspaceImage({ file, alt, frameWidth = 1216, frameHeight, crop }: {
  file: string;
  alt: string;
  frameWidth?: number;
  frameHeight: number;
  crop?: { width: string; height: string; left: string; top?: string };
}) {
  return (
    <div className="sm:p-4 lg:p-8">
      <div
        className="relative overflow-hidden rounded-[10px] border border-[#d3bfae]"
        style={{ aspectRatio: `${frameWidth} / ${frameHeight}` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- local static export asset */}
        <img
          src={`${assets}/${file}.png`}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full max-w-none"
          style={crop}
        />
      </div>
    </div>
  );
}

export default function ForVendorsPage() {
  const { user } = useAuth();
  const register = "/login?mode=register&role=vendor";
  const join = user ? "/vendor-onboarding" : register;

  const [businessSlide, setBusinessSlide] = useState(0);
  const [storefrontSlide, setStorefrontSlide] = useState(0);
  const [contractSlide, setContractSlide] = useState(0);

  useEffect(() => {
    function selectBookingsFromHash() {
      if (window.location.hash === "#bookings") setBusinessSlide(bookingsSlide);
    }

    selectBookingsFromHash();
    window.addEventListener("hashchange", selectBookingsFromHash);
    return () => window.removeEventListener("hashchange", selectBookingsFromHash);
  }, []);

  return (
    <LandingShell>
      <LandingNav
        audience="For vendors"
        links={[
          { label: "Your storefront", href: "#storefront" },
          { label: "Business tools", href: "#business-tools" },
          { label: "For clients", href: "/for-clients" },
        ]}
        signIn="/login?role=vendor"
        getStarted={join}
        action={{ label: "Join as a vendor", href: join }}
        showMark={false}
      />

      <main>
        <section className={`${wrap} grid items-center gap-12 pb-16 pt-12 lg:grid-cols-[65fr_56fr] lg:gap-[clamp(32px,4.86vw,70px)] lg:pt-[68px]`}>
          <div className="flex flex-col items-start gap-7">
            <Eyebrow>For the people who make it happen</Eyebrow>
            <Display as="h1" size="xl" lines={["Your craft,", "in the spotlight.", "Your business,", "in one place."]} />
            <Lede>
              A home for your South Asian event business. Showcase your services and products, connect with relevant
              clients, and manage your bookings and contracts with Jorna.
            </Lede>
            <div className="flex flex-wrap items-center gap-[22px]">
              <PillLink href={join}>Create your storefront</PillLink>
              <SmartLink href="#business-tools" className="text-[13px] text-(--l-maroon) underline underline-offset-4">
                Explore the workspace
              </SmartLink>
            </div>
          </div>
          <div className="relative lg:h-[610px]">
            <CelebrationPhoto eager className="h-[360px] w-full rounded-lg lg:h-[540px] lg:w-[91.07%]" />
            <div className="relative -mt-20 ml-6 flex flex-col gap-2.5 rounded-lg bg-(--l-paper) p-[18px] shadow-(--l-shadow) sm:ml-24 lg:absolute lg:right-0 lg:top-[385px] lg:m-0 lg:w-[78.57%]">
              <p className="text-[10px] leading-[1.65] text-[#946620]">MADE FOR YOUR EVENT BUSINESS</p>
              <p className="l-serif text-[27px] font-medium leading-[normal] text-(--l-maroon)">One connected workspace.</p>
              <p className="text-[11px] leading-[1.65] text-(--l-ink-soft)">Storefront · leads · bookings · contracts</p>
            </div>
          </div>
        </section>

        <section className="border-y border-(--l-line)">
          <div className={`${wrap} flex flex-col gap-4 py-7 lg:flex-row lg:items-center lg:justify-between`}>
            <p className="text-[10px] uppercase text-(--l-ink-soft)">From first impression to signed booking</p>
            <ul className="flex flex-wrap gap-x-10 gap-y-2 lg:contents">
              {["Your storefront", "Your bookings", "Your contracts"].map((name) => (
                <li key={name} className="l-serif text-[26px] leading-[normal] text-(--l-maroon) lg:text-[29px]">
                  {name}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="business-tools" className="relative flex scroll-mt-4 flex-col gap-5 bg-[#ede1d2] py-6" aria-labelledby="business-tools-title">
          <span id="bookings" className="absolute top-0 scroll-mt-4" />
          <div className={`${wrap} flex flex-col gap-3 leading-[normal]`}>
            <p className="text-xs text-[#946620]">YOUR DAY, ORGANIZED</p>
            <h2 id="business-tools-title" className="l-serif text-[clamp(32px,3vw,40px)] font-medium text-(--l-maroon)">
              One workspace. Every next step.
            </h2>
            <p className="text-base text-(--l-ink-soft)">Explore your overview, follow-ups and confirmed bookings in one place.</p>
          </div>
          <FeatureCarousel label="Business tools" slides={businessFeatures} active={businessSlide} onChange={setBusinessSlide} />
        </section>

        <section id="storefront" className="flex scroll-mt-4 flex-col gap-6 py-16 lg:gap-9 lg:py-24" aria-labelledby="storefront-title">
          <div className={`${wrap} flex flex-col gap-6 lg:gap-9`}>
            <p className={sectionLabel}>04 / YOUR STOREFRONT</p>
            <h2 id="storefront-title" className={sectionTitle}>Your work. Your story.<br />Your own storefront.</h2>
            <p className={sectionCopy}>
              Show clients what they can book with you. Build your profile, add individually priced offerings,
              and let your business speak for itself.
            </p>
          </div>
          <FeatureCarousel label="Storefront previews" slides={storefrontFeatures} active={storefrontSlide} onChange={setStorefrontSlide} />
        </section>

        <section id="contracts" className="flex scroll-mt-4 flex-col gap-6 bg-[#ede1d2] py-16 lg:gap-8 lg:py-24" aria-labelledby="contracts-title">
          <div className={`${wrap} flex flex-col gap-6 lg:gap-8`}>
            <p className={sectionLabel}>05 / CONTRACTS &amp; SIGNATURES</p>
            <h2 id="contracts-title" className={sectionTitle}>Clear terms.<br />A confident start.</h2>
            <p className={sectionCopy}>
              Create, send and manage agreements in one document workspace. See drafts, contracts waiting on your client,
              those needing your signature, and signed agreements at a glance.
            </p>
          </div>
          <FeatureCarousel label="Contract previews" slides={contractFeatures} active={contractSlide} onChange={setContractSlide} />
        </section>

        <section className={section}>
          <p className={sectionLabel}>06 / EARNINGS &amp; PAYMENTS</p>
          <h2 className={sectionTitle}>Know what’s received.<br />See what’s still to come.</h2>
          <p className={sectionCopy}>
            Track retainers and final balances against your booking contracts. See received, due-soon and scheduled
            payments, filter by client or event, and export your records as a CSV.
          </p>
          <WorkspaceImage
            file="earnings"
            alt="Earnings workspace showing received payments, upcoming balances and the CSV export action."
            frameHeight={860.645}
            crop={{ width: "119.9%", height: "117.65%", left: "-19.9%" }}
          />
          <p className="text-[13px] leading-[1.65] text-(--l-ink-soft)">
            Clients pay through your stated payment method. Confirm received payments in Jorna to keep your records up to date.
          </p>
        </section>

        {/* ── Workflow ─────────────────────────────────────────────────── */}
        <section className={`${wrap} flex flex-col gap-12 py-20 lg:py-24`}>
          <SectionIntro
            eyebrow="From your first hello to the event itself"
            lines={["One home for the work", "behind the celebration."]}
            body="A considered way to present your business and keep the next steps organized, without losing the personal touch."
          />
          <Steps
            steps={[
              {
                title: "Make it yours",
                body: "Create your storefront. Add a portfolio, your services and products, and the details that help clients understand your business.",
              },
              {
                title: "Find your fit",
                body: "Help clients discover your individual offerings. Follow up on inquiries, discuss their celebration, and agree on the services that fit their needs.",
              },
              {
                title: "Bring it together",
                body: "Manage the booking, create the contract and agree on the price and deposit. Keep the signed terms with the event.",
              },
            ]}
          />
        </section>

        <Questions
          lines={["Your business.", "Your questions."]}
          body="A little more detail about bringing your event business to Jorna."
          items={FAQ}
          action={{ label: "Get in touch →", href: contact }}
        />

        {/* ── Closing ──────────────────────────────────────────────────── */}
        <section className="bg-(--l-maroon)">
          <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row">
            <div className="flex flex-col items-start gap-[26px] px-(--l-pad) py-16 lg:w-5/9 lg:shrink-0 lg:py-[76px]">
              <Eyebrow light>For the people who make it happen</Eyebrow>
              <Display light size="lg" lines={["Make room for", "your next chapter."]} />
              <Lede light>
                Show the work you’re proud of. Connect with clients. Bring your bookings and contracts into one home.
              </Lede>
              <PillLink href={join} tone="cream">
                Create your vendor storefront
              </PillLink>
            </div>
            <CelebrationPhoto className="h-[420px] w-full lg:h-[590px] lg:min-w-0 lg:flex-1" />
          </div>
        </section>
      </main>

      <LandingFooter
        showMark={false}
        tagline="Your celebration, brought together."
        groups={[
          {
            title: "Your business",
            links: [
              { label: "Your storefront", href: "#storefront" },
              { label: "Bookings overview", href: "#bookings", onClick: () => setBusinessSlide(bookingsSlide) },
              { label: "Create contracts", href: "#contracts" },
            ],
          },
          {
            title: "Explore Jorna",
            links: [
              { label: "For clients", href: "/for-clients" },
              { label: "About us", href: "/help/" },
              { label: "Contact us", href: contact },
            ],
          },
          { title: "The essentials", links: [{ label: "Help & FAQs", href: "/help/" }] },
        ]}
      />
    </LandingShell>
  );
}
