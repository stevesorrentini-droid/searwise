/** The Searwise skillet mark: a pan over a row of copper flames, inside a copper ring. */
export default function Logo({ size = 56, ring = true }: { size?: number; ring?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1080 1080" aria-hidden="true">
      {ring && <circle cx="540" cy="540" r="410" fill="none" stroke="var(--color-copper)" strokeWidth="28" />}
      <path
        d="M 276 470 L 304 566 Q 310 584 330 584 L 610 584 Q 630 584 636 566 L 664 470"
        fill="none"
        stroke="var(--color-cream)"
        strokeWidth="32"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <line x1="258" y1="470" x2="682" y2="470" stroke="var(--color-cream)" strokeWidth="32" strokeLinecap="round" />
      <line x1="676" y1="492" x2="812" y2="452" stroke="var(--color-cream)" strokeWidth="44" strokeLinecap="round" />
      <g transform="translate(-82 0)" fill="var(--color-copper)">
        <path d="M 400 700 C 384 676 396 656 410 640 C 412 660 426 664 430 680 C 434 696 418 712 400 700 Z" />
        <path d="M 470 708 C 448 676 462 646 482 624 C 486 652 504 658 510 680 C 516 702 494 724 470 708 Z" />
        <path d="M 540 712 C 516 676 532 640 556 614 C 560 646 580 654 586 680 C 592 706 566 730 540 712 Z" />
        <path d="M 614 708 C 592 676 606 646 626 624 C 630 652 648 658 654 680 C 660 702 638 724 614 708 Z" />
        <path d="M 684 700 C 668 676 680 656 694 640 C 696 660 710 664 714 680 C 718 696 702 712 684 700 Z" />
      </g>
    </svg>
  );
}
