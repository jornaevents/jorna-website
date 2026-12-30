// City and service pages for search engines (directory Stage 1, "City and
// service pages for search"): one page per launch metro and service, built
// at deploy time with the vendors who serve that metro, so the names are in
// the HTML a crawler reads. Listings change between deploys; the page links
// into the client app, where the list is live.

import { API_BASE } from "@jorna/shared/lib/api";

export const SITE = "https://jornaevents.com";

export interface Metro {
  slug: string;
  name: string;
  /** "in New Jersey" / "in the Bay Area" */
  inName: string;
  /** Where the searches start. A vendor shows up if one of these is within
   *  its travel radius (a venue: near enough to one), so the page lists who
   *  serves the metro rather than who is near its middle. */
  anchors: { town: string; latitude: number; longitude: number }[];
  towns: string[];
}

export const METROS: Metro[] = [
  {
    slug: "new-jersey",
    name: "New Jersey",
    inName: "in New Jersey",
    anchors: [
      { town: "Edison", latitude: 40.5187, longitude: -74.4121 },
      { town: "Paramus", latitude: 40.9445, longitude: -74.0754 },
      { town: "Princeton", latitude: 40.3573, longitude: -74.6672 },
      { town: "Parsippany", latitude: 40.8579, longitude: -74.4259 },
    ],
    towns: ["Edison", "Iselin", "Piscataway", "Jersey City", "Princeton", "Parsippany", "Somerset", "Paramus"],
  },
  {
    slug: "bay-area",
    name: "the Bay Area",
    inName: "in the Bay Area",
    anchors: [
      { town: "Fremont", latitude: 37.5485, longitude: -121.9886 },
      { town: "San Jose", latitude: 37.3382, longitude: -121.8863 },
      { town: "Oakland", latitude: 37.8044, longitude: -122.2712 },
      { town: "San Ramon", latitude: 37.7799, longitude: -121.978 },
    ],
    towns: ["Fremont", "San Jose", "Santa Clara", "Sunnyvale", "Milpitas", "Pleasanton", "San Ramon", "Oakland"],
  },
];

export interface DirectoryService {
  slug: string;
  /** The taxonomy key the search takes. */
  key: string;
  /** "Indian wedding photographers" */
  plural: string;
  /** Lower-case, for sentences: "photographers" */
  short: string;
  intro: string;
  questions: { q: string; a: string }[];
}

