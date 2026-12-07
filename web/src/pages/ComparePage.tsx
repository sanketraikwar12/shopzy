import clsx from 'clsx';
import { ArrowDown, BadgeCheck, MapPin, Navigation, Phone, ScaleIcon, TrendingDown } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingBlock, OpenBadge, Stars } from '@/components/ui';
import { PriceFreshness, ReportPriceButton } from '@/components/PriceTrust';
import { track } from '@/lib/api';
import { directionsUrl, formatDistance, formatINR, openStateLabel } from '@/lib/format';
import { useDebounced, useDocumentMeta } from '@/lib/hooks';
import { useCatalog, usePriceComparison } from '@/lib/queries';
import { useLocation } from '@/store';

const EXAMPLES = [
  'Haircut',
  'Paneer Tikka Sandwich',
  'Tata Salt',
  'Toor Dal',
  'Mobile Screen Replacement',
  'Monthly Membership',
  'Cappuccino',
  'Atta',
];
const RADIUS_OPTIONS = [5, 10, 15, 25, 50] as const;

export function ComparePage() {
  const [params, setParams] = useSearchParams();
  const { coords, radius, label, status, detect, setRadius, clear } = useLocation();

  const input = params.get('item') ?? '';
  const catalogId = params.get('catalog') ?? undefined;
  const debounced = useDebounced(input, 400);

  const { data, isLoading, isFetching, isError, refetch } = usePriceComparison(debounced, coords, radius, catalogId);
  const { data: allCatalog = [] } = useCatalog();

  useDocumentMeta(
    debounced ? `Compare "${debounced}" prices in Bhopal | SHOPZY` : 'Compare local prices in Bhopal | SHOPZY',
    'Compare what nearby shops actually charge for the same item or service. Real listed prices, sorted cheapest first.',
  );

  const rows = data?.rows ?? [];
  const stats = data?.stats;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand-100 text-brand-600">
          <ScaleIcon className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink-900">Compare prices near you</h1>
        <p className="mx-auto mt-2 max-w-xl text-ink-500">
          Choose the same brand, size or service specification to compare listed prices fairly.
        </p>
      </header>

      <div className="mx-auto mt-6 max-w-2xl">
        <label htmlFor="compare-input" className="sr-only">
          Item or service to compare
        </label>
        <input
          id="compare-input"
          type="search"
          value={input}
          onChange={(e) => {
            const next = new URLSearchParams(params);
            next.delete('catalog');
            if (e.target.value) next.set('item', e.target.value);
            else next.delete('item');
            setParams(next, { replace: true });
          }}
          placeholder="e.g. Haircut, Cappuccino, Monthly Membership…"
          className="input py-3.5 text-base"
          autoFocus
        />

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <span className="text-xs text-ink-400">Try:</span>
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => {
                setParams(new URLSearchParams({ item: example }), { replace: true });
              }}
              className="rounded-full bg-ink-100 px-3 py-1 text-xs text-ink-600 transition hover:bg-brand-100 hover:text-brand-700"
            >
              {example}
            </button>
          ))}
        </div>

        {!coords && (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-xs text-amber-700">
            <MapPin size={12} aria-hidden />
            Showing all listed locations. <button type="button" className="underline" disabled={status === 'locating'} onClick={() => void detect()}>Use my location</button>
          </p>
        )}
        {coords && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-center text-xs text-ink-500">
            <span>
              Within {radius} km of {status === 'denied' ? 'Bhopal city centre' : label}
              {status === 'denied' ? ' (location unavailable)' : ''}.
            </span>
            <label htmlFor="compare-radius" className="sr-only">
              Search radius
            </label>
            <select
              id="compare-radius"
              value={radius}
              onChange={(event) => setRadius(Number(event.target.value))}
              className="rounded-lg border border-ink-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-xs text-ink-700 dark:text-slate-200"
            >
              {RADIUS_OPTIONS.map((km) => (
                <option key={km} value={km}>
                  {km} km
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={clear}
              className="text-brand-600 dark:text-brand-400 hover:underline"
            >
              Show all locations
            </button>
          </div>
        )}
        {data && !isError && input === debounced && data.catalogOptions.length > 0 && <div className="mt-5">
          <label htmlFor="comparison-catalog" className="label">Choose the exact item or service</label>
          <select id="comparison-catalog" className="input" value={data.selectedCatalog?.id ?? ''} onChange={(event) => {
            const next = new URLSearchParams(params);
            if (event.target.value) next.set('catalog', event.target.value); else next.delete('catalog');
            setParams(next, { replace: true });
          }}>
            <option value="">Select brand, size or service variant</option>
            {data.catalogOptions.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </div>}
        {data?.selectedCatalog && !isError && input === debounced && <p className="mt-3 text-sm text-ink-600">Comparing: <strong>{data.selectedCatalog.label}</strong><br />{data.selectedCatalog.variant}. Prices supplied by shop owners.</p>}
      </div>

      {/* --- Results ----------------------------------------------------- */}
      <div className="mt-8">
        {debounced.trim().length < 2 ? (
          <div className="space-y-6">
            <EmptyState
              icon={<ScaleIcon className="size-8" />}
              title="Start typing to compare"
              description="Enter at least 2 characters or pick an item from the shared catalog below."
            />
            {allCatalog.length > 0 && (
              <section aria-label="Comparable catalog items">
                <h2 className="mb-3 text-sm font-semibold text-ink-700 dark:text-slate-300">
                  Browse comparable items ({allCatalog.length})
                </h2>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {allCatalog.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() =>
                        setParams(new URLSearchParams({ item: entry.name, catalog: entry.id }), { replace: true })
                      }
                      className="card p-3.5 text-left transition hover:border-brand-400 hover:shadow-sm"
                    >
                      <p className="text-sm font-semibold text-ink-900 dark:text-slate-100">{entry.label}</p>
                      <p className="mt-0.5 text-xs text-ink-500 dark:text-slate-400">{entry.variant}</p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : isLoading || input !== debounced ? (
          <LoadingBlock label="Comparing prices…" />
        ) : isError ? (
          <ErrorState message="Could not load price comparisons. Please try again." onRetry={() => void refetch()} />
        ) : !data?.selectedCatalog ? (
          <EmptyState
            title={data?.catalogOptions.length ? 'Choose an exact item above' : 'No catalog item matches yet'}
            description="Different brands, sizes and services are compared separately. You can still browse custom items on shop pages."
            action={
              data?.catalogOptions.length ? (
                <div className="mt-2 flex flex-wrap justify-center gap-2">
                  {data.catalogOptions.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        const next = new URLSearchParams(params);
                        next.set('catalog', entry.id);
                        setParams(next, { replace: true });
                      }}
                      className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-semibold text-brand-700 transition hover:bg-brand-100"
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
              ) : (
                <Link to={`/search?q=${encodeURIComponent(debounced.trim())}`} className="btn-primary btn-md">
                  Search shops for "{debounced.trim()}"
                </Link>
              )
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ScaleIcon className="size-8" />}
            title={`No shop nearby lists "${data.selectedCatalog.label}"`}
            description="No available prices match this exact specification in the selected area. Try expanding the radius or viewing all locations."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {coords && radius < 25 && (
                  <button type="button" onClick={() => setRadius(25)} className="btn-primary btn-md">
                    Expand to 25 km
                  </button>
                )}
                {coords && (
                  <button type="button" onClick={clear} className="btn-secondary btn-md">
                    Show all locations
                  </button>
                )}
                <Link to="/search" className="btn-secondary btn-md">
                  Browse all shops
                </Link>
              </div>
            }
          />
        ) : (
          <>
            {stats && stats.count > 1 && (
              <div className="mb-5 grid gap-3 sm:grid-cols-4">
                <StatTile label="Cheapest" value={formatINR(stats.min)} accent="emerald" />
                <StatTile label="Average" value={formatINR(stats.avg)} />
                <StatTile label="Most expensive" value={formatINR(stats.max)} accent="rose" />
                <StatTile
                  label="You could save"
                  value={formatINR(stats.max - stats.min)}
                  accent="brand"
                  icon={<TrendingDown size={14} aria-hidden />}
                />
              </div>
            )}

            <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-ink-500">
              <span className="inline-flex items-center gap-1.5">
                <ArrowDown size={14} aria-hidden />
                Showing {rows.length} of {stats?.count} matching shop{stats?.count === 1 ? '' : 's'}, cheapest first. Statistics cover all matching shops.
              </span>
              {isFetching && <span className="text-ink-400">· updating…</span>}
              {coords && rows.length === 1 && radius < 25 && (
                <button
                  type="button"
                  onClick={() => setRadius(25)}
                  className="text-xs font-medium text-brand-600 hover:underline"
                >
                  Expand radius to 25 km to compare more shops
                </button>
              )}
            </p>

            <ol className="space-y-3">
              {rows.map((row, index) => (
                <li
                  key={`${row.shop.id}-${row.item.id}`}
                  className={clsx(
                    'card flex flex-col gap-4 p-5 sm:flex-row sm:items-center',
                    row.isCheapest && 'ring-2 ring-emerald-400',
                  )}
                >
                  <span
                    className={clsx(
                      'grid size-9 shrink-0 place-items-center rounded-xl text-sm font-bold',
                      row.isCheapest ? 'bg-emerald-100 text-emerald-700' : 'bg-ink-100 text-ink-500',
                    )}
                    aria-hidden
                  >
                    {index + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/shop/${row.shop.slug}`}
                      className="flex items-center gap-1.5 font-semibold text-ink-900 hover:text-brand-700"
                    >
                      {row.shop.name}
                      {row.shop.isVerified && <BadgeCheck size={15} className="text-brand-600" aria-label="Verified" />}
                    </Link>

                    <p className="mt-0.5 truncate text-sm text-ink-500">
                      {row.item.name}
                      {row.item.unit && <span className="text-ink-400"> · {row.item.unit}</span>}
                    </p>
                    <PriceFreshness confirmedAt={row.item.priceConfirmedAt} />
                    <ReportPriceButton shopId={row.shop.id} itemId={row.item.id} itemName={row.item.name} />

                    <div className="mt-2 flex flex-wrap items-center gap-2.5 text-xs">
                      {row.shop.ratings.total > 0 && <Stars value={row.shop.ratings.average} size={12} showValue />}
                      <OpenBadge isOpen={row.shop.isOpenNow} label={openStateLabel(row.shop.openState.reason)} />
                      {row.shop.distanceKm !== undefined && (
                        <span className="inline-flex items-center gap-1 text-ink-500">
                          <MapPin size={11} aria-hidden />
                          {formatDistance(row.shop.distanceKm)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 sm:flex-col sm:items-end sm:gap-1">
                    <div className="text-right">
                      <p className={clsx('text-2xl font-bold', row.isCheapest ? 'text-emerald-600' : 'text-ink-900')}>
                        {formatINR(row.item.price)}
                      </p>
                      {row.isCheapest ? (
                        <span className="chip bg-emerald-100 text-emerald-800">Best price</span>
                      ) : stats && row.item.price > stats.min ? (
                        <p className="text-xs text-ink-400">
                          +{formatINR(row.item.price - stats.min)} vs cheapest
                        </p>
                      ) : null}
                    </div>

                    <div className="ml-auto flex gap-1.5 sm:ml-0">
                      <a
                        href={`tel:+91${row.shop.phone}`}
                        onClick={() => track(row.shop.id, 'call_click')}
                        className="btn-secondary btn-sm"
                        aria-label={`Call ${row.shop.name}`}
                      >
                        <Phone size={14} aria-hidden />
                      </a>
                      <a
                        href={directionsUrl(row.shop.location.coordinates, row.shop.name)}
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={() => track(row.shop.id, 'direction_click')}
                        className="btn-secondary btn-sm"
                        aria-label={`Directions to ${row.shop.name}`}
                      >
                        <Navigation size={14} aria-hidden />
                      </a>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  accent,
  icon,
}: {
  label: string;
  value: string;
  accent?: 'emerald' | 'rose' | 'brand';
  icon?: React.ReactNode;
}) {
  const accents = {
    emerald: 'text-emerald-600',
    rose: 'text-rose-600',
    brand: 'text-brand-600',
  };

  return (
    <div className="card px-4 py-3">
      <p className="flex items-center gap-1 text-xs text-ink-500">
        {icon}
        {label}
      </p>
      <p className={clsx('mt-1 text-xl font-bold', accent ? accents[accent] : 'text-ink-900')}>{value}</p>
    </div>
  );
}
