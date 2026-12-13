/**
 * Finds which lines of a page's text layer belong to a search result, so the
 * viewer can mark them and scroll to them.
 *
 * The passage is the snippet the result showed, and the text layer comes from
 * the same words, rebuilt into lines. So the two are compared with only letters
 * and digits kept. A line counts when it sits inside the passage, or when the
 * passage starts or ends partway through it.
 */

/** Lines shorter than this match almost anything, like "1" or "mg". */
const MIN_KEY = 4;
/** Short lines in between two matching lines still belong to the run. */
const MAX_GAP = 2;
/** How much of a line must overlap the start or end of the passage. */
const MIN_OVERLAP = 12;

export function searchKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function overlaps(key: string, target: string): boolean {
  if (key.length < MIN_KEY) return false;
  if (target.includes(key) || key.includes(target)) return true;
  const most = Math.min(key.length, target.length);
  for (let size = most; size >= MIN_OVERLAP; size -= 1) {
    if (
      key.endsWith(target.slice(0, size)) ||
      key.startsWith(target.slice(-size))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The indexes of the lines to mark: the longest unbroken run of lines found in
 * the passage. When none are, it falls back to the lines that contain one of
 * the words searched for, which is what happens for a match by meaning that
 * shares no exact words with the page.
 */
export function linesToMark(
  lines: readonly string[],
  passage: string,
  query: string,
): number[] {
  const target = searchKey(passage);
  const keys = lines.map(searchKey);

  let best: number[] = [];
  let bestWeight = 0;
  let run: number[] = [];
  let weight = 0;
  let gap = 0;

  const close = () => {
    if (weight > bestWeight) {
      best = run;
      bestWeight = weight;
    }
    run = [];
    weight = 0;
    gap = 0;
  };

  keys.forEach((key, index) => {
    // Blank runs between words say nothing either way.
    if (key.length === 0) return;
    if (target.length > 0 && overlaps(key, target)) {
      run.push(index);
      weight += key.length;
      gap = 0;
      return;
    }
    if (key.length < MIN_KEY && run.length > 0 && gap < MAX_GAP) {
      gap += 1;
      return;
    }
    close();
  });
  close();

  if (best.length > 0) {
    // Fill in the short lines skipped inside the run, so it reads as one block.
    const first = best[0] ?? 0;
    const last = best.at(-1) ?? first;
    return Array.from({ length: last - first + 1 }, (_, at) => first + at);
  }

  const words = query
    .split(/\s+/)
    .map(searchKey)
    .filter((word) => word.length >= 3);
  if (words.length === 0) return [];
  return keys.flatMap((key, index) =>
    words.some((word) => key.includes(word)) ? [index] : [],
  );
}

/**
 * A passage can run from one page onto the next, and the chunk it came from
 * only knows the page it starts on. This picks the page that holds most of the
 * passage's words, so the jump lands where the snippet actually is.
 */
export function pageOfPassage(
  pages: readonly { page: number; text: string }[],
  passage: string,
): number | null {
  const words = passage
    .split(/\s+/)
    .map(searchKey)
    .filter((word) => word.length >= MIN_KEY);

  let best: number | null = null;
  let bestScore = 0;
  for (const { page, text } of pages) {
    const key = searchKey(text);
    const score = words.filter((word) => key.includes(word)).length;
    if (score > bestScore) {
      best = page;
      bestScore = score;
    }
  }
  return best;
}
