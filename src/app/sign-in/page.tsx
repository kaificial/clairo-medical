import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { SignInOptions } from "@/components/account/sign-in-options";
import { PageTransition } from "@/components/page-transition";
import { accountsEnabled, signInOptions } from "@/lib/auth/config";
import { safeNextPath } from "@/lib/auth/next-path";

export const metadata: Metadata = { title: "Sign in · Clairo" };

export default async function SignInPage({
  searchParams,
}: PageProps<"/sign-in">) {
  // The switch is read per request, not frozen in at build time.
  await connection();
  if (!accountsEnabled) notFound();
  const { next } = await searchParams;

  return (
    <PageTransition>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-16 outline-none"
      >
        <div className="space-y-2">
          <h1 className="font-serif text-3xl tracking-tight">Sign in</h1>
          <p className="text-muted-foreground text-sm">
            You don&apos;t need an account to read a report. Sign in only if you
            want to keep reports and see a result change across them.
          </p>
        </div>

        <SignInOptions methods={signInOptions} next={safeNextPath(next)} />

        <p className="text-muted-foreground text-xs leading-relaxed">
          Signing in shares your name and email address with Clairo, nothing
          else. Your reports stay on your device unless you choose to save one.
          Read the{" "}
          <Link href="/privacy" className="underline">
            privacy notice
          </Link>
          .
        </p>
      </main>
    </PageTransition>
  );
}
