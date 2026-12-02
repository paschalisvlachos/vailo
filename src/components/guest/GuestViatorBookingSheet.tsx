import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  CreditCard,
  ExternalLink,
  Loader2,
  Minus,
  Plus,
  User,
  Users,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { guestSubviewPositionClass } from '../../lib/guestPortalLayers';
import { openExternalUrl } from '../../lib/geocoding';
import {
  isViatorItemAvailable,
  viatorAvailabilityCheck,
  viatorBookableRetailPrice,
  viatorBookingUrl,
  viatorCartBook,
  viatorCartHold,
  viatorGetProduct,
  viatorHostingOrigin,
  type ViatorBookableItem,
  type ViatorCartHoldResult,
  type ViatorPaxMixItem,
  type ViatorProductSummary,
} from '../../lib/viatorPartner';
import { initViatorPaymentForm, submitViatorPaymentForm } from '../../lib/viatorPayment';

type Props = {
  product: ViatorProductSummary;
  currency?: string;
  language?: string;
  isMobileFramePreview?: boolean;
  onClose: () => void;
  /** Deep-link fallback when Full+Booking is unavailable mid-flow. */
  onFallbackExternal?: () => void;
};

type Step = 'details' | 'options' | 'contact' | 'payment' | 'done';

type AgeBandRow = {
  ageBand: string;
  label: string;
  count: number;
  min?: number;
  max?: number;
};

const PAYMENT_CONTAINER_ID = 'vailo-viator-payment';

function tomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function randomRef(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function ageBandLabel(code: string): string {
  const map: Record<string, string> = {
    ADULT: 'Adults',
    CHILD: 'Children',
    INFANT: 'Infants',
    SENIOR: 'Seniors',
    YOUTH: 'Youth',
    TRAVELER: 'Travelers',
  };
  return map[code.toUpperCase()] || code;
}

function buildPaxMix(rows: AgeBandRow[]): ViatorPaxMixItem[] {
  return rows
    .filter((r) => r.count > 0)
    .map((r) => ({ ageBand: r.ageBand, numberOfTravelers: r.count }));
}

function extractAgeBands(productDetail: Record<string, unknown> | null): AgeBandRow[] {
  const raw =
    (productDetail?.bookingRequirements as { ageBands?: unknown } | undefined)?.ageBands ||
    productDetail?.ageBands ||
    (productDetail?.logistics as { travelerPickup?: { ageBands?: unknown } } | undefined)
      ?.travelerPickup?.ageBands;
  if (Array.isArray(raw) && raw.length) {
    return raw
      .map((band) => {
        const b = band as {
          ageBand?: string;
          startAge?: number;
          endAge?: number;
          minTravelersPerBooking?: number;
          maxTravelersPerBooking?: number;
        };
        const code = String(b.ageBand || '').toUpperCase();
        if (!code) return null;
        return {
          ageBand: code,
          label: ageBandLabel(code),
          count: code === 'ADULT' || code === 'TRAVELER' ? 2 : 0,
          min: b.minTravelersPerBooking,
          max: b.maxTravelersPerBooking,
        } as AgeBandRow;
      })
      .filter(Boolean) as AgeBandRow[];
  }
  return [
    { ageBand: 'ADULT', label: 'Adults', count: 2 },
    { ageBand: 'CHILD', label: 'Children', count: 0 },
  ];
}

function buildBookingQuestionAnswers(opts: {
  productDetail: Record<string, unknown> | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  paxMix: ViatorPaxMixItem[];
}): Array<Record<string, unknown>> {
  const answers: Array<Record<string, unknown>> = [];
  let travelerNum = 1;
  for (const pax of opts.paxMix) {
    for (let i = 0; i < pax.numberOfTravelers; i += 1) {
      answers.push({
        question: 'AGEBAND',
        answer: pax.ageBand,
        travelerNum,
      });
      answers.push({
        question: 'FULL_NAMES_FIRST',
        answer: travelerNum === 1 ? opts.firstName : `${opts.firstName} ${travelerNum}`,
        travelerNum,
      });
      answers.push({
        question: 'FULL_NAMES_LAST',
        answer: opts.lastName,
        travelerNum,
      });
      travelerNum += 1;
    }
  }
  if (opts.email) {
    answers.push({ question: 'EMAIL', answer: opts.email });
  }
  if (opts.phone) {
    answers.push({ question: 'PHONE_NUMBER', answer: opts.phone });
  }

  const questions = Array.isArray(opts.productDetail?.bookingQuestions)
    ? (opts.productDetail?.bookingQuestions as Array<{ id?: string; question?: string }>)
    : [];
  for (const q of questions) {
    const id = String(q.id || q.question || '').toUpperCase();
    if (!id) continue;
    if (answers.some((a) => String(a.question).toUpperCase() === id)) continue;
    if (id.includes('EMAIL') && opts.email) {
      answers.push({ question: id, answer: opts.email });
    } else if (id.includes('PHONE') && opts.phone) {
      answers.push({ question: id, answer: opts.phone });
    }
  }
  return answers;
}

export default function GuestViatorBookingSheet({
  product,
  currency = 'EUR',
  language = 'en-US',
  isMobileFramePreview = false,
  onClose,
  onFallbackExternal,
}: Props) {
  useBodyScrollLock(true);
  const overlayClass = guestSubviewPositionClass(isMobileFramePreview);

  const [step, setStep] = useState<Step>('details');
  const [travelDate, setTravelDate] = useState(tomorrowIso);
  const [productDetail, setProductDetail] = useState<Record<string, unknown> | null>(null);
  const [ageBands, setAgeBands] = useState<AgeBandRow[]>(() => extractAgeBands(null));
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [checking, setChecking] = useState(false);
  const [holding, setHolding] = useState(false);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState('');
  const [bookableItems, setBookableItems] = useState<ViatorBookableItem[]>([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [hold, setHold] = useState<ViatorCartHoldResult | null>(null);
  const [partnerCartRef] = useState(() => randomRef('vailo-cart'));
  const [partnerBookingRef] = useState(() => randomRef('vailo-bk'));
  const [confirmRef, setConfirmRef] = useState('');
  const [paymentReady, setPaymentReady] = useState(false);
  const paymentInitRef = useRef(false);

  const selectedItem = useMemo(
    () => bookableItems.find((item) => optionKey(item) === selectedKey) || null,
    [bookableItems, selectedKey]
  );

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoadingDetail(true);
      try {
        const detail = await viatorGetProduct(product.productCode, { currency, language });
        if (cancelled) return;
        setProductDetail(detail);
        setAgeBands(extractAgeBands(detail));
      } catch {
        if (!cancelled) setAgeBands(extractAgeBands(null));
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [product.productCode, currency, language]);

  useEffect(() => {
    if (step !== 'payment' || !hold?.paymentSessionToken || paymentInitRef.current) return;
    paymentInitRef.current = true;
    let cancelled = false;
    const run = async () => {
      setError('');
      setPaymentReady(false);
      try {
        await initViatorPaymentForm({
          sessionToken: String(hold.paymentSessionToken),
          containerId: PAYMENT_CONTAINER_ID,
          onSubmitSuccess: (token) => {
            void finalizeBooking(token);
          },
          onSubmitError: (message) => {
            if (!cancelled) setError(message);
          },
        });
        if (!cancelled) setPaymentReady(true);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not open Viator payment.');
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
    // finalizeBooking is stable enough via refs/state at call time
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, hold?.paymentSessionToken]);

  const totalTravelers = ageBands.reduce((sum, r) => sum + r.count, 0);

  const checkAvailability = async () => {
    setError('');
    const paxMix = buildPaxMix(ageBands);
    if (!travelDate) {
      setError('Choose a travel date.');
      return;
    }
    if (!paxMix.length) {
      setError('Add at least one traveler.');
      return;
    }
    setChecking(true);
    try {
      const availability = await viatorAvailabilityCheck({
        productCode: product.productCode,
        travelDate,
        currency,
        language,
        paxMix,
      });
      const items = (availability.bookableItems || []).filter(isViatorItemAvailable);
      setBookableItems(items);
      if (!items.length) {
        setError('No availability for that date and party size. Try another date.');
        return;
      }
      setSelectedKey(optionKey(items[0]));
      setStep('options');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Availability check failed.';
      // Basic Access (or key without Full+): skip the dead-end screen → Viator checkout.
      if (
        /permission-denied|endpoint access denied|forbidden|Viator rejected/i.test(message)
      ) {
        openExternal();
        return;
      }
      setError(message);
    } finally {
      setChecking(false);
    }
  };

  const placeHold = async () => {
    if (!selectedItem) {
      setError('Choose an option.');
      return;
    }
    if (!firstName.trim() || !lastName.trim() || !email.trim()) {
      setError('First name, last name, and email are required.');
      return;
    }
    setError('');
    setHolding(true);
    paymentInitRef.current = false;
    try {
      const paxMix = buildPaxMix(ageBands);
      const bookingQuestionAnswers = buildBookingQuestionAnswers({
        productDetail,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        paxMix,
      });
      const item: Record<string, unknown> = {
        partnerBookingRef,
        productCode: product.productCode,
        travelDate,
        paxMix,
        bookingQuestionAnswers,
      };
      if (selectedItem.productOptionCode) {
        item.productOptionCode = selectedItem.productOptionCode;
      }
      if (selectedItem.startTime) item.startTime = selectedItem.startTime;

      const holdResult = await viatorCartHold({
        currency,
        language,
        partnerCartRef,
        hostingUrl: viatorHostingOrigin(),
        items: [item],
      });
      setHold(holdResult);
      if (!holdResult.paymentSessionToken) {
        setError(
          'Hold created but payment form token is missing. Finish on Viator, or retry after Full + Booking is active.'
        );
        return;
      }
      setStep('payment');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not hold booking.';
      if (
        /permission-denied|endpoint access denied|forbidden|Viator rejected/i.test(message)
      ) {
        openExternal();
        return;
      }
      setError(message);
    } finally {
      setHolding(false);
    }
  };

  const finalizeBooking = async (paymentToken: string) => {
    if (!hold) return;
    setBooking(true);
    setError('');
    try {
      const heldItems = Array.isArray(hold.items) ? hold.items : [];
      const bookItems = heldItems.map((held) => {
        const base: Record<string, unknown> = {
          partnerBookingRef: held.partnerBookingRef || partnerBookingRef,
          bookingRef: held.bookingRef,
        };
        return base;
      });
      // Fallback: reconstruct from selection if hold items omitted refs
      const items =
        bookItems.length > 0
          ? bookItems
          : [
              {
                partnerBookingRef,
                productCode: product.productCode,
                productOptionCode: selectedItem?.productOptionCode,
                startTime: selectedItem?.startTime,
                travelDate,
                paxMix: buildPaxMix(ageBands),
              },
            ];

      const result = await viatorCartBook({
        currency,
        language,
        partnerCartRef: String(hold.partnerCartRef || partnerCartRef),
        cartRef: hold.cartRef ? String(hold.cartRef) : undefined,
        bookerInfo: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
        },
        communication: {
          email: email.trim(),
          phone: phone.trim() || undefined,
        },
        items,
        paymentToken,
      });
      const first = Array.isArray(result.items) ? result.items[0] : null;
      setConfirmRef(String(first?.bookingRef || result.cartRef || partnerBookingRef));
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking confirmation failed.');
    } finally {
      setBooking(false);
    }
  };

  const openExternal = () => {
    const url = viatorBookingUrl(product);
    if (url) openExternalUrl(url);
    onFallbackExternal?.();
    onClose();
  };

  const priceLabel = selectedItem ? viatorBookableRetailPrice(selectedItem) : null;

  return createPortal(
    <div
      className={`${overlayClass} z-[95] bg-black/50 flex items-end sm:items-center justify-center p-3`}
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl bg-[#F7F4EF] border border-[#E5E0D8] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sticky top-0 z-10 flex items-center gap-2 px-4 py-3 bg-[#F7F4EF]/95 backdrop-blur border-b border-[#E5E0D8]">
          {step !== 'details' && step !== 'done' ? (
            <button
              type="button"
              onClick={() => {
                setError('');
                if (step === 'options') setStep('details');
                else if (step === 'contact') setStep('options');
                else if (step === 'payment') setStep('contact');
              }}
              className="p-2 rounded-full bg-white border border-[#E5E0D8] text-[#0A2F32]"
              aria-label="Back"
            >
              <ChevronLeft size={16} />
            </button>
          ) : (
            <span className="w-9" />
          )}
          <div className="min-w-0 flex-1 text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C5A059]">
              Book in portal
            </p>
            <h3 className="text-sm font-semibold text-[#0A2F32] truncate">
              {product.title || product.productCode}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white border border-[#E5E0D8] text-[#0A2F32]"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </header>

        <div className="p-4 space-y-4">
          {step === 'details' ? (
            <>
              <section className="rounded-2xl bg-white border border-[#E5E0D8] p-4">
                <div className="flex items-center gap-2 mb-3 text-[#0A2F32]">
                  <Calendar size={16} className="text-[#C5A059]" />
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A7266]">
                    Date
                  </p>
                </div>
                <input
                  type="date"
                  value={travelDate}
                  min={tomorrowIso()}
                  onChange={(e) => setTravelDate(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D8] px-3 py-2.5 text-sm text-[#0A2F32]"
                />
              </section>

              <section className="rounded-2xl bg-white border border-[#E5E0D8] p-4">
                <div className="flex items-center gap-2 mb-3 text-[#0A2F32]">
                  <Users size={16} className="text-[#C5A059]" />
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A7266]">
                    Travelers
                  </p>
                </div>
                {loadingDetail ? (
                  <div className="flex items-center gap-2 text-sm text-[#7A7266] py-2">
                    <Loader2 size={16} className="animate-spin" /> Loading age bands…
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ageBands.map((row) => (
                      <div
                        key={row.ageBand}
                        className="flex items-center justify-between gap-3"
                      >
                        <span className="text-sm font-medium text-[#0A2F32]">{row.label}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="h-8 w-8 rounded-full border border-[#E5E0D8] flex items-center justify-center"
                            onClick={() =>
                              setAgeBands((prev) =>
                                prev.map((r) =>
                                  r.ageBand === row.ageBand
                                    ? { ...r, count: Math.max(0, r.count - 1) }
                                    : r
                                )
                              )
                            }
                            aria-label={`Fewer ${row.label}`}
                          >
                            <Minus size={14} />
                          </button>
                          <span className="w-6 text-center text-sm font-semibold">
                            {row.count}
                          </span>
                          <button
                            type="button"
                            className="h-8 w-8 rounded-full border border-[#E5E0D8] flex items-center justify-center"
                            onClick={() =>
                              setAgeBands((prev) =>
                                prev.map((r) =>
                                  r.ageBand === row.ageBand
                                    ? {
                                        ...r,
                                        count: Math.min(r.max ?? 20, r.count + 1),
                                      }
                                    : r
                                )
                              )
                            }
                            aria-label={`More ${row.label}`}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <button
                type="button"
                disabled={checking || totalTravelers < 1}
                onClick={() => void checkAvailability()}
                className="w-full rounded-2xl bg-[#0A2F32] text-white font-bold text-sm py-3.5 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {checking ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Checking…
                  </>
                ) : (
                  'Check availability'
                )}
              </button>
            </>
          ) : null}

          {step === 'options' ? (
            <>
              <p className="text-sm text-[#5C564C]">
                {travelDate} · {totalTravelers} traveler{totalTravelers === 1 ? '' : 's'}
              </p>
              <div className="space-y-2">
                {bookableItems.map((item) => {
                  const key = optionKey(item);
                  const price = viatorBookableRetailPrice(item);
                  const active = key === selectedKey;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedKey(key)}
                      className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors ${
                        active
                          ? 'border-[#C5A059] bg-[#C5A059]/10'
                          : 'border-[#E5E0D8] bg-white'
                      }`}
                    >
                      <p className="text-sm font-semibold text-[#0A2F32]">
                        {item.productOptionCode || 'Standard'}
                        {item.startTime ? ` · ${item.startTime}` : ''}
                      </p>
                      {price != null ? (
                        <p className="text-xs text-[#7A7266] mt-1">
                          {currency} {Math.round(price)} total
                        </p>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={!selectedItem}
                onClick={() => {
                  setError('');
                  setStep('contact');
                }}
                className="w-full rounded-2xl bg-[#0A2F32] text-white font-bold text-sm py-3.5 disabled:opacity-50"
              >
                Continue
              </button>
            </>
          ) : null}

          {step === 'contact' ? (
            <>
              <section className="rounded-2xl bg-white border border-[#E5E0D8] p-4 space-y-3">
                <div className="flex items-center gap-2 mb-1">
                  <User size={16} className="text-[#C5A059]" />
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A7266]">
                    Booker details
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name"
                    className="rounded-xl border border-[#E5E0D8] px-3 py-2.5 text-sm"
                    autoComplete="given-name"
                  />
                  <input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    className="rounded-xl border border-[#E5E0D8] px-3 py-2.5 text-sm"
                    autoComplete="family-name"
                  />
                </div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-xl border border-[#E5E0D8] px-3 py-2.5 text-sm"
                  autoComplete="email"
                />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone (optional)"
                  className="w-full rounded-xl border border-[#E5E0D8] px-3 py-2.5 text-sm"
                  autoComplete="tel"
                />
              </section>
              {priceLabel != null ? (
                <p className="text-sm font-semibold text-[#0A2F32] text-center">
                  Total · {currency} {Math.round(priceLabel)}
                </p>
              ) : null}
              <button
                type="button"
                disabled={holding}
                onClick={() => void placeHold()}
                className="w-full rounded-2xl bg-[#0A2F32] text-white font-bold text-sm py-3.5 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {holding ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Holding…
                  </>
                ) : (
                  <>
                    <CreditCard size={16} /> Continue to payment
                  </>
                )}
              </button>
              <p className="text-[11px] text-[#9A9186] text-center leading-relaxed">
                Payment is collected by Viator (VIATOR_FORM). Vailo earns partner commission
                only — not a middleman.
              </p>
            </>
          ) : null}

          {step === 'payment' ? (
            <>
              <section className="rounded-2xl bg-white border border-[#E5E0D8] p-4">
                <div className="flex items-center gap-2 mb-3">
                  <CreditCard size={16} className="text-[#C5A059]" />
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A7266]">
                    Pay with Viator
                  </p>
                </div>
                <div id={PAYMENT_CONTAINER_ID} className="min-h-[180px]" />
                {!paymentReady && !error ? (
                  <div className="flex items-center gap-2 text-sm text-[#7A7266] py-4 justify-center">
                    <Loader2 size={16} className="animate-spin" /> Loading secure form…
                  </div>
                ) : null}
              </section>
              <button
                type="button"
                disabled={booking || !paymentReady}
                onClick={() => void submitViatorPaymentForm()}
                className="w-full rounded-2xl bg-[#0A2F32] text-white font-bold text-sm py-3.5 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {booking ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Confirming…
                  </>
                ) : (
                  'Pay & confirm booking'
                )}
              </button>
            </>
          ) : null}

          {step === 'done' ? (
            <div className="rounded-2xl bg-white border border-[#E5E0D8] p-6 text-center">
              <CheckCircle2 size={36} className="mx-auto text-emerald-600 mb-3" />
              <h4 className="text-lg font-semibold text-[#0A2F32]">Booking confirmed</h4>
              <p className="mt-2 text-sm text-[#5C564C] leading-relaxed">
                Your experience is booked with the operator via Viator.
                {confirmRef ? (
                  <>
                    {' '}
                    Ref <span className="font-semibold text-[#0A2F32]">{confirmRef}</span>.
                  </>
                ) : null}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 w-full rounded-2xl bg-[#0A2F32] text-white font-bold text-sm py-3.5"
              >
                Done
              </button>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              {error}
              <button
                type="button"
                onClick={openExternal}
                className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-amber-200 py-2.5 text-sm font-semibold text-[#0A2F32]"
              >
                Continue on Viator
                <ExternalLink size={14} />
              </button>
            </div>
          ) : null}

          {step !== 'done' && !error ? (
            <button
              type="button"
              onClick={openExternal}
              className="w-full text-[12px] text-[#9A9186] inline-flex items-center justify-center gap-1 py-1"
            >
              Prefer Viator website
              <ExternalLink size={12} />
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

function optionKey(item: ViatorBookableItem): string {
  return `${item.productOptionCode || 'DEFAULT'}|${item.startTime || ''}`;
}
