/**
 * The content model. Every field here can be edited in WordPress (Secure
 * Custom Fields); the names are the SCF field names, so the JSON from
 * WordPress maps onto these types without renaming. Layout and visuals stay
 * in code.
 */

export type Media = { url: string; width: number; height: number; alt: string };

export type Seo = {
  title: string;
  description: string;
  image: Media | null;
  noindex: boolean;
};

export type LinkItem = { label: string; url: string };

export type Row = { label: string; value: string };

/** A card: feature tiles, steps, security items, promises, ways to reach us, download builds. */
export type Card = {
  title: string;
  body: string;
  /** An icon from the design's icon set (see components/icons.tsx). */
  icon: string;
  /** Picks a coded visual or layout slot. Unknown keys fall back to a plain card. */
  visual: string;
  badge: string;
  link_label: string;
  link_url: string;
};

export type Faq = { question: string; answer: string };

export type Person = {
  name: string;
  role: string;
  bio: string;
  github_url: string;
  photo: Media | null;
};

export type SectionHead = { kicker: string; title: string; lead: string };

export type Hero = { kicker: string; title: string; title_accent: string; lead: string };

export type Settings = {
  site_name: string;
  description: string;
  announcement_badge: string;
  announcement_text: string;
  announcement_url: string;
  github_url: string;
  docs_url: string;
  releases_url: string;
  issues_url: string;
  security_url: string;
  contact_email: string;
  privacy_email: string;
  copyright_holder: string;
  footer_note: string;
  download_label: string;
  /** The Contact Form 7 form the contact page sends to (CF7_FORM_ID overrides it). */
  contact_form_id: number;
  default_share_image: Media | null;
};

export type FooterGroup = { title: string; items: LinkItem[] };

export type Menus = { primary: LinkItem[]; footer: FooterGroup[] };

export type HomeContent = {
  seo: Seo;
  hero: Hero & { note: string; windows_label: string; linux_label: string };
  floats: string[];
  platforms: {
    intro: string;
    groups: { label: string; marks: { name: string; note: string }[] }[];
    footnote: string;
  };
  facts: { value: string; unit: string; label: string }[];
  compare: SectionHead & {
    manual_title: string;
    manual_badge: string;
    manual_steps: string[];
    shipcove_title: string;
    shipcove_badge: string;
  };
  product: SectionHead;
  features: Card[];
  how: SectionHead;
  steps: Card[];
  security: SectionHead;
  security_items: Card[];
  requirements: {
    kicker: string;
    title: string;
    computer_title: string;
    computer_rows: Row[];
    live_title: string;
    live_rows: Row[];
    warning: string;
    warning_link_label: string;
    warning_link_url: string;
  };
  faq: SectionHead & { link_label: string; link_url: string };
  faqs: Faq[];
  cta: { title: string; lead: string };
};

export type DownloadContent = {
  seo: Seo;
  hero: Hero;
  release_notes_label: string;
  app: SectionHead;
  builds: Card[];
  plugin: SectionHead & { tags: string[]; button_label: string };
  after: SectionHead;
  checksum: { title: string; intro: string; command: string; windows_note: string };
  move: Pick<Card, "badge" | "title" | "body" | "link_label" | "link_url">;
};

export type AboutContent = {
  seo: Seo;
  hero: Hero;
  story: { kicker: string; title: string; paragraphs: string[]; logo_note: string };
  promises_head: SectionHead;
  promises: Card[];
  timeline_head: SectionHead;
  timeline: { date: string; text: string }[];
  people_kicker: string;
  people: Person[];
  contribute_label: string;
  contribute_url: string;
};

export type ContactContent = {
  seo: Seo;
  hero: Hero;
  ways_head: SectionHead;
  ways: Card[];
  form_head: SectionHead & { warning: string };
  form: {
    name_label: string;
    email_label: string;
    topic_label: string;
    message_label: string;
    topics: string[];
    privacy_note: string;
    submit_label: string;
    sending_label: string;
    sent_title: string;
    sent_body: string;
    error_body: string;
  };
};

export type PrivacyContent = {
  seo: Seo;
  hero: Hero;
  in_short_title: string;
  in_short: string[];
  storage: Card[];
  /** WordPress page content (sanitized HTML). Each h2 starts a numbered section. */
  body_html: string;
  modified: string;
};
