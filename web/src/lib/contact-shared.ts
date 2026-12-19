/** Contact form names and limits shared by the browser form and the server (no dependencies, so the browser bundle stays small). */

export const FIELDS = ["name", "email", "topic", "message"] as const;
export type Field = (typeof FIELDS)[number];

/** Field names in the CF7 form (web/wordpress/shipcove-site/includes/class-contact-form.php). */
export const CF7_FIELD: Record<Field, string> = {
  name: "your-name",
  email: "your-email",
  topic: "your-topic",
  message: "your-message",
};

export const LIMITS = { name: 100, email: 254, messageMin: 10, messageMax: 5000 } as const;

export type ContactValues = Record<Field, string>;

export type ContactState = {
  status: "idle" | "sent" | "invalid" | "error";
  errors: Partial<Record<Field, string>>;
  values: ContactValues;
};

export const emptyValues: ContactValues = { name: "", email: "", topic: "", message: "" };
export const initialContactState: ContactState = { status: "idle", errors: {}, values: emptyValues };
