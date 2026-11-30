import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  images: {
    qualities: [75, 90],
    localPatterns: [{ pathname: "/api/photo/**" }, { pathname: "/**", search: "" }],
    // Product photos hosted by HHC Dropshipping (used by the HHC products in lib/hhc-products.ts).
    remotePatterns: [
      {
        protocol: "https",
        hostname: "hhcnewapp.blr1.cdn.digitaloceanspaces.com",
        pathname: "/uploads/**",
      },
    ],
  },
};

export default nextConfig;

// Makes Cloudflare bindings (the D1 database) available during `next dev`.
initOpenNextCloudflareForDev();
