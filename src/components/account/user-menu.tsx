"use client";

import { LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

/** "Ada Lovelace" becomes "AL". Initials instead of a photo, so no image is loaded from Google or GitHub. */
function initials(name: string, email: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
  return letters || email.slice(0, 1).toUpperCase();
}

const ITEM =
  "hover:bg-foreground/[0.06] focus:bg-foreground/[0.06] flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none";

/**
 * Sign in, or the reader's account menu. Only rendered when accounts are
 * switched on, so a site without them makes no session request at all.
 */
export function UserMenu() {
  const router = useRouter();
  const { data, isPending } = authClient.useSession();

  if (isPending) {
    return <span aria-hidden className="bg-muted size-9 rounded-full" />;
  }

  if (!data) {
    return (
      <Button asChild variant="ghost" size="sm" className="rounded-pill">
        <Link href="/sign-in">Sign in</Link>
      </Button>
    );
  }

  const { name, email } = data.user;
  const shown = initials(name, email);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          // Starts with the initials on the button, so voice control users
          // can say what they see.
          aria-label={`${shown}, account menu for ${name || email}`}
          className="bg-secondary text-secondary-foreground focus-visible:ring-ring/70 flex size-9 items-center justify-center rounded-full text-xs font-semibold outline-none focus-visible:ring-[3px]"
        >
          {shown}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="bg-popover text-popover-foreground z-50 min-w-56 rounded-xl border p-1.5 shadow-lg"
        >
          <DropdownMenu.Label className="px-2.5 py-2">
            <span className="block truncate text-sm font-medium">{name}</span>
            <span className="text-muted-foreground block truncate text-xs">
              {email}
            </span>
          </DropdownMenu.Label>
          <DropdownMenu.Separator className="bg-border my-1 h-px" />
          <DropdownMenu.Item asChild className={ITEM}>
            <Link href="/account">
              <UserRound className="size-4" />
              Your account
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={ITEM}
            onSelect={async () => {
              await authClient.signOut();
              router.push("/");
              router.refresh();
            }}
          >
            <LogOut className="size-4" />
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
