import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  // Browser und Crawler fragen /favicon.ico ungefragt ab. Ohne Weiterleitung
  // landet das bei app/[locale] ("favicon.ico" als Sprache) und endet mit 500.
  async redirects() {
    return [{ source: "/favicon.ico", destination: "/icon.png", permanent: true }];
  },
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
