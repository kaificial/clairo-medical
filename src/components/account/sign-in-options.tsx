"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import type { SignInMethods } from "@/env";
import { authClient } from "@/lib/auth/client";

type Provider = "google" | "github";

const ERROR_ID = "sign-in-error";

const PROVIDERS: { id: Provider; label: string }[] = [
  { id: "google", label: "Continue with Google" },
  { id: "github", label: "Continue with GitHub" },
];

export function SignInOptions({
  methods,
  next,
}: {
  methods: SignInMethods;
  next: string;
}) {
  const [busy, setBusy] = useState<Provider | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Whether the error came from the email form, so only then are its fields
  // marked as needing a fix.
  const [emailFailed, setEmailFailed] = useState(false);

  async function social(provider: Provider) {
    setBusy(provider);
    setError(null);
    setEmailFailed(false);
    const { error: failed } = await authClient.signIn.social({
      provider,
      callbackURL: next,
    });
    // On success the browser is already on its way to Google or GitHub.
    if (failed) {
      setError(failed.message ?? "Could not start signing in. Try again.");
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {PROVIDERS.filter(({ id }) => methods[id]).map(({ id, label }) => (
        <Button
          key={id}
          variant="outline"
          size="lg"
          disabled={busy !== null}
          onClick={() => void social(id)}
        >
          {busy === id ? (
            <Loader2 className="motion-safe:animate-spin" />
          ) : null}
          {label}
        </Button>
      ))}

      {methods.emailPassword ? (
        <EmailForm
          next={next}
          disabled={busy !== null}
          onBusy={(value) => setBusy(value ? "email" : null)}
          onError={(message) => {
            setError(message);
            setEmailFailed(message !== null);
          }}
          errorId={emailFailed && error ? ERROR_ID : null}
        />
      ) : null}

      {error ? (
        <p id={ERROR_ID} role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Email and password, offered only in development and the end to end tests,
 * where there is no Google or GitHub app to sign in with.
 */
function EmailForm({
  next,
  disabled,
  onBusy,
  onError,
  errorId,
}: {
  next: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onError: (message: string | null) => void;
  /** The error message's id while a failed attempt needs fixing. */
  errorId: string | null;
}) {
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    const creating =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "create";

    onBusy(true);
    onError(null);
    const { error } = creating
      ? await authClient.signUp.email({
          email,
          password,
          name: email.split("@")[0] ?? email,
        })
      : await authClient.signIn.email({ email, password });
    onBusy(false);

    if (error) {
      onError(error.message ?? "That did not work. Check and try again.");
      return;
    }
    router.push(next);
    router.refresh();
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
    >
      <p className="text-muted-foreground text-xs">
        Development sign-in. Not available on the live site.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          aria-invalid={errorId ? true : undefined}
          aria-describedby={errorId ?? undefined}
          className="bg-background rounded-md border px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Password
        <input
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="current-password"
          aria-invalid={errorId ? true : undefined}
          aria-describedby={
            errorId ? `password-hint ${errorId}` : "password-hint"
          }
          className="bg-background rounded-md border px-3 py-2"
        />
        <span id="password-hint" className="text-muted-foreground text-xs">
          At least 8 characters.
        </span>
      </label>
      <div className="flex gap-2">
        <Button type="submit" value="sign-in" disabled={disabled}>
          Sign in
        </Button>
        <Button
          type="submit"
          value="create"
          variant="outline"
          disabled={disabled}
        >
          Create account
        </Button>
      </div>
    </form>
  );
}
