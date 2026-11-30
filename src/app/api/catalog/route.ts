import { liteOverlay } from "@/lib/catalog";
import { getOverlay } from "@/lib/product-store";

// The products added in the admin (name, price, first photo), for the cart, search, wishlist and recently viewed.
// Served here instead of inside every page: with about 1,000 products, embedding them in each page's HTML made
// every page render take longer than the Workers free plan's CPU limit (error 1102).
export const dynamic = "force-dynamic";

export async function GET() {
  const overlay = liteOverlay(await getOverlay());
  return Response.json(overlay, {
    headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=600" },
  });
}
