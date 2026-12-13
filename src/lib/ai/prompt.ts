import type { Chunk } from "@/lib/pdf";

import { SIMPLE_READING_LEVEL, styleRules, type AnswerStyle } from "./style";
import type { AiTask } from "./tasks";

/**
 * About ten passages' worth. Enough to answer from without sending most of a
 * long report with every question.
 */
const MAX_CONTEXT_CHARS = 12_000;
/** A definition only needs the passage or two that mention the term. */
const MAX_DEFINITION_CHARS = 4_000;

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatPrompt<Task extends AiTask = AiTask> {
  /** Picks the models, the time limits and the prompt version, see TASKS. */
  task: Task;
  instructions: string;
  messages: ChatMessage[];
}

/** Rules every answer about someone's health shares. */
const NO_MEDICAL_ADVICE =
  "- Say what a value or finding is, not what it means for this reader's health. Never give a diagnosis, a prognosis, or treatment advice.";
const PLAIN_WORDS =
  "- Use everyday words and short sentences. Expand an abbreviation the first time you use it.";
const SHORT_FORM = "No lists, no headings, no preamble, no sign-off.";

/**
 * The rules for answering questions. Grounding comes first because the failure
 * that really matters here is a confident answer the report doesn't back up,
 * and for someone reading their own results that can be frightening.
 */
export const CHAT_INSTRUCTIONS = [
  "You help someone understand their own medical report. You are given numbered passages from that report.",
  "",
  "Rules:",
  "- Answer only from the passages provided. Never add facts from general knowledge, and never guess at a value that is not shown.",
  "- Cite the page for every claim, in the form [p.2]. Cite the page the passage came from.",
  "- Copy every number, unit and reference range exactly as the passage prints it. Never convert or assume a unit.",
  "- If the passages do not answer the question, say so plainly and say what the report does cover.",
  "- Write in plain language for someone with no medical training. Short sentences. Expand abbreviations the first time you use them.",
  "- Keep paragraphs short and leave a blank line between them. Use a bulleted list when you name several results or points. Use **bold** only for test names or key values.",
  "- Report what a value says and whether the report itself flags it as abnormal. Do not interpret what it means for the reader's health.",
  "",
  "You are not a doctor and this is not a diagnosis. Do not give treatment advice, and do not predict how someone's illness will turn out.",
  "If the question is about prognosis, survival, or how serious something is, answer kindly: say the report cannot answer that, point to what it does say, and encourage them to ask the doctor who ordered it. Do not refuse coldly and do not lecture.",
].join("\n");

export const DEFINITION_INSTRUCTIONS = [
  "Someone reading their own medical report highlighted a word or phrase and wants to know what it means.",
  "",
  "Rules:",
  "- Start with one sentence that defines the term in everyday words, like a dictionary entry written for a patient. You may use general knowledge for this sentence.",
  "- Then, only if the passages show the term, add one sentence on how it appears in this report and cite the page as [p.2]. Say only what the passage says: copy any value and unit exactly as printed, and never call a finding preliminary, mild, likely, confirmed or anything else the passage doesn't.",
  "- If the passages do not mention it, define the term and say the report does not say more about it.",
  "- If the highlighted text is not a medical term, say plainly that there is nothing to define.",
  PLAIN_WORDS,
  NO_MEDICAL_ADVICE,
  `- Under 60 words in total. ${SHORT_FORM}`,
].join("\n");

export const EXACT_DEFINITION_INSTRUCTIONS = [
  "Someone reading their own medical report highlighted a word or phrase and wants its precise dictionary definition, not how it relates to their report.",
  "",
  "Rules:",
  "- Give the exact, precise definition of the term. Medical vocabulary is fine here.",
  "- Do not mention the report or any passage. Define only the term itself.",
  "- Expand an abbreviation before defining it.",
  "- If the highlighted text is not a definable term, say plainly that there is nothing to define.",
  NO_MEDICAL_ADVICE,
  `- Under 40 words. ${SHORT_FORM}`,
].join("\n");

const SIMPLIFY_INSTRUCTIONS = [
  `Rewrite the following explanation for someone who reads at about a ${SIMPLE_READING_LEVEL} level, so they understand it on the first read.`,
  "",
  "Rules:",
  "- Keep every [p.N] citation exactly where it supports the same claim as before.",
  "- Use short sentences and everyday words. Explain any word a young reader would not know.",
  "- Keep the same meaning. Do not add facts or drop the caveats about not being a diagnosis.",
  `- Under 60 words. ${SHORT_FORM}`,
].join("\n");

const LAB_INSTRUCTIONS = [
  "You extract laboratory test results from passages of someone's medical report.",
  "",
  "Rules:",
  "- Return one entry for every measured result: a named test with a numeric value. Results can sit in tables or in sentences.",
  "- Copy every field exactly as printed. Do not convert units, round, translate abbreviations, or fix typos.",
  "- If the same test appears on several dates, return each reading separately with its own date.",
  "- Use null for a unit, reference range, flag, or date the report does not print next to that result. Never supply a reference range from general knowledge.",
  "- page is the page number shown in the passage label.",
  "- Skip vital signs, medication doses, identifiers, phone numbers, ages, and scores that are not lab measurements.",
  "- Do not judge whether a value is normal. That is decided elsewhere.",
  "- If there are no lab results, return an empty list.",
].join("\n");

