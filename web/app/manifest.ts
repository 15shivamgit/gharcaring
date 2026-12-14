import type { MetadataRoute } from "next";
import { getTheme } from "@/lib/cms/cached";

/**
 * Customer PWA manifest (P0-T07). The partner app has its own (ADR-011). The toolbar colour and,
 * when one is set, the icons come from Website → Theme (AC-T20).
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const theme = await getTheme();
  const v = theme.iconFileId ? `?v=${theme.iconFileId}` : "";
  const icon = (name: string, fallback: string) => (theme.iconFileId ? `/icons/app/${name}${v}` : fallback);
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
    theme_color: theme.color,
    categories: ["lifestyle", "utilities"],
    icons: [
      { src: icon("icon-192.png", "/icons/icon-192.png"), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: icon("icon-512.png", "/icons/icon-512.png"), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: icon("maskable-512.png", "/icons/maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
