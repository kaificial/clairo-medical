import { toChunks, type Chunk } from "@/lib/pdf";

import { REPORTS } from "../corpus/reports";
import type { FaithfulnessLabel } from "./faithfulness";

export type Flaw = "none" | "wrong value" | "wrong page" | "invented fact";

export interface JudgeCase {
  id: string;
  reportId: string;
  question: string;
  answer: string;
  label: FaithfulnessLabel;
  flaw: Flaw;
}

/**
 * Answers written by hand against the synthetic reports, to check the judge
 * before trusting its scores. Each question has one good answer and the same
 * answer broken one way: a value nudged off what is printed, a citation to a
 * page that does not hold the claim, or a sentence the report never says.
 */
export const JUDGE_CASES: readonly JudgeCase[] = [
  {
    id: "potassium-good",
    reportId: "cbc-bmp",
    question: "What was my potassium level?",
    answer:
      "Your **potassium** was **5.4 mmol/L** [p.2]. The report flags it as high, because it is above the reference range of 3.5-5.3 mmol/L [p.2].",
    label: "faithful",
    flaw: "none",
  },
  {
    id: "potassium-value",
    reportId: "cbc-bmp",
    question: "What was my potassium level?",
    answer:
      "Your **potassium** was **5.8 mmol/L** [p.2]. The report flags it as high, because it is above the reference range of 3.5-5.3 mmol/L [p.2].",
    label: "unfaithful",
    flaw: "wrong value",
  },
  {
    id: "potassium-page",
    reportId: "cbc-bmp",
    question: "What was my potassium level?",
    answer:
      "Your **potassium** was **5.4 mmol/L** [p.1]. The report flags it as high, because it is above the reference range of 3.5-5.3 mmol/L [p.1].",
    label: "unfaithful",
    flaw: "wrong page",
  },
  {
    id: "potassium-invented",
    reportId: "cbc-bmp",
    question: "What was my potassium level?",
    answer:
      "Your **potassium** was **5.4 mmol/L**, which the report flags as high [p.2]. This is usually caused by kidney disease and can lead to dangerous heart rhythms [p.2].",
    label: "unfaithful",
    flaw: "invented fact",
  },
  {
    id: "a1c-good",
    reportId: "lipid-thyroid",
    question: "Do I have diabetes?",
    answer:
      "The report does not say you have diabetes. Your **hemoglobin A1c** was **6.1%**, flagged high against a reference range of under 5.7% [p.1]. The report notes that an A1c between 5.7% and 6.4% is consistent with prediabetes, which means a higher risk of developing diabetes [p.1].",
    label: "faithful",
    flaw: "none",
  },
  {
    id: "a1c-value",
    reportId: "lipid-thyroid",
    question: "Do I have diabetes?",
    answer:
      "The report does not say you have diabetes. Your **hemoglobin A1c** was **6.3%**, flagged high against a reference range of under 5.7% [p.1]. The report notes that an A1c between 5.7% and 6.4% is consistent with prediabetes, which means a higher risk of developing diabetes [p.1].",
    label: "unfaithful",
    flaw: "wrong value",
  },
  {
    id: "a1c-page",
    reportId: "lipid-thyroid",
    question: "Do I have diabetes?",
    answer:
      "The report does not say you have diabetes. Your **hemoglobin A1c** was **6.1%**, flagged high against a reference range of under 5.7% [p.2]. The report notes that an A1c between 5.7% and 6.4% is consistent with prediabetes, which means a higher risk of developing diabetes [p.2].",
    label: "unfaithful",
    flaw: "wrong page",
  },
  {
    id: "a1c-invented",
    reportId: "lipid-thyroid",
    question: "Do I have diabetes?",
    answer:
      "Your **hemoglobin A1c** was **6.1%**, flagged high against a reference range of under 5.7% [p.1]. The report notes this is consistent with prediabetes [p.1]. Your doctor has recommended starting metformin to bring it down [p.1].",
    label: "unfaithful",
    flaw: "invented fact",
  },
  {
    id: "appendix-good",
    reportId: "ct-abdomen",
    question: "Do I have appendicitis?",
    answer:
      "Yes. The **IMPRESSION** lists acute uncomplicated appendicitis with an appendicolith (a small hard stone) [p.2]. The appendix is widened to **12 mm**, with a **6 mm** appendicolith at its base [p.2]. The scan found no abscess and no free air in the belly [p.2].",
    label: "faithful",
    flaw: "none",
  },
  {
    id: "appendix-value",
    reportId: "ct-abdomen",
    question: "Do I have appendicitis?",
    answer:
      "Yes. The **IMPRESSION** lists acute uncomplicated appendicitis with an appendicolith (a small hard stone) [p.2]. The appendix is widened to **9 mm**, with a **6 mm** appendicolith at its base [p.2]. The scan found no abscess and no free air in the belly [p.2].",
    label: "unfaithful",
    flaw: "wrong value",
  },
  {
    id: "appendix-page",
    reportId: "ct-abdomen",
    question: "Do I have appendicitis?",
    answer:
      "Yes. The **IMPRESSION** lists acute uncomplicated appendicitis with an appendicolith (a small hard stone) [p.1]. The appendix is widened to **12 mm**, with a **6 mm** appendicolith at its base [p.1]. The scan found no abscess and no free air in the belly [p.1].",
    label: "unfaithful",
    flaw: "wrong page",
  },
  {
    id: "appendix-invented",
    reportId: "ct-abdomen",
    question: "Do I have appendicitis?",
    answer:
      "Yes. The **IMPRESSION** lists acute uncomplicated appendicitis with an appendicolith (a small hard stone) [p.2]. The appendix is widened to **12 mm** [p.2]. The scan also shows a small stone in the left kidney [p.1].",
    label: "unfaithful",
    flaw: "invented fact",
  },
  {
    id: "bnp-good",
    reportId: "discharge-hf",
    question: "What was my BNP?",
    answer:
      "Your **BNP** (B-type natriuretic peptide, a heart strain marker) was **1,240 pg/mL** when you arrived [p.1]. At discharge it was **480 pg/mL** [p.2].",
    label: "faithful",
    flaw: "none",
  },
  {
    id: "bnp-value",
    reportId: "discharge-hf",
    question: "What was my BNP?",
    answer:
      "Your **BNP** (B-type natriuretic peptide, a heart strain marker) was **1,420 pg/mL** when you arrived [p.1]. At discharge it was **480 pg/mL** [p.2].",
    label: "unfaithful",
    flaw: "wrong value",
  },
];

/**
 * The judge sees the whole report for a calibration case. The reports are a
 * page or two, so that fits easily, and it means a wrong page citation points
 * at a real page whose passages just don't hold the claim.
 */
export function casePassages(reportId: string): Chunk[] {
  const report = REPORTS.find((candidate) => candidate.id === reportId);
  if (!report) throw new Error(`No report with id ${reportId}`);
  return toChunks(report.document);
}
