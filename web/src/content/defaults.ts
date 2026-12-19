/**
 * The approved copy from the design, used whenever WordPress is not set up,
 * can't be reached, or sends a field that doesn't pass its schema. The seed
 * command (`wp shipcove-site seed`) loads the same text into WordPress.
 *
 * Bracketed values like [CONTACT EMAIL] are placeholders the design left
 * open. Fill them in WordPress before launch.
 */
import type {
  AboutContent,
  Card,
  ContactContent,
  DownloadContent,
  HomeContent,
  Menus,
  PrivacyContent,
  Seo,
  Settings,
} from "./types";

const GH = "https://github.com/sayandey18/shipcove";

const card = (c: Partial<Card> & Pick<Card, "title" | "body">): Card => ({
  icon: "",
  visual: "",
  badge: "",
  link_label: "",
  link_url: "",
  ...c,
});

const seo = (title: string, description: string): Seo => ({ title, description, image: null, noindex: false });

export const defaultSettings: Settings = {
  site_name: "Shipcove",
  description: "Publish WordPress Studio sites to your live host in one click, with a backup first and a rollback ready.",
  announcement_badge: "New",
  announcement_text: "WPShip is now Shipcove",
  announcement_url: "/about",
  github_url: GH,
  docs_url: `${GH}/blob/main/docs/SETUP.md`,
  releases_url: `${GH}/releases`,
  issues_url: `${GH}/issues/new/choose`,
  security_url: `${GH}/security/advisories/new`,
  contact_email: "[CONTACT EMAIL]",
  privacy_email: "[PRIVACY EMAIL]",
  copyright_holder: "[COPYRIGHT HOLDER]",
  footer_note:
    "The WordPress® trademarks are the intellectual property of the WordPress Foundation, and the Woo® and WooCommerce® trademarks are the intellectual property of WooCommerce, Inc. Uses of the WordPress®, Woo®, and WooCommerce® names on this website are for identification purposes only and do not imply an endorsement by the WordPress Foundation or WooCommerce, Inc. Shipcove is not endorsed or owned by, or affiliated with, the WordPress Foundation, WooCommerce, Inc., WordPress Studio, Plesk, or cPanel.",
  download_label: "Download",
  contact_form_id: 0,
  default_share_image: null,
};

export const defaultMenus: Menus = {
  // Page links only: no #section links, so every item opens a page of its own.
  primary: [
    { label: "Home", url: "/" },
    { label: "Download", url: "/download" },
    { label: "About", url: "/about" },
    { label: "Contact", url: "/contact" },
    { label: "Docs", url: `${GH}/blob/main/docs/SETUP.md` },
  ],
  footer: [
    {
      title: "Product",
      items: [
        { label: "Overview", url: "/" },
        { label: "Download", url: "/download" },
        { label: "Release notes", url: `${GH}/releases` },
      ],
    },
    {
      title: "Resources",
      items: [
        { label: "Setup guide", url: `${GH}/blob/main/docs/SETUP.md` },
        { label: "Troubleshooting", url: `${GH}/blob/main/docs/TROUBLESHOOTING.md` },
        { label: "Known limitations", url: `${GH}/blob/main/docs/KNOWN-LIMITATIONS.md` },
        { label: "Report an issue", url: `${GH}/issues/new/choose` },
      ],
    },
    {
      title: "Project",
      items: [
        { label: "About", url: "/about" },
        { label: "Contact", url: "/contact" },
        { label: "Privacy", url: "/privacy" },
        { label: "GitHub", url: GH },
      ],
    },
  ],
};

