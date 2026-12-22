/** Built-in duotone service icons (components/shared/service-icon.tsx), keyed by `service_categories.icon`. */
export const SERVICE_ICON_KEYS = ["ac", "fridge", "ro", "geyser", "induction", "washingMachine", "plumber", "electrician", "carpenter", "waste", "scrap"] as const;
export type ServiceIconKey = (typeof SERVICE_ICON_KEYS)[number];

/** Any other value shows a generic wrench; the admin form offers it as "wrench". */
export const GENERIC_ICON = "wrench";
