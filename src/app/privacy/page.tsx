import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage } from "@/components/legal/prose";

export const metadata: Metadata = {
  title: "Privacy · Clairo",
  description: "What Clairo does with your report, in plain language.",
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="23 October 2026">
      <section>
        <h2>The short version</h2>
        <p>
          Your PDF stays on your device. Clairo reads it, searches it and checks
          its lab results inside your browser. A small part of its text is sent
          only when you ask for something that needs an AI model, or when you
          choose to save a report to an account. You can see, download and
          delete anything saved, at any time.
        </p>
      </section>

      <section>
        <h2>What happens on your device</h2>
        <ul>
          <li>Opening, reading and laying out the PDF.</li>
          <li>Reading scanned pages with text recognition.</li>
          <li>Finding lab results and checking them against ranges.</li>
          <li>
            Keyword search and the semantic search model, which is downloaded
            once and then runs in your browser.
          </li>
        </ul>
        <p>
          The first time you use them, the search model is downloaded from
          Hugging Face and the text recognition engine from jsDelivr. These are
          downloads only. Nothing about your report is sent to either.
        </p>
      </section>

      <section>
        <h2>When text leaves your device</h2>
        <ul>
          <li>
            <strong>Asking a question</strong> sends the question and up to six
            matching passages.
          </li>
          <li>
            <strong>Explaining a highlighted word</strong> sends the word and up
            to four passages that contain it. Asking for the plain dictionary
            definition sends only the word.
          </li>
          <li>
            <strong>Reading results with AI</strong> sends only passages that
            look like measurements.
          </li>
          <li>
            <strong>Cloud semantic search</strong>, if you choose it over the
            on-device model, sends the report&apos;s text once.
          </li>
        </ul>
        <p>
          These go to Clairo&apos;s server and on to the AI provider: Google
          Gemini, or Anthropic&apos;s Claude on Amazon Web Services as a backup.
          Clairo&apos;s server does not store them. On Google&apos;s free tier,
          Google may use submitted content to improve its products, so check its
          terms before using real records.
        </p>
      </section>

      <section>
        <h2>If you sign in</h2>
        <p>
          You don&apos;t need an account. If you sign in with Google or GitHub,
          Clairo receives your name and email address from them, nothing else.
        </p>
        <p>
          When you choose <strong>Save to my account</strong> for a report,
          Clairo stores its title, the lab results and next steps read from it,
          its text passages, and numbers that make those passages searchable
          (made on your device). It never stores the PDF. This is what lets you
          see a result change across reports and search all of them.
        </p>
        <p>
          On your{" "}
          <Link href="/account" className="underline">
            account page
          </Link>{" "}
          you can download everything held about you as one file, delete any
          saved report, sign out other devices, and delete your account with
          everything saved in it.
        </p>
      </section>

      <section>
        <h2>What Clairo records about use</h2>
        <ul>
          <li>
            For each AI request: which model answered, how many tokens it used,
            how long it took and whether it worked. Never the question, the
            passages or the answer. If you are signed in, the record also notes
            your account, so a daily allowance can be kept per person; deleting
            your account removes that link. These records are deleted after 90
            days.
          </li>
          <li>
            If you rate an answer, the rating and a reason picked from a short
            list. No text.
          </li>
          <li>
            Page views, counted by Vercel Web Analytics without cookies and
            without the part of the address after a question mark.
          </li>
          <li>
            Errors, sent to Sentry with request contents, cookies, user details
            and any message that could quote a report removed first.
          </li>
        </ul>
        <p>
          The only cookie is the sign-in session, and only if you sign in. There
          are no advertising or tracking cookies.
        </p>
      </section>

      <section>
        <h2>Who runs it</h2>
        <p>
          Clairo is a personal project, hosted on Vercel, with saved data in a
          Neon Postgres database and short-lived counters in Upstash Redis.
          Questions about privacy can be raised on{" "}
          <a
            href="https://github.com/kaificial/clairo-medical"
            className="underline"
          >
            GitHub
          </a>
          .
        </p>
      </section>
    </LegalPage>
  );
}
