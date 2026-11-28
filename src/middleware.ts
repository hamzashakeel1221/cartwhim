import { NextResponse, type NextRequest } from "next/server";

// Constant-time string compare, so the password can't be guessed one character at a time from response timings.
function safeEqual(a: string, b: string) {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

function suppliedPassword(header: string) {
  const [scheme, encoded] = header.split(" ");
  if (scheme?.toLowerCase() !== "basic" || !encoded) return "";
  try {
    return atob(encoded).split(":").slice(1).join(":");
  } catch {
    return "";
  }
}

// Protects /admin with HTTP Basic Auth. Set ADMIN_PASSWORD in your environment (.env.local).
export function middleware(req: NextRequest) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return new NextResponse("Admin is disabled: set ADMIN_PASSWORD.", { status: 503 });
  if (safeEqual(suppliedPassword(req.headers.get("authorization") ?? ""), password)) {
    const res = NextResponse.next();
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="CartWhim admin"', "X-Robots-Tag": "noindex" },
  });
}

export const config = { matcher: ["/admin/:path*"] };