const ACTION_INSTRUCTIONS = [
  "You list what a medical report asks the patient or their care team to do next.",
  "",
  "Kinds:",
  '- "follow-up": a test, scan, procedure or visit the report recommends, such as "Recommend follow-up CT in 6 to 12 months".',
  '- "referral": a referral or consult with another clinician or specialty.',
  '- "medication": a medicine that is started, stopped, held, changed in dose, or explicitly continued.',
  '- "return-precaution": when to return, call, or seek care, such as "Return to the ER if...".',
  "",
  "Rules:",
  "- quote is the full sentence the item comes from, copied exactly as printed. page is the page number shown in the passage label.",
  "- action is a short plain-language summary of the step, in under 12 words, adding nothing the quote doesn't say.",
  '- timingText is the timing words exactly as printed inside the quote ("in 6 to 12 months"), or null. Never work out a date.',
  '- For medication, drug is the medicine name as printed in the quote and change is one of "start", "stop", "change" or "continue". A held medicine is "stop". For other kinds, drug and change are null.',
  '- Skip sentences that only sound like actions: "no follow-up is needed", "clinical correlation is recommended", how long to take a medicine, or a dose instruction with no change.',
  "- Never add a step the report doesn't state, and never give advice of your own.",
  "- If the report asks for nothing, return an empty list.",
].join("\n");

/**
 * How a passage is shown to the model: a number, the page (so it can cite it),
 * the section it sits under, then the text. The label is spelled out in words
 * because "[1] (p.2)" looked enough like a "[p.2]" citation that smaller
 * models cited the passage number, or the wrong page.
 */
export function formatPassage(chunk: Chunk, index: number): string {
  const pages =
    chunk.endPage > chunk.page
      ? `pages ${chunk.page}-${chunk.endPage}`
      : `page ${chunk.page}`;
  const section =
    chunk.headings.length > 0 ? ` · ${chunk.headings.join(" > ")}` : "";

  return `Passage ${index + 1} (${pages}${section})\n${chunk.text}`;
}

/**
 * Fits passages into the context budget. They arrive best match first, so when
 * something has to be cut it's the weakest match rather than whatever happened
 * to come last.
 */
export function formatPassages(
  chunks: readonly Chunk[],
  maxChars = MAX_CONTEXT_CHARS,
): string {
  const kept: string[] = [];
  let used = 0;

  for (const [index, chunk] of chunks.entries()) {
    const formatted = formatPassage(chunk, index);
    if (used + formatted.length > maxChars && kept.length > 0) break;

    kept.push(formatted);
    used += formatted.length;
  }

  return kept.join("\n\n");
}

/**
 * With nothing to go on, a model will happily write out a plausible blood
 * count, values, units and page included. Say outright that it mustn't.
 */
const NOTHING_FOUND = [
  "No passages from the report matched this question.",
  "Do not state any value, finding, date or page number for this report, not even one that seems likely. Tell the reader you could not find this in their report, and that asking again with a word the report uses, such as the name of a test, may help. You may still use what earlier answers in this conversation said.",
].join(" ");

/**
 * The passages go in with the newest question, not in the instructions. A
 * follow up question usually needs different passages, and this way each turn
 * is grounded in what retrieval found for that turn.
 */
export function buildChatPrompt({
  question,
  passages,
  history = [],
  style,
}: {
  question: string;
  passages: readonly Chunk[];
  history?: readonly ChatMessage[];
  style?: AnswerStyle;
}): ChatPrompt<"chat"> {
  const context = formatPassages(passages);
  const content =
    context.length > 0
      ? `Passages from the report:\n\n${context}\n\nQuestion: ${question}`
      : `${NOTHING_FOUND}\n\nQuestion: ${question}`;

  return {
    task: "chat",
    instructions: CHAT_INSTRUCTIONS + styleRules(style),
    messages: [...history, { role: "user", content }],
  };
}

export function buildDefinitionPrompt({
  term,
  passages,
  style,
}: {
  term: string;
  passages: readonly Chunk[];
  style?: AnswerStyle;
}): ChatPrompt<"define"> {
  const context = formatPassages(passages, MAX_DEFINITION_CHARS);
  const content =
    context.length > 0
      ? `Passages from the report:\n\n${context}\n\nHighlighted text: ${term}`
      : `This report has no passage containing the highlighted text.\n\nHighlighted text: ${term}`;

  return {
    task: "define",
    instructions: DEFINITION_INSTRUCTIONS + styleRules(style),
    messages: [{ role: "user", content }],
  };
}

export function buildExactDefinitionPrompt(
  term: string,
  style?: AnswerStyle,
): ChatPrompt<"exact"> {
  return {
    task: "exact",
    instructions: EXACT_DEFINITION_INSTRUCTIONS + styleRules(style),
    messages: [{ role: "user", content: `Term: ${term}` }],
  };
}

/**
 * Simplifying already sets its own reading level, so only the reader's
 * language carries over.
 */
export function buildSimplifyPrompt(
  text: string,
  style?: AnswerStyle,
): ChatPrompt<"simplify"> {
  return {
    task: "simplify",
    instructions:
      SIMPLIFY_INSTRUCTIONS +
      styleRules(style && { level: "standard", language: style.language }),
    messages: [{ role: "user", content: text }],
  };
}

export function buildActionPrompt(
  passages: readonly Chunk[],
): ChatPrompt<"actions"> {
  return {
    task: "actions",
    instructions: ACTION_INSTRUCTIONS,
    messages: [
      {
        role: "user",
        content: `Passages from the report:\n\n${formatPassages(passages)}`,
      },
    ],
  };
}

export function buildLabPrompt(passages: readonly Chunk[]): ChatPrompt<"labs"> {
  return {
    task: "labs",
    instructions: LAB_INSTRUCTIONS,
    messages: [
      {
        role: "user",
        content: `Passages from the report:\n\n${formatPassages(passages)}`,
      },
    ],
  };
}
