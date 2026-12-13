import type { Metadata } from "next";

import { PageTransition } from "@/components/page-transition";
import { DocumentWorkspace } from "@/components/viewer/document-workspace";
import { FirstVisitTips } from "@/components/viewer/first-visit-tips";
import { chatEnabled, embeddingModelId } from "@/lib/ai/config";
import { accountsEnabled } from "@/lib/auth/config";

export const metadata: Metadata = { title: "Your report · Clairo" };

export default async function ViewerPage({
  searchParams,
}: PageProps<"/viewer">) {
  const { example } = await searchParams;

  return (
    <PageTransition>
      <main
        id="main"
        tabIndex={-1}
        data-viewer
        className="mx-auto flex w-full max-w-(--site-width) flex-1 flex-col gap-6 px-6 pt-8 pb-16 outline-none sm:pt-12"
      >
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
          <div>
            <h1 className="text-[clamp(2rem,4vw,2.75rem)] leading-[1.02] tracking-[-0.04em]">
              Your report
            </h1>
          </div>
          <p className="text-muted-foreground max-w-[30rem] text-sm leading-relaxed text-pretty">
            Open a lab, imaging, or discharge PDF. See which results are out of
            range, highlight a term to define it, and ask questions about it.
          </p>
        </div>
        <FirstVisitTips />
        <DocumentWorkspace
          aiEnabled={chatEnabled}
          cloudEmbeddingModel={embeddingModelId}
          accounts={accountsEnabled}
          openExample={example === "1"}
          className="flex-1"
        />
      </main>
    </PageTransition>
  );
}
