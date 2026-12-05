/**
 * Limits (CLAUDE.md, "Limits & performance"), set by measuring, in one place.
 */
export const LIMITS = {
  /**
   * Hits kept on the page: a key value that matches more records than this is probably not a key. A hit is about
   * 0.5-1 KB (its fields as strings), so this is ~100-200 MB at most.
   */
  hits: 200_000,
  /** key values searched in one pass: each is a pass of the prefilter over every chunk */
  values: 50,
} as const;
