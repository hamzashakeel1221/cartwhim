import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["test/setup.ts"],
    restoreMocks: true,
    // Coverage instrumentation makes the byte-by-byte image parsing tests slower than the 5s default.
    testTimeout: 20_000,
    coverage: {
      include: [
        "src/lib/**",
        "src/app/api/**",
        "src/middleware.ts",
        "src/components/cart-provider.tsx",
        "src/components/catalog-provider.tsx",
        "src/components/wishlist-provider.tsx",
      ],
      // Browser canvas and social-image rendering need a real browser.
      exclude: ["src/lib/image-resize.ts", "src/lib/og.tsx"],
    },
  },
});
