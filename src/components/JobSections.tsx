import Image from 'next/image';

/**
 * What else Searwise does, as the jobs a kitchen does with it (not the app's tab names). Each has a
 * screenshot of the real app with example data (public/screens, retaken with
 * `npx playwright test -c screens.config.ts` when the screens change).
 */
const JOBS: {
  id: string;
  title: string;
  body: string;
  points: string[];
  shot: string;
  w: number;
  h: number;
  alt: string;
  pro?: boolean;
}[] = [
  {
    id: 'price-the-menu',
    title: 'Price the menu at your target food cost',
    body: 'Put in what you pay for each ingredient and Searwise works out what every plate, sauce and sub-recipe costs after trim and yield, and the lowest price that keeps you at your target food cost %. When a vendor changes a price, every dish that uses it reprices.',
    points: ['Cost per plate, after yield', 'The price to charge at your target %', 'The menu check-up flags dishes priced under target'],
    shot: '/screens/price-the-menu.png',
    w: 576,
    h: 888,
    alt: 'Searwise costing a plate: each ingredient after yield, the plate cost and the price to charge at the target food cost %',
  },
  {
    id: 'count-by-voice',
    title: 'Count the walk-in by voice',
    body: 'Walk the shelves and say it out loud: "chicken thighs, three cases and ten pounds; jasmine rice, one bag." Searwise fills in full cases and loose amounts, values the count, and turns your pars into an order list.',
    points: ['Full cases plus loose pounds, quarts or each', 'Stock value by category', 'An order list from your pars, split by vendor'],
    shot: '/screens/count-by-voice.png',
    w: 868,
    h: 620,
    alt: 'Searwise inventory count: ingredients by storage area with full cases, loose amounts and the count value',
    pro: true,
  },
  {
    id: 'see-whats-missing',
    title: "See what's missing against your sales reports",
    body: 'Is it portioning, waste, or did the price go up? Upload the sales report from your POS and Searwise shows what was used against what the plates sold, ingredient by ingredient, biggest dollar gap first. Logged waste comes out of the gap.',
    points: ['Variance by ingredient, in dollars', 'Food cost % by month', 'Price alerts when an invoice price rises'],
    shot: '/screens/see-whats-missing.png',
    w: 836,
    h: 330,
    alt: 'Searwise variance: what each ingredient used against what the plates sold explain',
    pro: true,
  },
];

export default function JobSections() {
  return (
    <section className="flex flex-col gap-10" aria-labelledby="jobs-heading" data-testid="jobs">
      <h2 id="jobs-heading" className="font-serif text-4xl text-cream">
        What kitchens use it for
      </h2>
      {JOBS.map((job, i) => (
        <article key={job.id} id={job.id} className="grid items-center gap-6 md:grid-cols-2" data-testid={`job-${job.id}`}>
          <div className={'flex flex-col gap-3 ' + (i % 2 ? 'md:order-2' : '')}>
            <h3 className="flex flex-wrap items-center gap-2 font-serif text-3xl text-cream">
              {job.title}
              {job.pro && (
                <span className="rounded-full border border-copper/60 px-2 py-0.5 font-sans text-[11px] uppercase tracking-wider text-copper">Pro</span>
              )}
            </h3>
            <p className="text-muted">{job.body}</p>
            <ul className="flex flex-col gap-1 text-sm text-cream">
              {job.points.map((p) => (
                <li key={p}>· {p}</li>
              ))}
            </ul>
          </div>
          <figure className="flex flex-col gap-2">
            <Image
              src={job.shot}
              alt={job.alt}
              width={job.w}
              height={job.h}
              className={'rounded-2xl border border-line ' + (job.w < 700 ? 'mx-auto w-full max-w-sm' : 'w-full')}
              sizes="(min-width: 768px) 50vw, 100vw"
            />
            <figcaption className="text-center text-xs text-muted/70">Example kitchen, example numbers</figcaption>
          </figure>
        </article>
      ))}
    </section>
  );
}
