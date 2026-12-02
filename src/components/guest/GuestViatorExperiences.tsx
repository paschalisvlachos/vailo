import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ExternalLink,
  Filter,
  Loader2,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { openExternalUrl } from '../../lib/geocoding';
import {
  viatorBookingCapabilities,
  viatorBookingUrl,
  viatorProductCoverUrl,
  viatorProductCurrency,
  viatorProductFromPrice,
  viatorSearchProducts,
  type ViatorProductSummary,
} from '../../lib/viatorPartner';
import { guestSubviewPositionClass } from '../../lib/guestPortalLayers';
import GuestViatorBookingSheet from './GuestViatorBookingSheet';

type Props = {
  destinationId: string;
  currency?: string;
  language?: string;
  isMobileFramePreview?: boolean;
  onOverlayOpenChange?: (open: boolean) => void;
};

type SortMode = 'DEFAULT' | 'PRICE_ASC' | 'PRICE_DESC' | 'RATING';

export default function GuestViatorExperiences({
  destinationId,
  currency = 'EUR',
  language = 'en-US',
  isMobileFramePreview = false,
  onOverlayOpenChange,
}: Props) {
  const [products, setProducts] = useState<ViatorProductSummary[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('DEFAULT');
  const [freeCancelOnly, setFreeCancelOnly] = useState(false);
  const [selected, setSelected] = useState<ViatorProductSummary | null>(null);
  const [handoff, setHandoff] = useState<ViatorProductSummary | null>(null);
  const [bookingProduct, setBookingProduct] = useState<ViatorProductSummary | null>(null);
  const [nativeBooking, setNativeBooking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void viatorBookingCapabilities().then((caps) => {
      if (!cancelled) setNativeBooking(Boolean(caps.nativeBooking && caps.configured));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    onOverlayOpenChange?.(Boolean(selected || handoff || bookingProduct));
  }, [selected, handoff, bookingProduct, onOverlayOpenChange]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      setError('');
      try {
        const sorting =
          sortMode === 'PRICE_ASC'
            ? { sort: 'PRICE', order: 'ASCENDING' }
            : sortMode === 'PRICE_DESC'
              ? { sort: 'PRICE', order: 'DESCENDING' }
              : sortMode === 'RATING'
                ? { sort: 'TRAVELER_RATING', order: 'DESCENDING' }
                : { sort: 'DEFAULT' };
        const result = await viatorSearchProducts({
          destination: destinationId,
          currency,
          language,
          start: 1,
          count: 12,
          sort: sorting.sort,
          order: sorting.order,
          flags: freeCancelOnly ? ['FREE_CANCELLATION'] : undefined,
        });
        if (cancelled) return;
        setProducts(result.products);
        setTotalCount(result.totalCount);
      } catch (err) {
        if (cancelled) return;
        setProducts([]);
        setTotalCount(0);
        setError(err instanceof Error ? err.message : 'Could not load partner experiences.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [destinationId, currency, language, sortMode, freeCancelOnly]);

  const overlayClass = guestSubviewPositionClass(isMobileFramePreview);

  const title = useMemo(() => {
    if (totalCount > 0) return `Partner experiences · ${totalCount}`;
    return 'Partner experiences';
  }, [totalCount]);

  const startBooking = (product: ViatorProductSummary) => {
    setSelected(null);
    if (nativeBooking) {
      setHandoff(null);
      setBookingProduct(product);
      return;
    }
    setBookingProduct(null);
    setHandoff(product);
  };

  const confirmHandoff = () => {
    if (!handoff) return;
    const url = viatorBookingUrl(handoff);
    if (!url) return;
    openExternalUrl(url);
    setHandoff(null);
  };

  return (
    <section className="pt-2">
      <div className="mb-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#C5A059] mb-1 flex items-center gap-1.5">
          <Sparkles size={12} /> Via Viator
        </p>
        <h3 className="text-[15px] font-semibold text-[#0A2F32]">{title}</h3>
        <p className="text-[12px] text-[#7A7266] mt-1 leading-snug">
          {nativeBooking
            ? 'Live catalog for this area. Book in the portal — payment stays with Viator (partner commission only).'
            : 'Live catalog for this area. Book with the operator through Viator — Vailo earns a partner commission only.'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9A9186] uppercase tracking-wide">
          <Filter size={12} /> Filters
        </span>
        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as SortMode)}
          className="rounded-full bg-white border border-[#E5E0D8] text-[#0A2F32] text-xs px-3 py-1.5"
        >
          <option value="DEFAULT">Featured</option>
          <option value="PRICE_ASC">Price ↑</option>
          <option value="PRICE_DESC">Price ↓</option>
          <option value="RATING">Top rated</option>
        </select>
        <button
          type="button"
          onClick={() => setFreeCancelOnly((v) => !v)}
          className={`rounded-full text-xs px-3 py-1.5 border transition-colors ${
            freeCancelOnly
              ? 'bg-[#C5A059]/15 border-[#C5A059]/45 text-[#0A2F32] font-semibold'
              : 'bg-white border-[#E5E0D8] text-[#5C564C]'
          }`}
        >
          Free cancellation
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-[#7A7266] text-sm">
          <Loader2 size={18} className="animate-spin" /> Loading experiences…
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm text-[#7A7266]">
          {error}
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm text-[#7A7266]">
          No partner experiences for this area yet.
        </div>
      ) : (
        <div className="grid gap-2.5">
          {products.map((product) => {
            const cover = viatorProductCoverUrl(product);
            const price = viatorProductFromPrice(product);
            const cur = viatorProductCurrency(product, currency);
            const rating = product.reviews?.combinedAverageRating;
            const reviews = product.reviews?.totalReviews;
            return (
              <button
                key={product.productCode}
                type="button"
                onClick={() => setSelected(product)}
                className="flex gap-3 rounded-2xl border border-[#EEEAE3] bg-white overflow-hidden text-left shadow-[0_6px_18px_-14px_rgba(10,47,50,0.28)] hover:border-[#C5A059]/45 transition-colors"
              >
                {cover ? (
                  <img src={cover} alt="" className="h-24 w-28 object-cover shrink-0" />
                ) : (
                  <div className="h-24 w-28 bg-[#F1EDE5] shrink-0 flex items-center justify-center">
                    <Sparkles size={18} className="text-[#C5A059]/70" />
                  </div>
                )}
                <div className="min-w-0 flex-1 py-2.5 pr-3">
                  <p className="text-sm font-semibold text-[#0A2F32] leading-snug line-clamp-2">
                    {product.title || product.productCode}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7A7266]">
                    {rating != null ? (
                      <span className="inline-flex items-center gap-1">
                        <Star size={11} className="text-[#C5A059]" />
                        {rating.toFixed(1)}
                        {reviews != null ? ` · ${reviews}` : ''}
                      </span>
                    ) : null}
                    {price != null ? (
                      <span className="font-semibold text-[#0A2F32]">
                        from {cur} {Math.round(price)}
                      </span>
                    ) : null}
                    {product.flags?.includes('FREE_CANCELLATION') ? (
                      <span className="text-emerald-700">Free cancellation</span>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selected
        ? createPortal(
            <div
              className={`${overlayClass} z-[80] bg-black/45 flex items-end sm:items-center justify-center p-3`}
              role="dialog"
              aria-modal="true"
              onClick={() => setSelected(null)}
            >
              <div
                className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-3xl bg-white border border-[#E5E0D8] shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                {viatorProductCoverUrl(selected) ? (
                  <img
                    src={viatorProductCoverUrl(selected)}
                    alt=""
                    className="w-full h-44 object-cover"
                  />
                ) : null}
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <h4 className="text-lg font-semibold text-[#0A2F32] font-luxury leading-snug">
                      {selected.title}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="p-2 rounded-full bg-[#F1EDE5] text-[#0A2F32]"
                      aria-label="Close"
                    >
                      <X size={16} />
                    </button>
                  </div>
                  {selected.description ? (
                    <p className="mt-3 text-sm text-[#5C564C] leading-relaxed line-clamp-8 whitespace-pre-line">
                      {selected.description}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => startBooking(selected)}
                    className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#0A2F32] text-white font-bold text-sm py-3.5"
                  >
                    {nativeBooking ? 'Book in portal' : 'Continue to book'}
                    {!nativeBooking ? <ExternalLink size={16} /> : null}
                  </button>
                  <p className="mt-2 text-[11px] text-[#9A9186] text-center leading-relaxed">
                    {nativeBooking
                      ? 'Checkout stays in your stay portal. Payment is with Viator — Vailo is commission-only.'
                      : 'Checkout is with the experience provider via Viator. Vailo is not the middleman — only a partner commission applies.'}
                  </p>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}

      {handoff
        ? createPortal(
            <div
              className={`${overlayClass} z-[90] bg-black/50 flex items-center justify-center p-4`}
              role="dialog"
              aria-modal="true"
              onClick={() => setHandoff(null)}
            >
              <div
                className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-vailo-teal mb-1">
                  Secure booking
                </p>
                <h4 className="text-lg font-semibold text-vailo-dark font-luxury">
                  Finish on Viator
                </h4>
                <p className="mt-2 text-sm text-gray-600 leading-relaxed">
                  You will complete payment and communicate with the experience operator on
                  Viator. Your stay portal stays open — this is only the booking step.
                </p>
                <p className="mt-3 text-sm font-semibold text-vailo-dark line-clamp-2">
                  {handoff.title}
                </p>
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setHandoff(null)}
                    className="flex-1 rounded-xl border border-gray-200 py-2.5 text-sm font-semibold text-gray-700"
                  >
                    Stay here
                  </button>
                  <button
                    type="button"
                    onClick={confirmHandoff}
                    className="flex-1 rounded-xl bg-vailo-teal text-white py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    Continue
                    <ExternalLink size={14} />
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}

      {bookingProduct ? (
        <GuestViatorBookingSheet
          product={bookingProduct}
          currency={currency}
          language={language}
          isMobileFramePreview={isMobileFramePreview}
          onClose={() => setBookingProduct(null)}
        />
      ) : null}
    </section>
  );
}