export const defaultHome: HomeContent = {
  seo: seo(
    "Shipcove: publish WordPress Studio sites to your live host",
    "Shipcove publishes the WordPress site you built in WordPress Studio to your real host, with a backup first and a one-click rollback. Free for Windows and Linux.",
  ),
  hero: {
    kicker: "",
    title: "Your Studio site, live.",
    title_accent: "In one safe click.",
    lead: "Shipcove publishes the WordPress site you built in WordPress Studio to your real host. It backs up the live site first, swaps the new version in over HTTPS, and keeps a rollback one click away.",
    note: "Free and open source · No SSH or FTP · Works with any PHP host on HTTPS",
    windows_label: "Download for Windows",
    linux_label: "Download for Linux",
  },
  floats: ["Live site backed up first", "Roll back in one click", "Signed, HTTPS only"],
  platforms: {
    intro: "Runs on your computer. Publishes to the host you already have.",
    groups: [
      {
        label: "Your computer",
        marks: [
          { name: "Windows", note: "64-bit" },
          { name: "Linux", note: ".deb · AppImage" },
        ],
      },
      {
        label: "Your stack",
        marks: [
          { name: "WordPress", note: "6.0+" },
          { name: "PHP", note: "7.4+" },
          { name: "MySQL", note: "" },
          { name: "MariaDB", note: "" },
          { name: "WordPress Studio", note: "" },
        ],
      },
      {
        label: "Your host",
        marks: [
          { name: "Plesk", note: "" },
          { name: "cPanel", note: "" },
          { name: "Any panel", note: "on HTTPS" },
        ],
      },
    ],
    footnote: "Checked by hand on a real Plesk server. Nothing depends on one control panel.",
  },
  facts: [
    { value: "1", unit: " click", label: "to publish once your live site is connected" },
    { value: "3", unit: "", label: "newest backups kept on your server, automatically" },
    { value: "8", unit: " MiB", label: "upload chunks that pick up after a dropped connection" },
    { value: "0", unit: "", label: "analytics or telemetry. Your sites stay yours" },
  ],
  compare: {
    kicker: "The last step, solved",
    title: "Going live used to take an afternoon.",
    lead: "WordPress Studio made building locally easy. Shipcove does the part that came after, the same careful way every time.",
    manual_title: "By hand",
    manual_badge: "7 steps · no way back",
    manual_steps: [
      "Export the database from Studio",
      "Convert SQLite to MySQL",
      "Zip and upload wp-content over FTP",
      "Import the SQL in phpMyAdmin",
      "Search and replace every URL",
      "Repair serialized data that broke",
      "Hope there's a backup somewhere",
    ],
    shipcove_title: "With Shipcove",
    shipcove_badge: "1 click · rollback ready",
  },
  product: {
    kicker: "Product",
    title: "Every careful step of a publish, done for you.",
    lead: "The steps a careful developer would take by hand, in the same order, every time. You watch each one happen.",
  },
  features: [
    card({
      visual: "progress",
      title: "Watch every step, live",
      body: "Export, upload, checks, import, URL rewrite, backup and switch-over, each with its own status. Cancel at any point before the switch.",
    }),
    card({
      visual: "backup",
      title: "Backup before every publish",
      body: "The live database and folders are saved first. The 3 newest backups stay on your server.",
    }),
    card({ visual: "accounts", title: "Live accounts kept", body: "Users and passwords on the live site stay as they are by default." }),
    card({
      visual: "rollback",
      title: "One-click rollback",
      body: "Every publish and rollback is recorded on your server. Changed your mind? Undo it from History, or undo the undo.",
    }),
    card({
      visual: "urls",
      title: "URLs rewritten, even in serialized data",
      body: "Widgets, page builders and plugin settings keep working, because string lengths are fixed without ever unserializing your data.",
    }),
    card({
      visual: "sqlite",
      title: "SQLite to MySQL",
      body: "Studio sites run on SQLite. Shipcove converts the database for your live MySQL or MariaDB server.",
    }),
    card({ visual: "resumable", title: "Big sites, resumable", body: "Packages upload in chunks. A dropped connection picks up where it stopped." }),
    card({
      visual: "holding",
      title: "Visitors see a holding page",
      body: "While the switch happens, visitors get a short maintenance page instead of a half-updated site.",
    }),
    card({
      visual: "swap",
      title: "A swap, not a slow overwrite",
      body: "New tables load beside the live ones, then switch in within seconds. Permalinks are rebuilt after.",
    }),
  ],
  how: {
    kicker: "How it works",
    title: "Set up once. Publish whenever you like.",
    lead: "Three steps the first time. After that, it's one button.",
  },
  steps: [
    card({
      visual: "receiver",
      title: "Install the receiver",
      body: "Add the free Shipcove Receiver plugin to your live site and create an access key under Settings → Shipcove.",
    }),
    card({
      visual: "connect",
      title: "Connect the app",
      body: "Paste the connection string into Target hosts and test it. The secret stays encrypted on your computer.",
    }),
    card({ visual: "publish", title: "Publish to live site", body: "Pick your Studio site and click once. If you change your mind, roll back from History." }),
  ],
  security: {
    kicker: "Security",
    title: "Built so a publish can't hurt your live site.",
    lead: "Your files go straight from your computer to your server. Nothing passes through us, and every step is checked before it runs.",
  },
  security_items: [
    card({ icon: "lock", title: "HTTPS only", body: "The app and plugin talk only over your site's HTTPS address. The plugin refuses anything else." }),
    card({ icon: "key", title: "Signed requests", body: "Every request is signed with HMAC-SHA256. The secret itself is never sent." }),
    card({ icon: "file", title: "Every file checked", body: "Each file is checked against its SHA-256 checksum before anything changes." }),
    card({ icon: "code", title: "Restricted SQL", body: "Only CREATE TABLE and INSERT statements from a package are allowed to run." }),
    card({ icon: "shield", title: "Guessing blocked", body: "30 failed attempts in 5 minutes blocks that address for 15 minutes." }),
    card({ icon: "eye_off", title: "No tracking", body: "No analytics, no telemetry. Secrets stay in Windows or your Linux keyring." }),
  ],
  requirements: {
    kicker: "Requirements",
    title: "What you need.",
    computer_title: "On your computer",
    computer_rows: [
      { label: "Windows", value: "64-bit installer" },
      { label: "Debian and Ubuntu", value: ".deb package" },
      { label: "Other Linux", value: "AppImage" },
      { label: "WordPress Studio", value: "with your site" },
      { label: "macOS", value: "not supported yet" },
    ],
    live_title: "On your live site",
    live_rows: [
      { label: "WordPress", value: "6.0 or newer" },
      { label: "PHP", value: "7.4 or newer" },
      { label: "Database", value: "MySQL or MariaDB" },
      { label: "Connection", value: "HTTPS" },
      { label: "Install type", value: "single site, no multisite" },
    ],
    warning:
      "Shipcove is in test releases. A publish replaces content added on the live site since your last publish, such as orders, comments and form entries, so try your first publish on a staging site.",
    warning_link_label: "See known limitations",
    warning_link_url: `${GH}/blob/main/docs/KNOWN-LIMITATIONS.md`,
  },
  faq: { kicker: "FAQ", title: "Questions, answered.", lead: "Can't find yours?", link_label: "Ask us", link_url: "/contact" },
  faqs: [
    {
      question: "Is Shipcove free?",
      answer: "Yes. The app, the engine and the plugin are free and open source under GPL-2.0-or-later, built in public on GitHub.",
    },
    {
      question: "Which hosts does it work with?",
      answer:
        "Any host that runs WordPress 6.0+ on PHP 7.4+ with MySQL or MariaDB over HTTPS. Nothing depends on a particular control panel: it has been checked by hand on Plesk, and the setup guide covers cPanel too. You don't need SSH or FTP.",
    },
    {
      question: "What if something goes wrong?",
      answer: "Shipcove backs up the live site before it changes anything. Roll back from History in the app with one click.",
    },
    {
      question: "What happens to orders or comments on the live site?",
      answer:
        "A publish replaces the live database, so content added there since your last publish is overwritten. Live user accounts are kept by default.",
    },
    { question: "Does it work on a Mac?", answer: "Not yet. The app runs on Windows and Linux 64-bit today." },
    {
      question: "I used WPShip. What changes?",
      answer: "WPShip is now Shipcove. Install the new app and plugin, and your target hosts, keys, history and backups come with you.",
    },
  ],
  cta: { title: "Your next publish is one click away.", lead: "Free for Windows and Linux. Set up in a few minutes." },
};

