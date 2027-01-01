import Image from 'next/image';
import type { Screen } from '@/lib/screens';

/** One real screenshot of the app, with a caption that says what it shows. */
export default function Screenshot({ screen, caption }: { screen: Screen; caption: string }) {
  return (
    <figure className="flex flex-col gap-2" data-testid="screenshot">
      <Image
        src={screen.src}
        alt={screen.alt}
        width={screen.w}
        height={screen.h}
        className={'rounded-2xl border border-line ' + (screen.w < 700 ? 'mx-auto w-full max-w-sm' : 'w-full')}
        sizes="(min-width: 768px) 60vw, 100vw"
      />
      <figcaption className="text-center text-xs text-muted/70">{caption}</figcaption>
    </figure>
  );
}
