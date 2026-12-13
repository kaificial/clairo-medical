import type { ActionItem, ActionKind } from "./types";

const KIND_ORDER: readonly ActionKind[] = [
  "return-precaution",
  "follow-up",
  "referral",
  "medication",
];

function sameSentence(a: ActionItem, b: ActionItem): boolean {
  const normal = (text: string) =>
    text.toLowerCase().replace(/\s+/g, " ").trim();
  return a.page === b.page && normal(a.quote) === normal(b.quote);
}

/**
 * Puts the model's items together with the ones the rules found. When both
 * found the same sentence the model's version wins, since its summary is
 * shorter, but anything the rules found and the model missed stays. Urgent
 * items come first, then each kind in a fixed order, then by page.
 */
export function mergeActions(
  rules: readonly ActionItem[],
  model: readonly ActionItem[],
): ActionItem[] {
  const merged = [
    ...model,
    ...rules.filter((rule) => !model.some((item) => sameSentence(item, rule))),
  ];
  return merged.sort(
    (a, b) =>
      Number(b.urgent) - Number(a.urgent) ||
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      a.page - b.page,
  );
}
