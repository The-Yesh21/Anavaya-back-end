export function AnavayaMark() {
  return (
    <svg
      viewBox="0 0 64 64"
      width="24"
      height="24"
      role="img"
      aria-label="Anavaya"
      className="ms-mark-draw shrink-0 text-accent"
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path pathLength={100} d="M32 17v30" />
        <path pathLength={100} d="M14 23h36" />
        <path pathLength={100} d="M22 47h20" />
        <path pathLength={100} d="M14 23v5" strokeWidth="2" />
        <path pathLength={100} d="M50 23v5" strokeWidth="2" />
      </g>
      <circle cx="32" cy="16" r="3.6" fill="currentColor" />
      <path pathLength={100} d="M14 28 L6 39 H22 Z" fill="currentColor" opacity="0.85" />
      <path pathLength={100} d="M50 28 L42 39 H58 Z" fill="currentColor" opacity="0.85" />
    </svg>
  );
}

export function DocketHairlineFigure() {
  return (
    <svg
      viewBox="0 0 240 120"
      width="200"
      height="100"
      aria-hidden="true"
      className="ms-mark-draw text-secondary opacity-70"
    >
      <g fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
        <line x1="24" y1="98" x2="216" y2="98" strokeDasharray="2 4" />
        <path pathLength={100} d="M120 22v68" />
        <path pathLength={100} d="M64 38h112" />
        <circle cx="120" cy="20" r="3.5" />
        <path pathLength={100} d="M64 38l-16 32h32z" />
        <path pathLength={100} d="M176 38l-16 32h32z" />
        <rect x="96" y="88" width="48" height="10" rx="2" />
        <path pathLength={100} d="M40 90h18M182 90h18" opacity="0.6" />
      </g>
    </svg>
  );
}
