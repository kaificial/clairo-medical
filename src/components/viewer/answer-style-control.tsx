"use client";

import {
  LANGUAGES,
  READING_LEVEL_LABEL,
  READING_LEVELS,
  type LanguageCode,
  type ReadingLevel,
} from "@/lib/ai/style";

import { useAnswerStyle } from "./use-answer-style";

const SELECT =
  "paper-field focus-visible:ring-ring/70 h-7 cursor-pointer rounded-[7px] px-2 font-mono text-[0.6875rem] tracking-[0.04em] outline-none focus-visible:ring-2";

/** How answers are written: reading level and language. */
export function AnswerStyleControl() {
  const [style, setStyle] = useAnswerStyle();

  return (
    <div className="flex items-center gap-1.5">
      <label className="sr-only" htmlFor="answer-level">
        Reading level
      </label>
      <select
        id="answer-level"
        value={style.level}
        onChange={(event) =>
          setStyle({ ...style, level: event.target.value as ReadingLevel })
        }
        className={SELECT}
      >
        {READING_LEVELS.map((level) => (
          <option key={level} value={level}>
            {READING_LEVEL_LABEL[level]}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="answer-language">
        Answer language
      </label>
      <select
        id="answer-language"
        value={style.language}
        onChange={(event) =>
          setStyle({ ...style, language: event.target.value as LanguageCode })
        }
        className={SELECT}
      >
        {Object.entries(LANGUAGES).map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
