import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgePercent } from 'lucide-react';
import Breadcrumbs from '../components/Breadcrumbs';
import ProductGrid from '../components/ProductGrid';
import { WhatsAppIcon } from '../components/BrandIcons';
import { getProducts } from '../services/api';
import { discountPercent, getPrice, isOnSale } from '../utils/pricing';
import { formatPrice } from '../utils/formatters';
import { siteConfig } from '../data/siteConfig';
import { getAvailableStock } from '../utils/inventory';
import { usePageMeta } from '../hooks/usePageMeta';
import { usePageStatus } from '../hooks/usePageStatus';

const SORTS = {
  discount: { label: 'Biggest discount', fn: (a, b) => discountPercent(b) - discountPercent(a) || getPrice(a) - getPrice(b) },
  saving: { label: 'Biggest saving', fn: (a, b) => b.price - getPrice(b) - (a.price - getPrice(a)) },
  low: { label: 'Price: low to high', fn: (a, b) => getPrice(a) - getPrice(b) },
  high: { label: 'Price: high to low', fn: (a, b) => getPrice(b) - getPrice(a) }
};

const Promotions = () => {
  usePageMeta({
    title: 'Promotions & discounts',
    description:
      'Current promotions and discounted laptops, consoles, games and accessories at ACE Computers in Batroun. Pay cash or with Whish, pickup or delivery.'
  });

  const [products, setProducts] = useState([]);
  const [status, setStatus] = useState('idle');
  const [sort, setSort] = useState('discount');
  const [category, setCategory] = useState('');
  usePageStatus(status);

  useEffect(() => {
    const load = async () => {
      try {
        setStatus('loading');
        setProducts(await getProducts());
        setStatus('success');
      } catch (error) {
        console.error(error);
        setStatus('error');
      }
    };
    load();
  }, []);

  const deals = useMemo(() => products.filter((p) => isOnSale(p) && getAvailableStock(p) > 0), [products]);
  const categories = useMemo(() => [...new Set(deals.map((p) => p.category).filter(Boolean))].sort(), [deals]);
  const shown = useMemo(
    () => deals.filter((p) => !category || p.category === category).sort(SORTS[sort].fn),
    [deals, category, sort]
  );
  const best = deals.reduce((max, p) => Math.max(max, discountPercent(p)), 0);
  const totalSaving = shown.reduce((sum, p) => sum + (p.price - getPrice(p)), 0);

  return (
    <div className="container space-y-10 pb-20 pt-6 lg:space-y-12">
      <Breadcrumbs items={[{ label: 'Promotions', path: '/promotions' }]} />

      <section className="relative overflow-hidden rounded-4xl bg-sale px-6 py-10 text-white sm:px-10 lg:px-14 lg:py-14">
        <div className="relative max-w-2xl space-y-4">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em]">
            <BadgePercent className="h-3.5 w-3.5" aria-hidden="true" />
            Promotions &amp; discounts
          </p>
          <h1 className="font-display text-4xl font-medium leading-[1.05] tracking-[-0.03em] sm:text-5xl" style={{ textWrap: 'balance' }}>
            {status === 'success' && best > 0 ? `Save up to ${best}% this week.` : 'Good tech, better prices.'}
          </h1>
          <p className="max-w-lg text-lg text-white/85">
            Discounted laptops, consoles, games and accessories while stock lasts. Pay cash or with Whish, pickup or delivery in Batroun.
          </p>
        </div>
        <span
          className="pointer-events-none absolute -right-6 -top-10 hidden select-none sm:block font-display text-[14rem] font-semibold leading-none text-white/10 sm:text-[18rem]"
          aria-hidden="true"
        >
          %
        </span>
      </section>

      {status === 'loading' && (
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4" aria-label="Loading">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="aspect-[3/4] animate-pulse rounded-2xl bg-mist" />
          ))}
        </div>
      )}

      {status === 'error' && (
        <p className="rounded-2xl border border-line bg-mist p-8 text-center text-muted">
          The promotions didn&apos;t load. Refresh the page or call us on {siteConfig.phone}.
        </p>
      )}

      {status === 'success' && deals.length > 0 && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter by category">
              {['', ...categories].map((c) => (
                <button
                  key={c || 'all'}
                  type="button"
                  onClick={() => setCategory(c)}
                  aria-pressed={category === c}
                  className={`shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium transition ${
                    category === c ? 'border-ink bg-ink text-white' : 'border-line text-ink hover:border-ink'
                  }`}
                >
                  {c || 'All deals'}
                </button>
              ))}
            </div>
            <label className="flex shrink-0 items-center gap-2 text-sm text-muted">
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-full border border-line bg-white px-3 py-1.5 text-sm text-ink">
                {Object.entries(SORTS).map(([id, s]) => (
                  <option key={id} value={id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ProductGrid
            products={shown}
            title={category || 'All deals'}
            subtitle={`${shown.length} ${shown.length === 1 ? 'product' : 'products'} on sale · save ${formatPrice(totalSaving)} in total`}
          />
        </div>
      )}

      {status === 'success' && deals.length === 0 && (
        <div className="rounded-3xl border border-line p-10 text-center">
          <p className="font-display text-xl font-medium text-ink">No promotions running right now</p>
          <p className="mx-auto mt-2 max-w-md text-muted">
            New deals come up often. Have a look at our second-hand offer, or message us what you&apos;re looking for.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link to="/second-hand" className="btn-outline px-6 py-3">
              Second-hand offer
            </Link>
            <a href={`https://wa.me/${siteConfig.whatsapp}`} target="_blank" rel="noreferrer" className="btn-primary px-6 py-3">
              <WhatsAppIcon className="h-4 w-4" /> Ask on WhatsApp
            </a>
          </div>
        </div>
      )}
    </div>
  );
};

export default Promotions;
