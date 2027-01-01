import type { MetadataRoute } from "next";

// Die Reiter (?role=…) dürfen gecrawlt werden, die Kombinationen aus Suche,
// Spaltenfiltern und Seitenzahl nicht: Das sind beliebig viele Adressen mit
// denselben Daten, und jede kostet eine Datenbankabfrage.
const FILTER_PARAMS = ["q", "company", "insider", "country", "date", "signal", "page"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/konto", "/en/konto", "/es/konto", ...FILTER_PARAMS.flatMap((p) => [`/*?${p}=`, `/*&${p}=`])],
    },
  };
}
