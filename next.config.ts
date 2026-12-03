import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    // Content-Security-Policy, HSTS, X-Frame-Options and friends: see src/lib/security-headers.ts.
    return [{ source: "/:path*", headers: securityHeaders(process.env.NODE_ENV !== "production") }];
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
