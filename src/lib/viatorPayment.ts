/**
 * Viator VIATOR_FORM iframe (Full + Booking).
 * Script: https://checkout-assets.payments.tamg.cloud/stable/v2/payment.js
 */

const PAYMENT_SCRIPT =
  'https://checkout-assets.payments.tamg.cloud/stable/v2/payment.js';

type PaymentApi = {
  createForm?: (opts: Record<string, unknown>) => void | Promise<void>;
  create?: (opts: Record<string, unknown>) => void | Promise<void>;
  submitForm?: () => void | Promise<void>;
  submit?: () => void | Promise<void>;
};

declare global {
  interface Window {
    VPayment?: PaymentApi;
    Payment?: PaymentApi;
  }
}

let scriptPromise: Promise<void> | null = null;

export function loadViatorPaymentScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.VPayment || window.Payment) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${PAYMENT_SCRIPT}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () =>
        reject(new Error('Could not load Viator payment form.'))
      );
      if (window.VPayment || window.Payment) resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = PAYMENT_SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Viator payment form.'));
    document.head.appendChild(script);
  });
  return scriptPromise;
}

function paymentApi(): PaymentApi | null {
  return window.VPayment || window.Payment || null;
}

export async function initViatorPaymentForm(opts: {
  sessionToken: string;
  containerId: string;
  onSubmitSuccess: (paymentToken: string) => void;
  onSubmitError: (message: string) => void;
}): Promise<void> {
  await loadViatorPaymentScript();
  const api = paymentApi();
  if (!api) {
    throw new Error('Viator payment library is not available.');
  }

  const callbacks = {
    sessionToken: opts.sessionToken,
    containerId: opts.containerId,
    container: `#${opts.containerId}`,
    onSubmitSuccess: (data: { paymentToken?: string; token?: string } | string) => {
      const token =
        typeof data === 'string'
          ? data
          : String(data?.paymentToken || data?.token || '').trim();
      if (!token) {
        opts.onSubmitError('Payment succeeded but no token was returned.');
        return;
      }
      opts.onSubmitSuccess(token);
    },
    onSubmitError: (err: unknown) => {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: string }).message || '')
          : typeof err === 'string'
            ? err
            : 'Payment failed. Check card details and try again.';
      opts.onSubmitError(msg || 'Payment failed. Check card details and try again.');
    },
  };

  if (typeof api.createForm === 'function') {
    await api.createForm(callbacks);
    return;
  }
  if (typeof api.create === 'function') {
    await api.create(callbacks);
    return;
  }
  throw new Error('Viator payment form API is unsupported in this script version.');
}

export async function submitViatorPaymentForm(): Promise<void> {
  const api = paymentApi();
  if (!api) throw new Error('Viator payment library is not available.');
  if (typeof api.submitForm === 'function') {
    await api.submitForm();
    return;
  }
  if (typeof api.submit === 'function') {
    await api.submit();
    return;
  }
  throw new Error('Viator payment submit is unavailable.');
}
