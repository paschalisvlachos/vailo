import { useCallback, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { cloudFunctions } from '../lib/firebase';

export type BillingSku = {
  name: string;
  cost: number;
  gross: number;
  credits: number;
  usageAmount: number;
  pricingUnit: string | null;
};

export type BillingService = {
  name: string;
  cost: number;
  gross: number;
  credits: number;
  skus: BillingSku[];
};

export type PlacesCapMeter = {
  sku: string;
  used: number;
  cap: number;
  percent: number;
  cost: number;
};

export type BillingMonthTotal = {
  monthKey: string;
  currency: string;
  usageCost: number;
  taxCost: number;
  totalCost: number;
};

export type BillingAlertSettings = {
  enabled: boolean;
  emailEnabled: boolean;
  notifyEmails: string[];
  monthlyUsageEur: number;
  serviceEur: number;
  placesCostEur: number;
  placesCapPercent: number;
};

export type BillingAlert = {
  id: string;
  key?: string;
  type: string;
  severity: 'warning' | 'critical' | string;
  title: string;
  message: string;
  current: number;
  threshold: number;
  service: string | null;
  sku: string | null;
  monthKey: string;
  acknowledged?: boolean;
};

export type BillingReport = {
  source: 'bigquery';
  configured: boolean;
  projectId: string;
  monthKey: string;
  currency: string;
  usageCost: number;
  taxCost: number;
  totalCost: number;
  creditsTotal: number;
  projectedUsageCost: number | null;
  services: BillingService[];
  placesCaps: PlacesCapMeter[];
  history: BillingMonthTotal[];
  settings: BillingAlertSettings;
  alerts: BillingAlert[];
};

function currentMonthKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Athens',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
}

export function useBillingReport(monthKey: string) {
  const [report, setReport] = useState<BillingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchReport = useCallback(async (key: string) => {
    setLoading(true);
    setError(null);
    try {
      const getBillingReport = httpsCallable<{ monthKey?: string }, BillingReport>(
        cloudFunctions,
        'getBillingReport'
      );
      const result = await getBillingReport({ monthKey: key });
      setReport(result.data);
    } catch (err) {
      console.error('getBillingReport:', err);
      setError('Could not load GCP billing costs. Deploy getBillingReport if you have not yet.');
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(monthKey);
  }, [monthKey, fetchReport]);

  const saveSettings = useCallback(async (settings: BillingAlertSettings) => {
    setSaving(true);
    try {
      const saveBillingAlertSettings = httpsCallable<BillingAlertSettings, { settings: BillingAlertSettings }>(
        cloudFunctions,
        'saveBillingAlertSettings'
      );
      const result = await saveBillingAlertSettings(settings);
      setReport((prev) => (prev ? { ...prev, settings: result.data.settings } : prev));
      return result.data.settings;
    } finally {
      setSaving(false);
    }
  }, []);

  const acknowledgeAlert = useCallback(async (alertId: string) => {
    const acknowledgeBillingAlert = httpsCallable<{ alertId: string }, { ok: boolean }>(
      cloudFunctions,
      'acknowledgeBillingAlert'
    );
    await acknowledgeBillingAlert({ alertId });
    setReport((prev) =>
      prev
        ? { ...prev, alerts: prev.alerts.filter((alert) => alert.id !== alertId) }
        : prev
    );
  }, []);

  return {
    report,
    loading,
    error,
    saving,
    refresh: () => fetchReport(monthKey),
    saveSettings,
    acknowledgeAlert,
    currentMonthKey: currentMonthKey(),
  };
}

export { currentMonthKey as billingCurrentMonthKey };
