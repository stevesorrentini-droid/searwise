import Link from 'next/link';
import AccountBar from '@/components/AccountBar';
import { AuthProvider } from '@/components/AuthProvider';
import ContactButton from '@/components/ContactButton';
import HelpAgent from '@/components/HelpAgent';
import InstallButton from '@/components/InstallButton';
import JoinInvite from '@/components/JoinInvite';
import { KitchenProvider } from '@/components/KitchenProvider';
import Logo from '@/components/Logo';
import { PlanProvider } from '@/components/PlanProvider';
import { VenueProvider } from '@/components/VenueProvider';
import Workspace from '@/components/Workspace';

/** Tells Google what Searwise is: a free web app for kitchens (schema.org, for search results). */
const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'Searwise',
  url: 'https://www.searwise.app/',
  description:
    'Free food cost and plate cost calculator and kitchen inventory app: recipe costing, yield tests, inventory counts, invoice scanning, temperature logs and menu pricing to your target food cost.',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Any (web browser)',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
};

export default function Home() {
  return (
    <AuthProvider>
      <VenueProvider>
        <PlanProvider>
        <KitchenProvider>
          <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-5 py-10 sm:px-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
              <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
                <Logo size={72} />
                <div className="flex flex-col gap-1">
                  <span className="text-xs uppercase tracking-[0.3em] text-copper">Free plate costing</span>
                  <h1 className="font-serif text-5xl italic text-cream sm:text-6xl">Searwise</h1>
                  <p className="max-w-xl text-muted">
                    Know what every plate costs. Cost any dish, test your yields, and get the price that hits your target. No
                    login needed. Sign in to save your work.
                  </p>
                </div>
              </header>
              <div className="flex flex-col items-start gap-2 lg:items-end">
                <ContactButton place="top" />
                <AccountBar />
              </div>
            </div>

            <div>
              <JoinInvite />
              <Workspace />
            </div>

            <footer className="mt-auto border-t border-line pt-6 text-xs text-muted/80">
              Example prices are for illustration only. Enter your own invoice prices for real numbers. A sister app to{' '}
              <a href="https://www.shakewise.app" className="inline-flex min-h-6 items-center underline hover:text-cream">
                Shakewise
              </a>
              . Questions or a demo for your kitchen? <ContactButton place="bottom" />
              {' · '}
              <Link href="/terms" className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="terms-link">
                Terms
              </Link>
              {' · '}
              <InstallButton app="Searwise" />
              <p className="mt-3 max-w-3xl leading-relaxed" data-testid="about-searwise">
                Searwise is a free food cost calculator and kitchen inventory app for restaurants and chefs: plate and recipe costing,
                sub-recipes and batch costing, yield tests, menu pricing to your target food cost %, kitchen inventory counts by voice, invoice
                scanning, par levels and order lists, allergen matrix, prep lists and labels, and temperature logs. For the bar, its sister
                app Shakewise is a free pour cost calculator.
              </p>
            </footer>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />
          </main>
          <HelpAgent />
        </KitchenProvider>
        </PlanProvider>
      </VenueProvider>
    </AuthProvider>
  );
}
