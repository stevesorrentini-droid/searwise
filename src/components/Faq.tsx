import { PRICES, PRO_TRIAL_DAYS } from '@/lib/billing';

/** Plain answers to what chefs and owners ask before they try a tool. Keep them true to the app and the Terms. */
export const FAQS: { q: string; a: string }[] = [
  {
    q: 'Is Searwise free?',
    a: 'Yes. Plate and recipe costing, sub-recipes, yield tests, pricing to a target food cost %, the menu check-up and the allergen food matrix are free, with or without an account. Searwise Pro adds invoice scanning, inventory counts, sales reports and variance, food cost by month and downloads.',
  },
  {
    q: 'How much is Searwise Pro?',
    a: `${PRICES.searwise.label}, billed monthly with no contract and no setup fee, or ${PRICES.bundle.label} together with Shakewise Pro for the bar. It starts with a ${PRO_TRIAL_DAYS}-day free trial: a card is needed to start it, and you can cancel anytime before the trial ends and pay nothing.`,
  },
  {
    q: 'Do I need an account to cost a plate?',
    a: 'No. Add each ingredient with what you pay, the pack size and the yield, and Searwise shows what the plate costs and the price to charge to hit your target food cost %. A free account saves your ingredients and dishes so they are there on every shift and every phone.',
  },
  {
    q: 'How does counting inventory by voice work?',
    a: 'Tap Start counting and walk the walk-in saying each item and how much, like "chicken breast, two cases and ten pounds; jasmine rice, one bag." Searwise matches each one to your ingredients and fills in the count for you to check. You can also type it in or print a blank count sheet.',
  },
  {
    q: 'Can it read my invoices?',
    a: 'Yes, with Pro. Upload a PDF or a photo of a Sysco, US Foods or any vendor invoice and Searwise reads each line, matches it to your ingredients and updates your prices, so every dish that uses them reprices. Check the numbers it read before you save.',
  },
  {
    q: 'Does it connect to my POS?',
    a: 'Not directly yet. Export the item sales (product mix) report from Toast, Square or any POS as Excel, CSV, PDF or a photo, and upload it. Searwise matches each item to your dishes and shows what was used against what the plates sold.',
  },
  {
    q: 'Who is Searwise for?',
    a: "Single-venue restaurants, cafés and kitchens: owners, chefs and kitchen managers who want their food cost under control and their walk-in counted fast. If you run a multi-venue group with a central kitchen, it probably isn't your tool.",
  },
  {
    q: 'Does it work on my phone?',
    a: 'Yes. Searwise runs in the browser on any phone, and you can add it to your home screen so it opens like an app.',
  },
];

/** The questions as an open list, plus FAQPage markup for search engines and AI assistants. */
export default function FaqSection() {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };
  return (
    <section className="flex flex-col gap-4" aria-labelledby="faq-heading" data-testid="faq">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
      <h2 id="faq-heading" className="font-serif text-3xl text-cream">
        Questions chefs and owners ask
      </h2>
      <div className="divide-y divide-line rounded-2xl border border-line bg-panel">
        {FAQS.map((f) => (
          <details key={f.q} className="group px-5 py-4">
            <summary className="cursor-pointer list-none text-cream marker:hidden">
              <span className="flex items-start justify-between gap-4">
                {f.q}
                <span className="text-copper transition-transform group-open:rotate-45" aria-hidden>
                  +
                </span>
              </span>
            </summary>
            <p className="mt-2 text-sm text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
