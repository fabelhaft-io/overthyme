/** Inline SVG icons (no icon font, CLAUDE.md principle 3): drawn with `currentColor`, hidden from screen readers. */

/** A moon: shown in light mode, on the button that switches to dark. */
export function MoonIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** An arrow pointing up (`down` turns it): on the buttons that move a file in the order. */
export function ArrowIcon({ down = false }: { down?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" className="arrow-icon">
      <path
        d={down ? 'M8 2.5v11M3.5 9 8 13.5 12.5 9' : 'M8 13.5v-11M3.5 7 8 2.5 12.5 7'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A sun: shown in dark mode, on the button that switches to light. */
export function SunIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M10 1.8v2.1M10 16.1v2.1M1.8 10h2.1M16.1 10h2.1M4.2 4.2l1.5 1.5M14.3 14.3l1.5 1.5M4.2 15.8l1.5-1.5M14.3 5.7l1.5-1.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * The logo: a sprig of thyme - the stem is the timeline, each pair of leaves a version, the flowers on top the
 * latest. Coloured by the page (`.sprig` in styles.css: --accent, --lilac); `public/favicon.svg` and
 * `docs/logo.svg` draw the same shapes.
 */
export function SprigMark() {
  return (
    <svg className="sprig" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path className="stem" d="M9.5 28.5C11.5 20.5 16.5 12.5 21.5 6.5" />
      <ellipse className="leaf" cx="13.89" cy="22.28" rx="3.0" ry="1.4" transform="rotate(-26.7 13.89 22.28)" />
      <ellipse className="leaf" cx="9.9" cy="20.72" rx="3.0" ry="1.4" transform="rotate(-110.7 9.9 20.72)" />
      <ellipse className="leaf" cx="16.16" cy="17.53" rx="2.76" ry="1.29" transform="rotate(-20.4 16.16 17.53)" />
      <ellipse className="leaf" cx="12.65" cy="15.7" rx="2.76" ry="1.29" transform="rotate(-104.4 12.65 15.7)" />
      <ellipse className="leaf" cx="18.67" cy="13.17" rx="2.46" ry="1.15" transform="rotate(-15.5 18.67 13.17)" />
      <ellipse className="leaf" cx="15.66" cy="11.26" rx="2.46" ry="1.15" transform="rotate(-99.5 15.66 11.26)" />
      <ellipse className="leaf" cx="21.07" cy="9.46" rx="2.1" ry="0.98" transform="rotate(-11.6 21.07 9.46)" />
      <ellipse className="leaf" cx="18.59" cy="7.63" rx="2.1" ry="0.98" transform="rotate(-95.6 18.59 7.63)" />
      <circle className="flower" cx="22.3" cy="5.4" r="1.55" />
      <circle className="flower" cx="24.5" cy="6.9" r="1.25" />
      <circle className="flower" cx="21.0" cy="3.2" r="1.2" />
      <circle className="flower" cx="24.1" cy="3.9" r="1.2" />{' '}
    </svg>
  );
}
