import { ArrowLeftRight, BookOpen, ChartLine, LayoutGrid, Moon, Search, Sun, Wallet } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';

import { Wordmark } from './components/Wordmark';
import { PageSkeleton } from './components/ui';
import { WalletControl, WalletDialog } from './components/wallet';
import { deployment } from './config';
import { MarketPage } from './pages/Market';
import { NotDeployed, NotFound } from './pages/Notices';
import { returnTo, useRoute } from './route';
import { toggleTheme, useTheme } from './theme';

const load = {
  trade: () => import('./pages/Trade'),
  portfolio: () => import('./pages/Portfolio'),
  funds: () => import('./pages/Funds'),
  position: () => import('./pages/Position'),
  protocol: () => import('./pages/Protocol'),
  operator: () => import('./pages/Operator'),
  start: () => import('./pages/Start'),
  try: () => import('./pages/Try'),
  palette: () => import('./components/CommandPalette'),
};
const TradePage = lazy(load.trade);
const PortfolioPage = lazy(load.portfolio);
const FundsPage = lazy(load.funds);
const PositionPage = lazy(load.position);
const ProtocolPage = lazy(load.protocol);
const OperatorPage = lazy(load.operator);
const StartPage = lazy(load.start);
const TryPage = lazy(load.try);
const CommandPalette = lazy(load.palette);
const Toaster = lazy(() => import('sonner').then((module) => ({ default: module.Toaster })));

const NAV = [
  ['', 'Market', ChartLine],
  ['trade', 'Trade', ArrowLeftRight],
  ['portfolio', 'Portfolio', LayoutGrid],
  ['funds', 'Funds', Wallet],
  ['protocol', 'Protocol', BookOpen],
] as const;
const PARENT: Record<string, string> = { market: '', position: 'portfolio', operator: 'protocol', start: '', try: 'protocol' };
const TITLES: Record<string, string> = {
  '': 'Market',
  market: 'Market',
  trade: 'Trade',
  portfolio: 'Portfolio',
  funds: 'Funds',
  position: 'Position',
  protocol: 'Protocol',
  operator: 'Operator tools',
  start: 'Start in 3 steps',
  try: 'Try to read this trade',
};

const Mark = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="var(--ink)" />
    <g fill="var(--on-ink)">
      <path d="M16 7a9 9 0 0 0 0 18z" />
      {[9.4, 13.8, 18.2, 22.6].map((y) => (
        <circle key={y} cx="19" cy={y} r="1.35" />
      ))}
      {[13.8, 18.2].map((y) => (
        <circle key={y} cx="23" cy={y} r="1.1" />
      ))}
    </g>
  </svg>
);

function page(name: string, argument: string | undefined): ReactNode {
  if (!(name in TITLES)) return <NotFound />;
  if (name === 'protocol') return <ProtocolPage />;
  if (!deployment) return <NotDeployed />;
  switch (name) {
    case 'trade':
      return <TradePage marketId={argument} />;
    case 'portfolio':
      return <PortfolioPage />;
    case 'funds':
      return <FundsPage key={argument} focus={argument} />;
    case 'operator':
      return <OperatorPage />;
    case 'start':
      return <StartPage />;
    case 'try':
      return <TryPage />;
    case 'position':
      return argument && /^\d{1,18}$/.test(argument) ? <PositionPage key={argument} id={BigInt(argument)} /> : <NotFound />;
    default:
      return <MarketPage focus={argument} />;
  }
}

export function App() {
  const [name, argument] = useRoute();
  const theme = useTheme();
  const [searching, setSearching] = useState(false);
  const [paletteLoaded, setPaletteLoaded] = useState(false);
  const section = name === 'market' ? '' : name;
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const openSearch = () => {
    setPaletteLoaded(true);
    setSearching(true);
  };

  useEffect(() => {
    document.title = `${TITLES[name] ?? 'Page not found'} | Obsura Finance`;
  }, [name]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // A new page starts at the top, for eyes and for screen readers, unless the link asked for one field.
    const field = document.activeElement;
    if (field && field !== main.current && main.current?.contains(field)) {
      field.scrollIntoView({ block: 'center' });
      return;
    }
    scrollTo(0, returnTo());
    main.current?.focus({ preventScroll: true });
    // Choosing another market keeps your place.
  }, [section]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setPaletteLoaded(true);
        setSearching((open) => !open);
      }
    };
    addEventListener('keydown', onKey);
    const timer = setTimeout(() => Object.values(load).forEach((fetchPage) => void fetchPage()), 2_500);
    return () => {
      removeEventListener('keydown', onKey);
      clearTimeout(timer);
    };
  }, []);

  const current = PARENT[name] ?? name;
  return (
    <div className="shell">
      <a
        className="button skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <WalletDialog />
      <header>
        <div className="topbar">
          <a className="brand" href="#/" aria-label="Obsura, market">
            <Mark />
            <Wordmark />
          </a>
          <nav className="nav" aria-label="Main">
            {NAV.map(([path, label, Icon]) => (
              <a key={path} href={`#/${path}`} aria-current={current === path ? 'page' : undefined}>
                <Icon aria-hidden="true" />
                {label}
              </a>
            ))}
          </nav>
          <div className="tools">
            <button className="icon-button" onClick={openSearch} aria-label="Search pages and actions" title="Search (Ctrl K)">
              <Search aria-hidden="true" />
            </button>
            <button className="icon-button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
              {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            </button>
            <WalletControl />
          </div>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        <Suspense fallback={<PageSkeleton />}>{page(name, argument)}</Suspense>
      </main>
      {paletteLoaded && <Suspense>{<CommandPalette open={searching} onOpenChange={setSearching} />}</Suspense>}
      <Suspense>
        <Toaster
          theme={theme}
          position="bottom-right"
          mobileOffset={{ bottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
          duration={6_000}
          toastOptions={{
            style: {
              fontFamily: 'var(--sans)',
              borderRadius: 'var(--r-inset)',
              background: 'var(--inset)',
              borderColor: 'var(--control)',
              color: 'var(--ink)',
            },
          }}
        />
      </Suspense>
    </div>
  );
}