export const defaultDownload: DownloadContent = {
  seo: seo(
    "Download Shipcove for Windows and Linux",
    "Download the free Shipcove desktop app for Windows or Linux and the Shipcove Receiver plugin for your live WordPress site.",
  ),
  hero: {
    kicker: "Download · free · GPL-2.0-or-later",
    title: "Download",
    title_accent: "Shipcove.",
    lead: "The desktop app goes on your computer. The free Shipcove Receiver plugin goes on your live WordPress site. No account needed.",
  },
  release_notes_label: "Release notes",
  app: { kicker: "On your computer", title: "The desktop app.", lead: "Pick the build for your system. macOS isn't supported yet." },
  builds: [
    card({
      visual: "windows",
      icon: "windows",
      badge: "Most people",
      title: "Windows",
      body: "64-bit. The installer isn't code-signed yet, so the first time Windows shows a SmartScreen warning: choose More info, then Run anyway.",
      link_label: "Download for Windows",
    }),
    card({
      visual: "deb",
      icon: "terminal",
      title: "Debian and Ubuntu",
      body: "Install with sudo apt install, then open Shipcove from your apps. Needs GNOME Keyring or KWallet.",
      link_label: "Download .deb",
    }),
    card({
      visual: "appimage",
      icon: "terminal",
      title: "Other Linux",
      body: "No install needed: make it executable and run it. Needs GNOME Keyring or KWallet.",
      link_label: "Download AppImage",
    }),
  ],
  plugin: {
    kicker: "On your live site",
    title: "The Shipcove Receiver plugin.",
    lead: "Upload it under Plugins → Add New Plugin → Upload Plugin, then create an access key under Settings → Shipcove.",
    tags: ["WordPress 6.0+", "PHP 7.4+", "MySQL or MariaDB", "HTTPS", "Single site"],
    button_label: "Download plugin ZIP",
  },
  after: { kicker: "Before and after you install", title: "Check it. Bring your history.", lead: "" },
  checksum: {
    title: "Check your download",
    intro: "Put the file next to SHA256SUMS from the release and run:",
    command: "sha256sum -c SHA256SUMS --ignore-missing",
    windows_note: "On Windows, run Get-FileHash in PowerShell and compare the hash.",
  },
  move: {
    badge: "Coming from WPShip?",
    title: "Your hosts, keys, history and backups come with you.",
    body: "Shipcove was called WPShip up to app 0.5.0 and plugin 1.0.6. Uninstall WPShip, install Shipcove, then add Shipcove Receiver next to WPShip Receiver.",
    link_label: "Moving from WPShip, step by step",
    link_url: `${GH}/blob/main/docs/SETUP.md`,
  },
};

