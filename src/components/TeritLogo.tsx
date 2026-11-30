import React from 'react';

/**
 * Terit mark: the Ge'ez letter ጥ (the first letter of ጥሪት, "savings that grow") in white on
 * the brand orange. The glyph outline comes from Noto Sans Ethiopic ExtraBold (SIL Open Font
 * License), so it renders the same everywhere without loading a font.
 */
const GLYPH_TRANSFORM = 'translate(5.470 36.229) scale(0.03285 -0.03285)';
const GLYPH_PATH =
  'M537 0V306H443V586H417Q324 586 282.0 531.5Q240 477 240 375V233H77V382Q77 503 121.0 575.5Q165 648 242.5 681.0Q320 714 420 714H606V654Q618 665 643.0 679.0Q668 693 706.0 703.5Q744 714 794 714Q862 714 910.5 693.5Q959 673 990.0 637.0Q1021 601 1036.0 554.0Q1051 507 1051 453V233H888V419Q888 505 854.5 547.5Q821 590 747 590Q712 590 684.0 580.5Q656 571 636.5 557.5Q617 544 606 534V430H699V0Z';

export const TeritMark: React.FC<{ size?: number; className?: string; title?: string }> = ({ size = 40, className, title }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    className={className}
    role={title ? 'img' : undefined}
    aria-hidden={title ? undefined : true}
    aria-label={title}
  >
    <rect width="48" height="48" rx="12" fill="#E8590C" />
    <path fill="#FFFFFF" transform={GLYPH_TRANSFORM} d={GLYPH_PATH} />
  </svg>
);
