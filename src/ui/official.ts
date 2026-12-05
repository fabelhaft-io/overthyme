/** Replaced by the build (`define` in `vite.config.ts`, from `OVERTHYME_OFFICIAL`). */
declare const __OVERTHYME_OFFICIAL__: boolean;

/**
 * Whether this is the operator's own hosted instance (GitHub Pages, built by the CI workflow with
 * `OVERTHYME_OFFICIAL=true`). Only that build has the operator's imprint and privacy policy: they name the operator
 * and the host, so they would be wrong in the Docker image or anyone else's build - which leave them out completely
 * (the build replaces this with a literal, and the unused pages are dropped from the bundle).
 */
export const OFFICIAL: boolean = __OVERTHYME_OFFICIAL__;
