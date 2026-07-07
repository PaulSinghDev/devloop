import Fuse, { type IFuseOptions } from "fuse.js";

export const FUSE_OPTIONS: IFuseOptions<string> = {
  isCaseSensitive: false,
  threshold: 0.3,
  ignoreLocation: true,
  minMatchCharLength: 2,
  includeScore: true,
};

/**
 * Normalize text for fuzzy comparison:
 * - Split camelCase ("withErrorHandler" -> "with error handler")
 * - Lowercase
 * - Replace punctuation with spaces ("route.ts" -> "route ts")
 * - Trim excess whitespace
 */
export function normalizeForFuzzy(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Return the number of words in a phrase. */
export function wordCount(phrase: string): number {
  const trimmed = phrase.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Split normalized text into overlapping word n-grams
 * (1-word through maxN-word windows).
 */
export function generateNgrams(text: string, maxN: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const ngrams: string[] = [];
  for (let n = 1; n <= Math.min(maxN, words.length); n++) {
    for (let i = 0; i <= words.length - n; i++) {
      ngrams.push(words.slice(i, i + n).join(" "));
    }
  }
  return ngrams;
}

/**
 * Group n-grams by word count and build one Fuse instance per group.
 * Returns a Map where key = word count, value = Fuse instance searching
 * that group of n-grams.
 */
export function buildFuseIndices(ngrams: string[]): Map<number, Fuse<string>> {
  const grouped = new Map<number, string[]>();
  for (const ng of ngrams) {
    const wc = wordCount(ng);
    if (!grouped.has(wc)) grouped.set(wc, []);
    grouped.get(wc)!.push(ng);
  }

  const fuseBySize = new Map<number, Fuse<string>>();
  for (const [wc, items] of grouped) {
    fuseBySize.set(wc, new Fuse(items, FUSE_OPTIONS));
  }
  return fuseBySize;
}

/**
 * Try to fuzzy-match any of the given keywords against the pre-built
 * Fuse indices. Returns on first match.
 *
 * Keywords shorter than 4 characters are skipped (too prone to false positives).
 */
export function fuzzyMatchKeywords(
  keywords: string[],
  fuseBySize: Map<number, Fuse<string>>,
  threshold: number = 0.3
): { matched: boolean; score?: number; keyword?: string } {
  for (const rawKw of keywords) {
    const kw = normalizeForFuzzy(rawKw);
    if (kw.length < 4) continue;

    const wc = wordCount(kw);
    const fuse = fuseBySize.get(wc);
    if (!fuse) continue;

    const results = fuse.search(kw);
    if (results.length > 0 && results[0].score !== undefined && results[0].score <= threshold) {
      return { matched: true, score: results[0].score, keyword: rawKw };
    }
  }
  return { matched: false };
}
