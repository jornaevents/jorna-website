import type { FeatureSlide } from "./feature-carousel";

export const businessFeatures: FeatureSlide[] = [
  {
    label: "Workspace",
    eyebrow: "THE JORNA VENDOR WORKSPACE",
    title: <>Less juggling.<br />More room for your craft.</>,
    description: "See your next event, leads that need attention, bookings, messages and calendar together. Start your day knowing what needs you.",
    detail: <p className="text-xs leading-[18px]">Actual Jorna workspace · Values shown belong to the supplied dashboard example.</p>,
    image: {
      file: "workspace-overview",
      alt: "Jorna overview showing the next event, leads to follow up, client conversations and the calendar.",
      preview: [656.64, 456],
      expanded: [858, 596],
    },
  },
  {
    label: "Leads & follow-ups",
    eyebrow: "02 / LEADS & FOLLOW-UPS",
    title: <>Know who’s waiting.<br />Know your next step.</>,
    description: "Track inquiries and negotiations in one pipeline. See which conversations need your attention, who is waiting on a client, and the event dates and estimated value behind each lead.",
    detail: <p className="text-xs leading-[18px]">Follow up with context &nbsp;/&nbsp; Sort by recent activity, upcoming events or value</p>,
    tone: "maroon",
    image: {
      file: "leads",
      alt: "Leads pipeline showing client inquiries, event dates, estimated values and follow-up statuses.",
      preview: [530.513, 456],
      expanded: [693, 596],
      crop: { width: "119.9%", height: "101.52%", left: "-19.9%" },
    },
  },
  {
    label: "Bookings",
    eyebrow: "03 / BOOKINGS",
    title: <>From signature<br />to the celebration.</>,
    description: "Keep each client, offering, event date, venue and booking total in view. Separate deposits due, upcoming celebrations and completed events without piecing details together.",
    tone: "cream",
    image: {
      file: "bookings",
      alt: "Bookings workspace listing clients, offerings, celebration dates, venues and totals.",
      preview: [664, 356.615],
      expanded: [1104, 593],
      crop: { width: "119.9%", height: "155.04%", left: "-19.9%" },
    },
  },
];

export const storefrontFeatures: FeatureSlide[] = [
  {
    label: "Profile editor",
    title: "Make every offering clear.",
    description: "Edit your business profile and manage packages with their own prices and coverage. Use your usual contract defaults, with package-specific terms where needed.",
    image: {
      file: "storefront-editor",
      alt: "Vendor profile editor showing business details, service area and individually priced offerings.",
      preview: [578.409, 456],
      expanded: [756, 596],
      crop: { width: "119.9%", height: "111.11%", left: "-19.9%" },
    },
  },
  {
    label: "Public storefront",
    title: "A public profile, ready to be discovered.",
    description: "Bring your story, location, travel radius and offerings together, so clients can choose the services that fit their celebration.",
    tone: "cream",
    image: {
      file: "public-storefront",
      alt: "Public storefront showing a vendor’s story, service area and bookable offerings.",
      preview: [661.218, 456],
      expanded: [864, 596],
      crop: { width: "109.89%", height: "142.86%", left: "-4.95%", top: "-12.14%" },
    },
  },
];

export const contractFeatures: FeatureSlide[] = [
  {
    label: "Contract library",
    title: "Contract library",
    description: "See drafts, sent agreements, and signature statuses in one place.",
    image: {
      file: "contracts",
      alt: "Contract library with draft, awaiting signature and signed agreements.",
      preview: [664, 441.585],
      expanded: [896, 596],
      crop: { width: "119.9%", height: "125%", left: "-19.9%" },
    },
  },
  {
    label: "Signed agreement",
    eyebrow: "EVERY DETAIL, IN WRITING",
    title: <>From “agreed”<br />to signed.</>,
    description: "Keep the offering, event details, total and payment schedule together in the signed agreement.",
    detail: (
      <ol role="list" className="flex flex-col gap-[21px] text-[14px] leading-[21px] text-(--l-maroon)">
        <li><span aria-hidden="true">01 &nbsp;</span>Download the signed PDF</li>
        <li><span aria-hidden="true">02 &nbsp;</span>View the agreement as your client</li>
        <li><span aria-hidden="true">03 &nbsp;</span>Add an addendum or cancellation agreement when plans change</li>
      </ol>
    ),
    tone: "cream",
    image: {
      file: "signed-agreement",
      alt: "Signed agreement showing the wedding arrangements, payment schedule and signing information.",
      preview: [471.698, 456],
      expanded: [617, 596],
      crop: { width: "156.25%", height: "188.68%", left: "-41.41%", top: "-2.83%" },
    },
  },
];
