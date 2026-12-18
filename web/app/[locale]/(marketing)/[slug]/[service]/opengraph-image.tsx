import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { getCatalogService } from "@/lib/catalog/cached";
import { cityOf } from "@/lib/cms/city-pages";
import { fmt } from "@/lib/i18n/format";
import { loadMessages } from "@/lib/i18n/messages";
import { formatINR } from "@/lib/utils/money";

/*
 * The share image of a city page (P8-T07, 09 §7.3), made on request (link previews and crawlers
 * only; the catalog read is cached): 1200 × 630 PNG on the brand
 * colours (tokens navy-900, navy-50, orange-500 from app/globals.css). English on both languages:
 * the renderer can't join Devanagari letters correctly.
 */

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "GharCare";

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const NAVY_900 = "#0b2b50";
const NAVY_50 = "#eef3f9";
const ORANGE_500 = "#f28c20";

export default async function Image({ params }: { params: Promise<{ slug: string; service: string }> }) {
  const { slug, service: serviceSlug } = await params;
  const [service, t, bold, regular, deva] = await Promise.all([
    getCatalogService(serviceSlug),
    loadMessages("en"),
    readFile(path.join(FONT_DIR, "NotoSans-Bold.ttf")),
    readFile(path.join(FONT_DIR, "NotoSans-Regular.ttf")),
    // Has the ₹ sign, in case the Latin font lacks it.
    readFile(path.join(FONT_DIR, "NotoSansDevanagari-Regular.ttf")),
  ]);
  const city = cityOf(slug);
  if (!city || !service) notFound();
  const vars = { service: service.name.en, city: city.en, fee: formatINR(service.inspectionFeePaise, "en") };
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: NAVY_900, color: "#ffffff", fontFamily: "Noto Sans" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 40, fontWeight: 700 }}>
          <div style={{ width: 20, height: 56, borderRadius: 6, background: ORANGE_500 }} />
          {t.common.appName}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.1 }}>{fmt(t.cityPage.title, vars)}</div>
          <div style={{ fontSize: 38, color: NAVY_50 }}>{fmt(t.cityPage.ogLine, vars)}</div>
        </div>
        <div style={{ fontSize: 30, color: NAVY_50 }}>{t.cityPage.ogFooter}</div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Noto Sans", data: bold, weight: 700, style: "normal" },
        { name: "Noto Sans", data: regular, weight: 400, style: "normal" },
        { name: "Noto Sans Devanagari", data: deva, weight: 400, style: "normal" },
      ],
    },
  );
}