export const SERVICES: DirectoryService[] = [
  {
    slug: "venues",
    key: "venue",
    plural: "Indian wedding venues",
    short: "venues",
    intro:
      "Banquet halls, hotel ballrooms and estates that host South Asian weddings: room for a baraat, a mandap and a fire ceremony, and space for a big guest list.",
    questions: [
      { q: "Can we bring our own Indian caterer?", a: "Many hotels and halls allow an outside caterer, sometimes for a fee or from an approved list. Ask before you book, and check the listing's details." },
      { q: "Is a baraat allowed?", a: "Some venues have a set route and timing for a baraat, and some limit horses or open flames. It's one of the first things to ask." },
    ],
  },
  {
    slug: "caterers",
    key: "catering",
    plural: "Indian wedding caterers",
    short: "caterers",
    intro:
      "Caterers who cook North and South Indian, Gujarati, Punjabi, Pakistani and Indo-Chinese menus for mehndi nights, sangeets, ceremonies and receptions.",
    questions: [
      { q: "How is catering priced?", a: "Usually per guest, with service staff, rentals, tax and gratuity on top. A listing shows the caterer's own published price when there is one, otherwise a typical range for the area." },
      { q: "Can they cater at our venue?", a: "Most travel to the venue. Some venues only allow caterers on their approved list, so check both sides." },
    ],
  },
  {
    slug: "photographers",
    key: "photography",
    plural: "Indian wedding photographers",
    short: "photographers",
    intro:
      "Photographers and videographers who know a multi-day South Asian wedding: the haldi, the mehndi, the baraat, the pheras or nikah, and the reception.",
    questions: [
      { q: "How many hours do we need?", a: "A main wedding day usually takes 8 to 10 hours. Each extra event, like the mehndi or sangeet, is often booked separately." },
      { q: "Do they also do video?", a: "Many do both photo and video. The listing says which." },
    ],
  },
  {
    slug: "decorators",
    key: "decor",
    plural: "Indian wedding decorators and mandaps",
    short: "decorators",
    intro:
      "Decor companies that build mandaps, stage backdrops, entrance pieces and floral installations for South Asian weddings and sangeets.",
    questions: [
      { q: "Do they bring the mandap?", a: "Most decorators rent and set up the mandap themselves. Some also do lighting and draping; the listing names what they offer." },
      { q: "How early should we book?", a: "Popular decorators book up months ahead for summer and wedding-season weekends." },
    ],
  },
  {
    slug: "djs",
    key: "dj",
    plural: "Indian wedding DJs",
    short: "DJs",
    intro:
      "DJs and MCs who play Bollywood, bhangra and Punjabi sets, run the baraat, and often bring dhol players and lighting.",
    questions: [
      { q: "Do they provide dhol for the baraat?", a: "Many DJs bring or book dhol players. Listings that offer dhol say so." },
      { q: "Is lighting included?", a: "Uplighting and dance floor lighting are often add-ons. Ask what the price covers." },
    ],
  },
  {
    slug: "henna-artists",
    key: "mehndi_artist",
    plural: "Bridal henna artists",
    short: "henna artists",
    intro: "Mehndi artists for the bride's henna and for guests at the mehndi party.",
    questions: [
      { q: "How long does bridal henna take?", a: "Full bridal henna on hands and feet usually takes several hours. Book the artist for the day before the wedding or earlier." },
      { q: "Can they do guests too?", a: "Most artists offer guest henna by the hour or bring a second artist for a big party." },
    ],
  },
];

export function findMetro(slug: string): Metro | undefined {
  return METROS.find((m) => m.slug === slug);
}

export function findService(slug: string): DirectoryService | undefined {
  return SERVICES.find((s) => s.slug === slug);
}

export function pagePath(metro: Metro, service?: DirectoryService): string {
  return service ? `/vendors/${metro.slug}/${service.slug}/` : `/vendors/${metro.slug}/`;
}

export interface PageVendor {
  vendorId: string;
  name: string;
  serviceName: string | null;
  location: string | null;
  rating: number | null;
}

interface SearchRow {
  vendor_id: string;
  business_name?: string | null;
  first_name?: string;
  last_name?: string;
  service_name?: string | null;
  location?: string | null;
  rating?: number | null;
}

/** Everyone who serves the metro for this service, at build time. A backend
 *  that can't be reached (CI's mocked builds) gives an empty list, and the
 *  page says listings are on their way instead of failing the build. */
export async function vendorsFor(metro: Metro, service: DirectoryService): Promise<PageVendor[]> {
  const found = new Map<string, PageVendor>();
  for (const anchor of metro.anchors) {
    const query = new URLSearchParams({
      service: service.key,
      latitude: String(anchor.latitude),
      longitude: String(anchor.longitude),
      limit: "100",
    });
    let rows: SearchRow[] = [];
    try {
      const res = await fetch(`${API_BASE}/vendors/search?${query}`, { signal: AbortSignal.timeout(8000) });
      if (res.ok) rows = ((await res.json()) as { items?: SearchRow[] }).items ?? [];
    } catch {
      rows = [];
    }
    for (const row of rows) {
      if (found.has(row.vendor_id)) continue;
      const name = row.business_name?.trim() || `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim();
      if (!name) continue;
      found.set(row.vendor_id, {
        vendorId: row.vendor_id,
        name,
        serviceName: row.service_name ?? null,
        location: row.location ?? null,
        rating: row.rating ?? null,
      });
    }
  }
  return [...found.values()].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name));
}
