import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, LegalPage, Section } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What FirstFold stores, why, who processes it, how long we keep it and how to delete it.",
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="13 December 2026"
      intro={
        <p>
          FirstFold reviews a product’s public website and researches public sources to find people and companies who may want it. This policy explains what we store, why, who processes it for us, how long we keep it, and how to delete it. It describes how the service actually works today; if that changes, we will update this page and the date above.
        </p>
      }
    >
      <Section id="summary" title="In short">
        <ul>
          <li>We don’t sell personal information and we don’t show ads.</li>
          <li>We use no analytics or advertising trackers. The cookies we set are needed to keep you signed in and to keep your work separate from other people’s.</li>
          <li>Research reads public web pages and public APIs only. We don’t log in to other platforms, scrape private content, or buy contact data.</li>
          <li>You can delete your account and everything in it from your account page, at any time.</li>
        </ul>
      </Section>

      <Section id="what" title="What we collect">
        <p><strong>Account details.</strong> When you sign in with Google we receive your email address and Google’s identifier for your account from Google, through our authentication provider. When you sign in with an email code we receive the email address you enter. We don’t receive or store passwords.</p>
        <p><strong>What you give us.</strong> The website addresses you ask us to review, and anything you add about your product (such as who buys it, competitors or markets to exclude). The notes, statuses and message drafts you keep in your tracker.</p>
        <p><strong>What we produce for you.</strong> Website reviews, research results, market intelligence and the public sources they cite, organised into workspaces by website.</p>
        <p><strong>Payments.</strong> Card and billing details go to our payment provider, Dodo Payments, on its own checkout page. We never see your card number. We keep a record of each payment: its provider IDs, amount, tax, currency, the plan it unlocked and when.</p>
        <p><strong>Abuse protection.</strong> To limit sign-in attempts and research requests we keep short-lived counters keyed by a one-way hash of your IP address or email address. We don’t store the IP address itself with your workspaces.</p>
        <p><strong>Technical logs.</strong> Our hosting provider records standard request logs (such as time, path and status). Our own error logs record error codes and identifiers, not the content of your workspaces.</p>
      </Section>

      <Section id="research" title="Public-source research and people who appear in it">
        <p>To find prospects, FirstFold searches the public web and reads public pages: company websites, public blogs, public job listings, public forum threads such as Hacker News, and public GitHub issues. Results can include the name or public username of a person or organisation, a short excerpt of what they published, a link to the source, and links to profiles they list on their own public pages.</p>
        <ul>
          <li>We only show what the cited public page or official API itself contains, with a link so it can be checked. We don’t infer or guess email addresses, phone numbers or other contact details.</li>
          <li>We don’t use LinkedIn, Reddit, X (Twitter), Product Hunt or other platforms whose terms don’t allow this kind of access, other than linking to a profile a person lists on their own public page.</li>
          <li>FirstFold never contacts anyone. Message drafts are suggestions for the founder, who decides whether and how to reach out.</li>
          <li>Results are stored in the workspace of the founder who ran the research and are visible only to them.</li>
        </ul>
        <p>If you appear in a research result and want it removed, contact us at <ContactLine /> with a link to the page that mentions you.</p>
      </Section>

      <Section id="why" title="Why we use it">
        <ul>
          <li>To provide the service you ask for: reviews, research, your tracker and your account.</li>
          <li>To process payments and apply the plan you bought.</li>
          <li>To keep the service secure and prevent abuse, such as repeated sign-in attempts or attempts to get extra free research.</li>
          <li>To answer you when you contact us.</li>
        </ul>
      </Section>

      <Section id="cookies" title="Cookies">
        <p>We use only cookies needed for the service to work:</p>
        <ul>
          <li><strong>Sign-in cookies</strong> (names starting <code>sb-</code>), set by our authentication provider to keep you signed in. They are removed when you sign out.</li>
          <li><strong><code>ff_session</code></strong>: a random identifier that keeps the website review you start before signing in private to your browser. It lasts up to 30 days. When you sign in, your work moves into your account and this cookie is cleared.</li>
          <li><strong>A short-lived sign-in check cookie</strong> set while you sign in with Google, used to confirm that the sign-in finishes in the same browser that started it.</li>
        </ul>
        <p>We don’t use analytics, advertising or cross-site tracking cookies. Dodo Payments may set its own cookies on its checkout page; its privacy policy applies there.</p>
      </Section>

      <Section id="processors" title="Services that process data for us">
        <p>We use these providers to run FirstFold. Each receives only what it needs for its part:</p>
        <ul>
          <li><strong>Supabase</strong>: database and sign-in (your account, workspaces and results).</li>
          <li><strong>Vercel</strong>: hosting and request logs.</li>
          <li><strong>Google</strong>: Google sign-in, if you use it; and the Gemini API, which reads website and source text to write reviews and assess research findings. On Gemini’s free tier, Google may use that content to improve its products; we send it public web text and what you tell us about your product, never your email address or payment details.</li>
          <li><strong>Firecrawl</strong>: fetches public web pages and runs web searches.</li>
          <li><strong>Exa</strong>: web search, used only to find addresses of public pages that we then read ourselves.</li>
          <li><strong>Hacker News (Algolia search API) and GitHub</strong>: public posts and issues, read through their public APIs.</li>
          <li><strong>Dodo Payments</strong>: checkout, payment processing, tax and receipts, as the merchant of record.</li>
          <li><strong>Resend, when configured as our email delivery provider</strong>: delivers sign-in codes sent by Supabase Auth. It receives the destination email address and message needed for delivery.</li>
        </ul>
        <p>These providers may process data outside your country. Search queries sent to them describe your product and its buyers; we don’t send your email address with them.</p>
      </Section>

      <Section id="retention" title="How long we keep it">
        <ul>
          <li><strong>Your account, workspaces, results and tracker</strong>: until you delete them or your account.</li>
          <li><strong>Work started without signing in</strong>: moves into your account when you sign in. Otherwise it can no longer be opened once the 30-day cookie expires. Unclaimed work is not yet automatically deleted; contact us to request its removal.</li>
          <li><strong>Cached public pages and search results</strong> used during research: deleted after 7 days at most. Search results from Exa: 24 hours at most.</li>
          <li><strong>Abuse-protection counters</strong>: deleted after about 2 days.</li>
          <li><strong>Payment records</strong>: kept after account deletion, because we need them for accounting, refunds and disputes. They don’t contain your name or email address, and nothing links them to you once your account is deleted.</li>
          <li><strong>Hosting logs</strong>: kept for the period our hosting provider retains them.</li>
        </ul>
      </Section>

      <Section id="deletion" title="Deleting your account">
        <p>You can permanently delete your account from your <Link href="/account" className="underline underline-offset-2">account page</Link>. Deletion happens immediately and removes your sign-in account, every workspace, website review, research result and saved prospect. It can’t be undone, and any unused research credits are lost. Payment records are kept as described above. Dodo Payments keeps its own records of your purchase under its privacy policy.</p>
      </Section>

      <Section id="rights" title="Your choices and rights">
        <p>You can see and delete your data in the product at any time. You can also ask us for a copy of your data, a correction, or deletion by writing to <ContactLine />. Depending on where you live, you may have further rights under data-protection law, including the right to complain to your local data-protection authority.</p>
        <p>FirstFold is meant for founders and businesses, not for children, and isn’t directed at anyone under 16.</p>
      </Section>

      <Section id="contact" title="Contact">
        <p>Questions about this policy or your data: <ContactLine />.</p>
      </Section>
    </LegalPage>
  );
}
