import type { MetadataRoute } from "next";

/** Customer PWA manifest (P0-T07). The partner app has its own (ADR-011). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "GharCare – Home Appliance Services",
    short_name: "GharCare",
    description: "Your Home, Our Responsibility — book verified technicians for home appliance repair.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f5f7fa",
    theme_color: "#123b69",
    categories: ["lifestyle", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
