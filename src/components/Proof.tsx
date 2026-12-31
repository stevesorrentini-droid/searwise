import Link from 'next/link';
import { FOUNDER, QUOTES } from '@/lib/proof';

/** Customer quotes. Renders nothing until real ones are added to lib/proof.ts. */
export function QuoteStrip() {
  if (QUOTES.length === 0) return null;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="quotes-heading" data-testid="quotes">
      <h2 id="quotes-heading" className="font-serif text-3xl text-cream">
        From the kitchen
      </h2>
      <div className="grid gap-4 md:grid-cols-3">
        {QUOTES.slice(0, 3).map((q) => (
          <figure key={q.name + q.role} className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-5">
            <blockquote className="text-cream">“{q.text}”</blockquote>
            <figcaption className="text-sm text-muted">
              {q.name}, {q.role}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Initials() {
  const initials = FOUNDER.name
    .split(' ')
    .map((w) => w[0])
    .join('');
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-copper/60 font-serif text-xl text-copper" aria-hidden>
      {initials}
    </span>
  );
}

/** Who runs Searwise: a name, a face (once there's a photo), why it exists, and how to reach him. */
export function FounderBlock({ withAboutLink = true }: { withAboutLink?: boolean }) {
  return (
    <div className="flex items-start gap-4 rounded-2xl border border-line bg-panel p-5" data-testid="founder">
      {FOUNDER.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={FOUNDER.photo} alt={FOUNDER.name} width={56} height={56} className="h-14 w-14 shrink-0 rounded-full object-cover" />
      ) : (
        <Initials />
      )}
      <div className="flex flex-col gap-1 text-sm">
        <p className="text-cream">Run by {FOUNDER.name}</p>
        <p className="text-muted">{FOUNDER.why}</p>
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          <a href={`mailto:${FOUNDER.email}`} className="inline-flex min-h-6 items-center text-copper underline">
            Email Steven
          </a>
          {FOUNDER.links.map((l) => (
            <a key={l.href} href={l.href} rel="me noopener" target="_blank" className="inline-flex min-h-6 items-center text-copper underline">
              {l.label}
            </a>
          ))}
          {withAboutLink && (
            <Link href="/about" className="inline-flex min-h-6 items-center text-copper underline" data-testid="about-link">
              Why Searwise exists
            </Link>
          )}
        </p>
      </div>
    </div>
  );
}
