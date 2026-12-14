import { FinalCta } from "@/components/landing/final-cta";
import { Footer } from "@/components/landing/footer";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { Suspense } from "react";
import { Navbar } from "@/components/landing/navbar";
import { NavbarWithAccount } from "@/components/landing/navbar-account";
import { Pricing } from "@/components/landing/pricing";
import { ProductDemo } from "@/components/landing/product-demo";
import { TransformationShowcase } from "@/components/landing/transformation-showcase";

export default function HomePage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-cream focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <div id="top" />
      <Suspense fallback={<Navbar />}>
        <NavbarWithAccount />
      </Suspense>
      <main id="main">
        <Hero />
        <ProductDemo />
        <HowItWorks />
        <TransformationShowcase />
        <Pricing />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
