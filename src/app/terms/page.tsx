import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, LegalPage, Section } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The terms for using FirstFold: accounts, plans, the Founder Pass, research results and acceptable use.",
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="13 December 2026"
      intro={
        <p>
          These terms apply when you use FirstFold. By using it, you agree to them. If you use FirstFold for a company, you confirm you may agree to them on its behalf. Our <Link href="/privacy" className="underline underline-offset-2">Privacy Policy</Link> explains how we handle data.
        </p>
      }
    >
      <Section id="service" title="What FirstFold does">
        <p>FirstFold reviews a product’s public website, then researches public sources to suggest people, companies and channels that may want the product, with the evidence for each suggestion. You can save prospects, keep notes and draft messages.</p>
        <p>Website reviews are available without an account. Research, market intelligence and the tracker need an account, which you create by signing in with Google or with a code sent to your email.</p>
      </Section>

      <Section id="account" title="Your account">
        <ul>
          <li>Keep access to your email account secure: anyone who can read your sign-in codes can sign in as you.</li>
          <li>One person per account. Don’t create accounts to get extra free research.</li>
          <li>Only submit websites you own or are allowed to analyse.</li>
          <li>You can delete your account at any time from your <Link href="/account" className="underline underline-offset-2">account page</Link>.</li>
        </ul>
      </Section>

      <Section id="plans" title="Plans">
        <p><strong>Explorer</strong> (free): one workspace, one included research run, up to three qualified prospects shown per research, basic market intelligence, and up to three saved prospects.</p>
        <p><strong>Founder Pass</strong> ($19, one-time payment): up to five workspaces with one included research run each; ten research credits shared across your workspaces, where one credit runs fresh research for an existing workspace, at most once per workspace every 24 hours (browsing, reloading, switching workspaces, viewing earlier research and exporting don’t use credits); every research result and the full market intelligence; and saved prospects, drafts and CSV exports without the Explorer limits, subject to fair use.</p>
        <ul>
          <li>A workspace is one website, grouped by its main domain. If you have more workspaces than your plan allows, the extra ones stay readable but locked: they can’t run research or save prospects until a slot is free.</li>
          <li>A research run that fails is returned to your allowance automatically, including any credit it used.</li>
          <li>Founder Pass is a one-time purchase, not a subscription. Research credits don’t expire while your account exists. They have no cash value and can’t be transferred.</li>
          <li>Research credits bought before workspaces were introduced carried over one-for-one.</li>
        </ul>
      </Section>

      <Section id="payments" title="Payments and refunds">
        <p>Payments are processed by Dodo Payments, which acts as the merchant of record and handles tax and receipts. Its terms apply to the payment itself. Prices are shown before you pay.</p>
        <p>To ask for a refund, contact us at <ContactLine /> with your receipt; this doesn’t affect any rights you have under consumer law. If a payment is refunded or charged back, we may remove the Founder Pass and the research credits it added.</p>
      </Section>

      <Section id="results" title="Research results">
        <ul>
          <li>Results come from public sources and automated analysis. They can be incomplete, out of date or wrong. Check the cited source before you rely on a result.</li>
          <li>A suggestion is not a promise that anyone will buy. FirstFold separates people who asked for something in their own words from those who only appear to fit, but it can’t guarantee interest, sales or any other outcome.</li>
          <li>Linked pages belong to their owners. We don’t control them.</li>
        </ul>
      </Section>

      <Section id="use" title="Acceptable use">
        <p>You are responsible for how you use results and for any message you send. When you contact anyone you find through FirstFold, you must:</p>
        <ul>
          <li>follow anti-spam, marketing and data-protection laws that apply to you and to them;</li>
          <li>follow the rules of the community or platform where you reply, including rules on self-promotion;</li>
          <li>be honest that you built the product, and stop contacting anyone who asks you to.</li>
        </ul>
        <p>You must not: use FirstFold to harass anyone, or to build lists for bulk unsolicited messaging; resell or republish research results as a dataset; try to get around plan limits or rate limits; probe, overload or attack the service; or use it for anything unlawful.</p>
      </Section>

      <Section id="content" title="Your content">
        <p>You keep the rights to what you add, such as notes and drafts. You let us store and process it only to provide the service to you. Reviews and research results are yours to use for your own business.</p>
      </Section>

      <Section id="availability" title="Availability and changes">
        <p>FirstFold is a new service. We work to keep it available and accurate, but we don’t promise it will be uninterrupted or error-free. We may change features or these terms. We’ll update the date above when we do, and for changes that matter to paid features we’ll give notice in the product first.</p>
        <p>We may suspend or close an account that breaks these terms, for example for spam or abuse of free plans.</p>
      </Section>

      <Section id="liability" title="Liability">
        <p>FirstFold is provided “as is”, to the extent the law allows. To the extent the law allows, we aren’t liable for indirect or consequential losses, or for lost profits or business, and our total liability to you is limited to the amount you paid us in the 12 months before the claim. Nothing in these terms limits liability that can’t be limited by law, or your rights as a consumer where those apply.</p>
      </Section>

      <Section id="contact" title="Contact">
        <p>Questions about these terms: <ContactLine />.</p>
      </Section>
    </LegalPage>
  );
}
