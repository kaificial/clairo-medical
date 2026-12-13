import { z } from "zod";

export const READING_LEVELS = ["simple", "standard", "detailed"] as const;
export type ReadingLevel = (typeof READING_LEVELS)[number];

export const READING_LEVEL_LABEL: Record<ReadingLevel, string> = {
  simple: "Simple",
  standard: "Standard",
  detailed: "Detailed",
};

/** Languages a reader can ask for answers in, by their own name. */
export const LANGUAGES = {
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  pt: "Português",
  zh: "中文",
  ko: "한국어",
  vi: "Tiếng Việt",
  ar: "العربية",
  hi: "हिन्दी",
} as const;
export type LanguageCode = keyof typeof LANGUAGES;

/** The English name, which is what the model is told. */
const LANGUAGE_NAME: Record<LanguageCode, string> = {
  en: "English",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  zh: "Simplified Chinese",
  ko: "Korean",
  vi: "Vietnamese",
  ar: "Arabic",
  hi: "Hindi",
};

export const answerStyleSchema = z.object({
  level: z.enum(READING_LEVELS).default("standard"),
  language: z
    .enum(Object.keys(LANGUAGES) as [LanguageCode, ...LanguageCode[]])
    .default("en"),
});

export type AnswerStyle = z.infer<typeof answerStyleSchema>;

export const DEFAULT_STYLE: AnswerStyle = { level: "standard", language: "en" };

/** The level "Simple" answers and the Simplify button both aim for. */
export const SIMPLE_READING_LEVEL = "sixth grade";

const LEVEL_RULES: Record<ReadingLevel, string | null> = {
  simple: `- Reading level: write for someone who reads at about a ${SIMPLE_READING_LEVEL} level. Very short sentences and everyday words. Explain every medical word you cannot avoid.`,
  standard: null,
  detailed:
    "- Reading level: the reader is comfortable with medical vocabulary. You may keep standard terms (still expand abbreviations) and include a little more of what the passages say.",
};

/**
 * Extra rules for the reader's chosen reading level and language. Empty for
 * the default, so the standard prompt is unchanged.
 */
export function styleRules(style: AnswerStyle = DEFAULT_STYLE): string {
  const rules = [LEVEL_RULES[style.level]];
  if (style.language !== "en") {
    rules.push(
      `- Language: write the whole answer in ${LANGUAGE_NAME[style.language]}. Keep test names, numbers, units and every [p.N] citation exactly as written, so they still match the report.`,
    );
  }
  const kept = rules.filter((rule): rule is string => rule !== null);
  return kept.length > 0 ? `\n\nFor this reader:\n${kept.join("\n")}` : "";
}

/** Part of cache keys and usage records, such as "simple/es". */
export function styleTag(style: AnswerStyle = DEFAULT_STYLE): string {
  return `${style.level}/${style.language}`;
}
