import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import { BackToTop } from "@/components/back-to-top";
import { BottomNav } from "@/components/bottom-nav";
import { CartDrawer } from "@/components/cart-drawer";
import { CartProvider } from "@/components/cart-provider";
import { CatalogProvider } from "@/components/catalog-provider";
import { Suspense } from "react";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { NavProgress } from "@/components/nav-progress";
import { QuickViewProvider } from "@/components/quick-view";
import { CartToast } from "@/components/toast";
import { WishlistProvider } from "@/components/wishlist-provider";
import { ErrorReporter } from "@/components/error-reporter";
import { browserSentryConfig } from "@/lib/log";
import { JsonLd, organizationLd, siteUrl } from "@/lib/seo";
import { store } from "@/lib/store-config";
import "./globals.css";

// Products and photos added in the admin come from the database, so pages are rendered on request instead of at build time.
export const dynamic = "force-dynamic";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  display: "swap",
});

const description =
  "Online shopping in Pakistan for gadgets, home & kitchen, fashion, beauty and more. Best prices, Cash on Delivery nationwide, fast delivery and 7 day easy returns.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${store.name}: Online Shopping in Pakistan | Cash on Delivery`,
    template: `%s | ${store.name}`,
  },
  description,
  applicationName: store.name,
  keywords: [
    "online shopping Pakistan",
    "cash on delivery",
    "online store Pakistan",
    "gadgets",
    "home and kitchen",
    "CartWhim",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    siteName: store.name,
    locale: "en_PK",
    type: "website",
    url: "/",
    title: `${store.name}: Online Shopping in Pakistan`,
    description,
  },
  twitter: {
    card: "summary_large_image",
    title: `${store.name}: Online Shopping in Pakistan`,
    description,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  formatDetection: { telephone: false },
  appleWebApp: { capable: true, title: store.name, statusBarStyle: "default" },
  // Paste the codes from Google Search Console / Bing Webmaster Tools here after you verify the domain.
  verification: { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION },
};

export const viewport: Viewport = {
  themeColor: "#f6f3ee",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-PK">
      <body className={`${jakarta.variable} ${bricolage.variable} font-sans antialiased`}>
        <JsonLd data={organizationLd()} />
        <ErrorReporter config={browserSentryConfig()} />
        <CatalogProvider>
          <CartProvider>
            <WishlistProvider>
              <QuickViewProvider>
                <Suspense fallback={null}>
                  <NavProgress />
                </Suspense>
                <a
                  href="#main"
                  className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2"
                >
                  Skip to content
                </a>
                <Header />
                <main id="main" className="min-h-[60vh]">
                  {children}
                </main>
                <Footer />
                <CartDrawer />
                <BottomNav />
                <CartToast />
                <BackToTop />
              </QuickViewProvider>
            </WishlistProvider>
          </CartProvider>
        </CatalogProvider>
      </body>
    </html>
  );
}