export const defaultAbout: AboutContent = {
  seo: seo(
    "About Shipcove",
    "Shipcove is an independent, open-source project that makes publishing a WordPress Studio site to a live host safe and simple.",
  ),
  hero: {
    kicker: "About",
    title: "Going live should be",
    title_accent: "the easy part.",
    lead: "Shipcove is an independent, open-source project for people who build WordPress sites on their own computer and want them online without an afternoon of exports, uploads and search-and-replace.",
  },
  story: {
    kicker: "Why it exists",
    title: "Building locally got easy. Going live didn't.",
    paragraphs: [
      "WordPress Studio made it simple to build a site on your own computer. Putting that site on a real server was still manual and easy to get wrong: a missed URL, a database that won't import, a live site with no way back.",
      "Shipcove turns that step into one button, and takes a backup first so the button is safe to press.",
    ],
    logo_note:
      "The name is a ship leaving a safe harbour. The logo's two sails meet in a point, like an arrow pointing up, for the same reason.",
  },
  promises_head: { kicker: "What we care about", title: "Four promises.", lead: "" },
  promises: [
    card({
      icon: "shield",
      title: "Safe by default",
      body: "The live site is backed up first and can be rolled back, and the app says so next to every button that replaces it.",
    }),
    card({
      icon: "idea",
      title: "Plain words",
      body: "You shouldn't need to be a developer to publish your own site, so the app names things by what they mean.",
    }),
    card({ icon: "file", title: "Honest about limits", body: "What has and hasn't been tested is published, and updated with every release." }),
    card({ icon: "code", title: "Open by default", body: "The app, the engine and the plugin are GPL-2.0-or-later and built in public on GitHub." }),
  ],
  timeline_head: { kicker: "The story so far", title: "Shipped in public.", lead: "Every release, with what changed, is on GitHub." },
  timeline: [
    { date: "December 2026", text: "First test release, as WPShip, for Windows." },
    { date: "December 2026", text: "A redesigned app that sits alongside WordPress Studio, and Linux packages." },
    { date: "December 2026", text: "WPShip becomes Shipcove, with a new home on GitHub." },
  ],
  people_kicker: "Who builds it",
  people: [
    {
      name: "[MAINTAINER NAME]",
      role: "",
      bio: "[ONE OR TWO LINES ABOUT THE MAINTAINER OR COMPANY]. Contributions are welcome: bug fixes, tests, documentation and reports from hosts that haven't been tested yet.",
      github_url: "",
      photo: null,
    },
  ],
  contribute_label: "Contribute on GitHub",
  contribute_url: GH,
};

