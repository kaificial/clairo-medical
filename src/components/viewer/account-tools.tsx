"use client";

import { useEffect } from "react";

import type { ActionItem } from "@/lib/actions";
import { authClient } from "@/lib/auth/client";
import type { LabRow } from "@/lib/labs";
import { labHistory } from "@/lib/library/client";
import { savedReadingsByTest, type SavedResult } from "@/lib/library/history";
import { sourceKey } from "@/lib/library/payload";
import type { Chunk } from "@/lib/pdf";

import { SaveToAccount } from "./save-to-account";

/**
 * What the viewer adds for a signed-in reader: earlier readings from their
 * saved reports, and the Save button. Signed out, it renders nothing and
 * fetches nothing beyond the session check.
 */
export function AccountTools({
  title,
  documentId,
  pageCount,
  labRows,
  actions,
  chunks,
  onSavedReadings,
}: {
  title: string;
  documentId: string;
  pageCount: number | null;
  labRows: readonly LabRow[] | null;
  actions: readonly ActionItem[];
  chunks: readonly Chunk[] | null;
  onSavedReadings: (
    readings: ReadonlyMap<string, readonly SavedResult[]>,
  ) => void;
}) {
  const { data } = authClient.useSession();
  const signedIn = Boolean(data);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    Promise.all([labHistory(), sourceKey(documentId)])
      .then(([history, key]) => {
        if (active) onSavedReadings(savedReadingsByTest(history, key));
      })
      .catch(() => {
        // Earlier readings are a bonus. The panel works the same without them.
      });
    return () => {
      active = false;
    };
  }, [signedIn, documentId, onSavedReadings]);

  if (!signedIn || !labRows || !chunks || pageCount === null) return null;

  return (
    <SaveToAccount
      title={title}
      documentId={documentId}
      pageCount={pageCount}
      labRows={labRows}
      actions={actions}
      chunks={chunks}
    />
  );
}
