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
import ArrivalHero from '@/components/ArrivalHero';
import FaqSection from '@/components/Faq';
import HeroCtas, { SignedOutOnly } from '@/components/HeroCtas';
import JobSections from '@/components/JobSections';
import PricingSection from '@/components/PricingSection';
import { FounderBlock, QuoteStrip } from '@/components/Proof';
import { PRICES } from '@/lib/billing';
import { FOUNDER } from '@/lib/proof';

/**
 * Tells Google and AI assistants what Searwise is (schema.org): the web app with its free price and
 * Pro, and who's behind it.
 */
const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      '@id': 'https://www.searwise.app/#app',
      name: 'Searwise',
      url: 'https://www.searwise.app/',
      description:
        'Free food cost and plate cost calculator and kitchen inventory app for restaurants: recipe costing, yield tests, inventory counts by voice, invoice scanning, temperature logs and menu pricing to your target food cost.',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any (web browser)',
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD' },
        {
          '@type': 'Offer',
          name: 'Searwise Pro',
          price: String(PRICES.searwise.monthly),
          priceCurrency: 'USD',
          priceSpecification: { '@type': 'UnitPriceSpecification', price: String(PRICES.searwise.monthly), priceCurrency: 'USD', unitText: 'month per venue' },
        },
      ],
      publisher: { '@id': 'https://www.searwise.app/#org' },
    },
    {
      '@type': 'Organization',
      '@id': 'https://www.searwise.app/#org',
      name: 'Searwise',
      url: 'https://www.searwise.app/',
      logo: 'https://www.searwise.app/apple-icon.png',
      email: FOUNDER.email,
      founder: { '@type': 'Person', name: FOUNDER.name },
    },
  ],
};

export default function Home() {
  return (
    <AuthProvider>
      <VenueProvider>
        <PlanProvider>
        <KitchenProvider>
          <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-5 py-10 sm:px-8">
            <ArrivalHero />
            <div className="arrival-replaced flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
              <header id="top" className="arrival-replaced flex scroll-mt-6 flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
                <Logo size={72} />
                <div className="flex flex-col gap-3">
                  <span className="text-xs uppercase tracking-[0.3em] text-copper">Searwise · free food cost calculator for restaurants and chefs</span>
                  <h1 className="font-serif text-5xl leading-[1.05] text-cream sm:text-6xl">What does your plate really cost?</h1>
                  <p className="max-w-xl text-muted">
                    Cost any dish, test your yields, and get the price that hits your target. No login needed. Sign in to save your work.
                  </p>
                  <HeroCtas />
                </div>
              </header>
              <div className="flex flex-col items-start gap-2 lg:items-end">
                <ContactButton place="top" />
                <AccountBar />
              </div>
            </div>

            <div id="calculator" className="arrival-replaced scroll-mt-6">
              <JoinInvite />
              <Workspace />
            </div>

            <SignedOutOnly>
              <div className="flex flex-col gap-14 border-t border-line pt-10">
                <JobSections />
                <QuoteStrip />
                <PricingSection />
                <FaqSection />
                <FounderBlock />
              </div>
            </SignedOutOnly>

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
              <Link href="/privacy" className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="privacy-link">
                Privacy
              </Link>
              {' · '}
              <Link href="/pricing" className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="pricing-link">
                Pricing
              </Link>
              {' · '}
              <Link href="/about" className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="footer-about-link">
                About
              </Link>
              {' · '}
              <Link href="/vs/marketman" className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="vs-marketman-link">
                Searwise vs MarketMan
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
