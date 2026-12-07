import React from 'react';

/**
 * Terit mark: a rounded arch over a column of stacked boxes. The arch traces the Ge'ez letter
 * ጥ (first letter of ጥሪት, "savings that grow") and doubles as a storehouse doorway; the boxes
 * inside are goods in stock, the lighter bottom box is new stock coming in.
 */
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
    <path
      fill="#FFFFFF"
      d="M9 30V18.5A8.5 8.5 0 0 1 17.5 10H30.5A8.5 8.5 0 0 1 39 18.5V30h-7V18.5a1.5 1.5 0 0 0-1.5-1.5H17.5a1.5 1.5 0 0 0-1.5 1.5V30z"
    />
    <rect x="20.5" y="19" width="7" height="8" rx="2" fill="#FFFFFF" />
    <rect x="20.5" y="29" width="7" height="9" rx="2" fill="#FFD3B0" />
  </svg>
);
