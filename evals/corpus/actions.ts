import type { DueWindow, MedicationChange, ActionKind } from "@/lib/actions";
import type { ExtractedDocument } from "@/lib/pdf";

import { h, p, pages, t } from "./build";

/**
 * Something a report asks for. A prediction matches when it has the same kind
 * and its quote contains `phrase`; medication changes must also name the same
 * drug and change.
 */
export interface GoldAction {
  kind: ActionKind;
  phrase: string;
  due?: DueWindow;
  drug?: string;
  change?: MedicationChange;
}

export interface ActionReport {
  id: string;
  title: string;
  document: ExtractedDocument;
  actions: GoldAction[];
  /** Whether the report should raise the urgent banner. */
  urgent: boolean;
}

/**
 * Made-up reports, written for this eval. No real patient appears in them.
 * They cover imaging follow-ups, discharge medication changes, return
 * precautions, a critical value, and reports that use action words without
 * asking for anything ("no follow-up is needed").
 */
export const ACTION_REPORTS: readonly ActionReport[] = [
  {
    id: "ct-chest-nodule",
    title: "CT chest with a lung nodule",
    document: pages(
      [
        h("CT CHEST WITHOUT CONTRAST", 1),
        p("Exam date: 03-Mar-2026. Ordering provider: Dr. A. Patel."),
        h("FINDINGS"),
        p("A 7 mm solid nodule in the right upper lobe. No pleural effusion."),
      ],
      [
        h("IMPRESSION"),
        p(
          "Indeterminate 7 mm right upper lobe nodule. Recommend follow-up CT in 6 to 12 months. Consider referral to pulmonology.",
        ),
      ],
    ),
    actions: [
      {
        kind: "follow-up",
        phrase: "follow-up CT in 6 to 12 months",
        due: { from: "2026-09-03", to: "2027-03-03" },
      },
      { kind: "referral", phrase: "referral to pulmonology" },
    ],
    urgent: false,
  },
  {
    id: "thyroid-ultrasound",
    title: "Thyroid ultrasound with two nodules",
    document: pages([
      h("THYROID ULTRASOUND", 1),
      p("Date of exam: 10 Jan 2026."),
      h("IMPRESSION"),
      p(
        "A 2.1 cm left lobe nodule, TI-RADS 4. Fine needle aspiration is recommended. A 0.8 cm right lobe nodule, TI-RADS 3. Follow-up ultrasound in 1 year.",
      ),
    ]),
    actions: [
      { kind: "follow-up", phrase: "Fine needle aspiration is recommended" },
      {
        kind: "follow-up",
        phrase: "Follow-up ultrasound in 1 year",
        due: { from: "2027-01-10", to: "2027-01-10" },
      },
    ],
    urgent: false,
  },
  {
    id: "heart-failure-discharge",
    title: "Heart failure discharge summary",
    document: pages(
      [
        h("DISCHARGE SUMMARY", 1),
        p(
          "Discharge date: 14 Feb 2026. Diagnosis: acute on chronic heart failure.",
        ),
        h("DISCHARGE MEDICATIONS"),
        p(
          "Stop lisinopril. Start sacubitril-valsartan 24-26 mg twice daily. Increase furosemide to 40 mg daily. Continue metoprolol succinate 50 mg daily.",
        ),
      ],
      [
        h("FOLLOW-UP"),
        p(
          "Follow up with cardiology in 1 to 2 weeks. Repeat BMP in 1 week. Return to the ER if you gain more than 3 pounds in a day or have trouble breathing.",
        ),
      ],
    ),
    actions: [
      {
        kind: "medication",
        phrase: "Stop lisinopril",
        drug: "lisinopril",
        change: "stop",
      },
      {
        kind: "medication",
        phrase: "Start sacubitril-valsartan",
        drug: "sacubitril-valsartan",
        change: "start",
      },
      {
        kind: "medication",
        phrase: "Increase furosemide",
        drug: "furosemide",
        change: "change",
      },
      {
        kind: "medication",
        phrase: "Continue metoprolol",
        drug: "metoprolol",
        change: "continue",
      },
      {
        kind: "follow-up",
        phrase: "cardiology in 1 to 2 weeks",
        due: { from: "2026-02-21", to: "2026-02-28" },
      },
      {
        kind: "follow-up",
        phrase: "Repeat BMP in 1 week",
        due: { from: "2026-02-21", to: "2026-02-21" },
      },
      { kind: "return-precaution", phrase: "Return to the ER" },
    ],
    urgent: false,
  },
  {
    id: "screening-mammogram",
    title: "Diagnostic mammogram, BI-RADS 3",
    document: pages([
      h("DIAGNOSTIC MAMMOGRAM", 1),
      p("Exam date: 2026-04-02."),
      h("IMPRESSION"),
      p(
        "BI-RADS 3, probably benign. A short interval follow-up diagnostic mammogram in 6 months is recommended.",
      ),
    ]),
    actions: [
      {
        kind: "follow-up",
        phrase: "follow-up diagnostic mammogram in 6 months",
        due: { from: "2026-10-02", to: "2026-10-02" },
      },
    ],
    urgent: false,
  },
  {
    id: "normal-cbc",
    title: "Normal complete blood count",
    document: pages([
      h("COMPLETE BLOOD COUNT", 1),
      p("Collected: 05 Mar 2026."),
      t(
        ["Test", "Result", "Reference Range", "Units"],
        ["WBC", "6.1", "4.0-11.0", "x10^9/L"],
        ["Hemoglobin", "14.2", "13.0-17.0", "g/dL"],
        ["Platelets", "250", "150-400", "x10^9/L"],
      ),
      p("All results are within the reference range."),
    ]),
    actions: [],
    urgent: false,
  },
  {
    id: "critical-potassium",
    title: "Critical potassium result",
    document: pages([
      h("BASIC METABOLIC PANEL", 1),
      p("Collected: 12 May 2026 08:40."),
      t(
        ["Test", "Result", "Flag", "Reference Range", "Units"],
        ["Potassium", "6.8", "CRIT", "3.5-5.1", "mmol/L"],
      ),
      p(
        "Critical value called to Dr. Lee at 09:14. Patient instructed to go to the nearest emergency department immediately.",
      ),
    ]),
    actions: [
      {
        kind: "return-precaution",
        phrase: "go to the nearest emergency department",
      },
    ],
    urgent: true,
  },
  {
    id: "colonoscopy",
    title: "Colonoscopy with two small polyps",
    document: pages([
      h("COLONOSCOPY REPORT", 1),
      p("Date of service: June 3, 2026."),
      h("FINDINGS"),
      p("Two 4 mm tubular adenomas were removed from the sigmoid colon."),
      h("RECOMMENDATIONS"),
      p("Repeat colonoscopy in 7 to 10 years. Avoid aspirin for 7 days."),
    ]),
    actions: [
      {
        kind: "follow-up",
        phrase: "Repeat colonoscopy in 7 to 10 years",
        due: { from: "2033-06-03", to: "2036-06-03" },
      },
    ],
    urgent: false,
  },
  {
    id: "liver-ultrasound",
    title: "Liver ultrasound with fatty liver",
    document: pages([
      h("ULTRASOUND ABDOMEN", 1),
      p("Exam date: 20 Jul 2026."),
      h("IMPRESSION"),
      p(
        "Hepatic steatosis. No focal liver lesion. Clinical correlation is recommended.",
      ),
    ]),
    actions: [],
    urgent: false,
  },
  {
    id: "mri-brain-normal",
    title: "Normal brain MRI",
    document: pages([
      h("MRI BRAIN WITHOUT CONTRAST", 1),
      p("Exam date: 11 Aug 2026."),
      h("IMPRESSION"),
      p("No acute intracranial abnormality. No follow-up imaging is needed."),
    ]),
    actions: [],
    urgent: false,
  },
  {
    id: "ed-back-pain",
    title: "Emergency department discharge for back pain",
    document: pages([
      h("EMERGENCY DEPARTMENT DISCHARGE INSTRUCTIONS", 1),
      p("Date: 2026-08-09. Diagnosis: acute low back strain."),
      p(
        "Take ibuprofen 400 mg every 6 hours as needed for 5 days. Follow up with your primary care doctor in 3 to 5 days. Return to the emergency department if you develop leg weakness or loss of bladder control.",
      ),
    ]),
    actions: [
      {
        kind: "follow-up",
        phrase: "primary care doctor in 3 to 5 days",
        due: { from: "2026-08-12", to: "2026-08-14" },
      },
      {
        kind: "return-precaution",
        phrase: "Return to the emergency department",
      },
    ],
    urgent: false,
  },
  {
    // Laid out like a real discharge PDF: section labels, a medication table
    // the text layer runs into one line, and a credits footer that happens to
    // say "referrals". Only the two real instructions should come out.
    id: "messy-discharge-layout",
    title: "Discharge summary with headings and a run-together table",
    document: pages([
      h("DISCHARGE SUMMARY", 1),
      p("Discharge Date: 03-Feb-2026."),
      p("Referrals and Appointments:"),
      p("Follow-Up Plan Recommended for Receiving Providers: 1."),
      p(
        "Medications at Discharge: Unchanged Medications: Ramipril 10mg po daily Metformin 500mg po BID Atorvastatin 20mg po qhs Adjusted Medications: None New Medications: Apixaban 5mg po BID Follow-Up Instructions for Patient: 1.",
      ),
      p(
        "Please book a follow-up visit with cardiology in 4 weeks. A referral to the anticoagulation clinic has been sent.",
      ),
      p(
        "Contributor of this sample: arrangements and referrals listed as scheduled or to be scheduled, reviewed by the general internal medicine teaching group, 2016, with thanks to all who commented on earlier drafts of this template.",
      ),
    ]),
    actions: [
      {
        kind: "follow-up",
        phrase: "follow-up visit with cardiology in 4 weeks",
        due: { from: "2026-03-03", to: "2026-03-03" },
      },
      { kind: "referral", phrase: "referral to the anticoagulation clinic" },
    ],
    urgent: false,
  },
  {
    id: "skin-pathology",
    title: "Skin biopsy with an atypical nevus",
    document: pages([
      h("SURGICAL PATHOLOGY REPORT", 1),
      p("Report date: 15 Sep 2026."),
      h("DIAGNOSIS"),
      p(
        "Atypical nevus with moderate atypia, extending to the margin. Re-excision is recommended. Referral to dermatology for a full skin exam.",
      ),
    ]),
    actions: [
      { kind: "follow-up", phrase: "Re-excision is recommended" },
      { kind: "referral", phrase: "Referral to dermatology" },
    ],
    urgent: false,
  },
  {
    id: "kidney-function",
    title: "Reduced kidney function on metformin",
    document: pages([
      h("RENAL FUNCTION PANEL", 1),
      p("Collected: 01 Oct 2026."),
      t(
        ["Test", "Result", "Flag", "Reference Range", "Units"],
        ["Creatinine", "1.62", "H", "0.60-1.30", "mg/dL"],
        ["eGFR", "41", "L", ">=60", "mL/min/1.73m2"],
      ),
      p(
        "Hold metformin until kidney function is rechecked. Recheck kidney function in 3 months.",
      ),
    ]),
    actions: [
      {
        kind: "medication",
        phrase: "Hold metformin",
        drug: "metformin",
        change: "stop",
      },
      {
        kind: "follow-up",
        phrase: "Recheck kidney function in 3 months",
        due: { from: "2027-01-01", to: "2027-01-01" },
      },
    ],
    urgent: false,
  },
];
