import React from 'react';

/**
 * Terit mark: a "T" built from stock blocks. The top bar and the stem of two stacked
 * boxes read as the letter and as inventory; the small light box beside the stem is
 * stock being added (ጥሪት: savings that grow).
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
    <rect x="10" y="10" width="28" height="8.5" rx="2.5" fill="#FFFFFF" />
    <rect x="19.25" y="21" width="9.5" height="7.5" rx="2" fill="#FFFFFF" />
    <rect x="19.25" y="31" width="9.5" height="7.5" rx="2" fill="#FFFFFF" fillOpacity="0.88" />
    <rect x="31" y="32" width="6.5" height="6.5" rx="1.75" fill="#FFD3B0" />
  </svg>
);