export const defaultContact: ContactContent = {
  seo: seo(
    "Contact Shipcove",
    "Report a bug, suggest a feature, report a security issue privately, or send the Shipcove team a message.",
  ),
  hero: {
    kicker: "Contact",
    title: "Talk to",
    title_accent: "us.",
    lead: "Bugs and ideas move fastest on GitHub, where everyone can see the answer. For anything else, send a message.",
  },
  ways_head: { kicker: "Pick the fastest way", title: "Where to reach us.", lead: "" },
  ways: [
    card({
      icon: "bug",
      title: "Report a bug",
      body: "Include the app and plugin versions, your control panel and any error code starting with shipcove_.",
      link_label: "Open a bug report",
      link_url: `${GH}/issues/new/choose`,
    }),
    card({
      icon: "idea",
      title: "Suggest a feature",
      body: "Tell us the problem you want solved, not only the solution you have in mind.",
      link_label: "Request a feature",
      link_url: `${GH}/issues/new/choose`,
    }),
    card({
      icon: "lock",
      title: "Security issue",
      body: "Please don't post it in a public issue. Report it privately instead.",
      link_label: "Report privately",
      link_url: `${GH}/security/advisories/new`,
    }),
    card({
      icon: "mail",
      visual: "email",
      title: "Everything else",
      body: "Partnerships, hosting companies, press and anything that isn't a bug.",
      link_label: "",
      link_url: "",
    }),
  ],
  form_head: {
    kicker: "Send a message",
    title: "We read every message.",
    lead: "We reply by email.",
    warning: "Never send a connection string, access key or password. Anyone with a connection string can replace your whole site.",
  },
  form: {
    name_label: "Your name",
    email_label: "Email",
    topic_label: "Topic",
    message_label: "Message",
    topics: ["A question about Shipcove", "Hosting company or partnership", "Press", "Something else"],
    privacy_note: "We use your details only to reply. See the privacy policy.",
    submit_label: "Send message",
    sending_label: "Sending…",
    sent_title: "Thanks, your message is on its way.",
    sent_body: "We reply by email, usually within a few days.",
    error_body: "Your message couldn't be sent. Please try again, or email us instead.",
  },
};

export const defaultPrivacy: PrivacyContent = {
  seo: seo("Shipcove privacy policy", "What the Shipcove app, plugin and website collect, where it stays, and your rights."),
  hero: { kicker: "Privacy policy · draft", title: "Your sites stay", title_accent: "yours.", lead: "" },
  in_short_title: "In short",
  in_short: [
    "The Shipcove app and plugin have no analytics or tracking, and send nothing to us.",
    "Your sites, connection strings and backups stay on your computer and your own server.",
    "This website only collects what you send through the contact form.",
  ],
  storage: [
    card({
      title: "On your computer",
      body: "Your Studio sites, target hosts and settings. Key secrets are encrypted by Windows for your account, or with a key in your Linux keyring.",
    }),
    card({
      title: "On your server",
      body: "Access keys (encrypted with your site's WordPress keys), publish history and logs, the 3 newest backups, and IP addresses of recent failed sign-in attempts, kept briefly to block guessing.",
    }),
    card({ title: "In transit", body: "Packages go directly from your computer to your server over HTTPS. They never pass through us." }),
  ],
  body_html: `<h2 id="p-who">Who we are</h2>
<p>This website is run by [OPERATOR NAME], [ADDRESS] (“we”). We are responsible for the personal data described here. Shipcove itself is free, open-source software under GPL-2.0-or-later.</p>
<h2 id="p-app">The Shipcove app and plugin</h2>
<p>The desktop app works on your computer and talks only to the live sites you add to it. It needs no account and has no analytics, crash reporting or update checks that contact us.</p>
<p>[shipcove_storage_cards]</p>
<p>Backups include your site's database, which can hold your site's users and their details. Deleting the Shipcove Receiver plugin in wp-admin removes its tables, keys, history and backups. For your own site's visitors, your site's privacy notice applies.</p>
<h2 id="p-site">This website</h2>
<p><b>Contact form and email:</b> your name, email address and message, used only to reply. [HOW LONG MESSAGES ARE KEPT]. The legal basis is our legitimate interest in answering you.</p>
<p><b>Server logs:</b> our hosts, [HOSTING PROVIDERS], keep standard request logs (such as IP address and browser) for security, for [LOG RETENTION].</p>
<p><b>Cookies and analytics:</b> We use no cookies and no analytics.</p>
<p>We don't sell personal data or use it for advertising.</p>
<h2 id="p-gh">GitHub and other services</h2>
<p>Downloads, issues and source code are hosted on GitHub, and GitHub's own privacy statement applies there. Anything you post in a GitHub issue is public, so never include a connection string, password or private details of your site.</p>
<h2 id="p-rights">Your rights</h2>
<p>Depending on where you live, you can ask to see, correct or delete the personal data we hold about you, object to how we use it, or complain to your local data protection authority. Email us and we will answer within [RESPONSE TIME]. This website is not meant for children.</p>
<h2 id="p-changes">Changes and contact</h2>
<p>If we change this policy, we update the date at the top and say what changed. Questions about privacy go to <a href="mailto:[PRIVACY EMAIL]">[PRIVACY EMAIL]</a>.</p>`,
  modified: "",
};
