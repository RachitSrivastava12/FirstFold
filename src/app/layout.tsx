import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Caveat, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const caveat = Caveat({
  variable: "--font-caveat",
  subsets: ["latin"],
  weight: ["500", "700"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

const title = "FirstFold — You built the product. Now find your customers.";
const description =
  "Enter your website URL. FirstFold reviews your product and website, then finds evidence-backed customer opportunities and practical next steps.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: title,
    template: "%s · FirstFold",
  },
  description,
  applicationName: "FirstFold",
  keywords: [
    "customer discovery",
    "ideal customer profile",
    "landing page review",
    "growth plan",
    "SaaS founders",
    "indie hackers",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "FirstFold",
    title,
    description,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
  },
};

export const viewport: Viewport = {
  themeColor: "#faf9f5",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable} ${caveat.variable} antialiased`}
    >
      <body className="min-h-dvh bg-cream text-ink">{children}</body>
    </html>
  );
}
