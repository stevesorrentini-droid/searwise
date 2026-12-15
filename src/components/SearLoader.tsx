'use client';

/**
 * The loader for uploads and reads (Shakewise pours a pint; Searwise sears): a steak in a copper pan
 * over a flame. It sizzles, flips and steams until the work is done. With "reduce motion" on, the
 * pan sits still. Styles: .sear-* in globals.css.
 */
export default function SearLoader({
  label,
  hint,
  size = 'lg',
  testId,
}: {
  /** What's happening: "Reading your invoice…" */
  label?: string;
  /** A second, quieter line: how long it usually takes. */
  hint?: string;
  /** lg: on its own in a panel; sm: beside a button. */
  size?: 'lg' | 'sm';
  testId?: string;
}) {
  const px = size === 'lg' ? 96 : 48;
  const pan = (
    <svg width={px} height={px * 0.8} viewBox="0 0 100 80" aria-hidden="true" className="sear shrink-0" data-testid="sear-loader">
      {/* Steam, rising off the steak. */}
      <g fill="none" stroke="#efe6d2" strokeWidth="2" strokeLinecap="round">
        <path className="sear-steam sear-steam-1" d="M30 30 C26 24 34 20 30 14" />
        <path className="sear-steam sear-steam-2" d="M44 28 C40 22 48 18 44 12" />
        <path className="sear-steam sear-steam-3" d="M58 30 C54 24 62 20 58 14" />
      </g>

      {/* The steak: flips over in the pan. */}
      <g className="sear-steak">
        <rect x="26" y="38" width="36" height="12" rx="6" fill="#8a3b1f" />
        <rect x="26" y="38" width="36" height="5" rx="2.5" fill="#a5512c" />
        {/* Grill marks */}
        <path d="M33 40 L37 48 M41 40 L45 48 M49 40 L53 48" stroke="#4a1d0e" strokeWidth="1.6" strokeLinecap="round" />
      </g>

      {/* Sizzle: little pops at the pan's edge. */}
      <circle className="sear-pop sear-pop-1" cx="22" cy="49" r="1.3" fill="#f3d9a6" />
      <circle className="sear-pop sear-pop-2" cx="67" cy="48" r="1.1" fill="#f3d9a6" />

      {/* The pan */}
      <path d="M14 50 L74 50 L70 58 Q69 60 66 60 L22 60 Q19 60 18 58 Z" fill="#c07a4a" />
      <path d="M14 50 L74 50" stroke="#e0a477" strokeWidth="2" strokeLinecap="round" />
      <rect x="73" y="51" width="22" height="4" rx="2" fill="#5d4535" />

      {/* The flame */}
      <g className="sear-flame">
        <path d="M34 72 Q31 66 36 62 Q36 67 39 68 Q41 64 40 61 Q46 66 43 72 Z" fill="#e8892c" />
        <path d="M46 72 Q43 66 48 61 Q48 66 51 67 Q53 64 52 61 Q58 66 55 72 Z" fill="#f2a93b" />
        <path d="M37 72 Q37 69 40 67 Q41 70 43 70 Q43 72 42 72 Z M49 72 Q49 69 52 67 Q53 70 55 70 Q55 72 54 72 Z" fill="#fbd27a" />
      </g>
      <rect x="28" y="72" width="34" height="3" rx="1.5" fill="#3b3430" />
    </svg>
  );

  if (!label) return pan;
  return (
    <div
      role="status"
      aria-live="polite"
      className={size === 'lg' ? 'flex flex-col items-center gap-3 py-4 text-center' : 'flex items-center gap-3'}
      data-testid={testId}
    >
      {pan}
      <div className={size === 'lg' ? 'flex flex-col items-center gap-1' : 'flex flex-col gap-0.5'}>
        <p className={size === 'lg' ? 'text-cream' : 'text-sm text-cream'}>{label}</p>
        {hint && <p className={size === 'lg' ? 'text-sm text-muted' : 'text-xs text-muted'}>{hint}</p>}
      </div>
    </div>
  );
}
