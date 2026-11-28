export const SITE_CONFIG = {
  name: "Anavaya",
  tagline: "AI-Powered Judicial Case Priority System",
  domain: (import.meta.env["VITE_SITE_URL"] as string | undefined) || "https://anavaya.ai",
  description:
    "Anavaya triages FIRs, complaints, and court documents into High, Medium, and Low priority in seconds — deterministic, auditable, and grounded in Articles 21 & 14 of the Constitution of India.",
  ogImagePath: "og-image.png",
  organization: {
    name: "Anavaya Judicial Systems",
    legalName: "Anavaya Judicial AI Technologies",
    email: "contact@anavaya.ai",
    locality: "New Delhi",
    region: "Delhi",
    country: "IN",
  },
} as const;

export function canonicalUrl(path = "/"): string {
  const base = SITE_CONFIG.domain.replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${cleanPath}`;
}
