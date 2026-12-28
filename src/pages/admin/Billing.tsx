import { Fragment, useMemo, useState } from 'react';
import {
  Wallet,
  AlertCircle,
  CheckCircle2,
  Activity,
  Radio,
  RefreshCw,
  Loader2,
  Bell,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import AdminPageHeader, { AdminAlert, AdminBadge, AdminButton, AdminCard } from '../../components/admin/AdminPageHeader';
import { usePlatformUsage } from '../../hooks/usePlatformUsage';
import {
  billingCurrentMonthKey,
  useBillingReport,
  type BillingAlertSettings,
} from '../../hooks/useBillingReport';

function formatMoney(amount: number, currency = 'EUR') {
  return amount.toLocaleString('en-IE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  });
}

function formatMonthLabel(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

function recentMonthKeys(count = 12) {
  const current = billingCurrentMonthKey();
  const [year, month] = current.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(year, month - 1 - (count - 1 - index), 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  });
}

function formatUsage(amount: number, unit: string | null) {
  const value = amount.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  return unit ? `${value} ${unit}` : value;
}

export default function Billing() {
  const monthOptions = useMemo(() => recentMonthKeys(12).reverse(), []);
  const [monthKey, setMonthKey] = useState(billingCurrentMonthKey());
  const [openService, setOpenService] = useState<string | null>(null);
  const [draftSettings, setDraftSettings] = useState<BillingAlertSettings | null>(null);
  const { stats, loading: usageLoading, error: usageError } = usePlatformUsage();
  const {
    report,
    loading,
    error,
    saving,
    refresh,
    saveSettings,
    acknowledgeAlert,
  } = useBillingReport(monthKey);

  const settings = draftSettings || report?.settings || null;
  const currency = report?.currency || 'EUR';
  const maxHistory = Math.max(...(report?.history.map((row) => row.usageCost) || [0]), 0.01);

  const handleSaveSettings = async () => {
    if (!settings) return;
    await saveSettings(settings);
    setDraftSettings(null);
    await refresh();
  };

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Billing & Usage"
        description="Monthly Google Cloud costs by service, with alerts when spend or Places free caps move."
        icon={<Wallet size={26} />}
        action={
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              className="admin-input min-w-[180px]"
              value={monthKey}
              onChange={(event) => {
                setMonthKey(event.target.value);
                setOpenService(null);
              }}
            >
              {monthOptions.map((key) => (
                <option key={key} value={key}>
                  {formatMonthLabel(key)}
                </option>
              ))}
            </select>
            <AdminButton variant="secondary" onClick={() => refresh()} disabled={loading}>
              {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              Refresh
            </AdminButton>
          </div>
        }
      />

      <div className="space-y-6">
        {error && (
          <AdminAlert variant="warning" title="Could not load billing" icon={<AlertCircle size={18} />}>
            {error}
          </AdminAlert>
        )}

        {report?.alerts?.length ? (
          <div className="space-y-3">
            {report.alerts.map((alert) => (
              <AdminAlert
                key={alert.id}
                variant="warning"
                icon={<Bell size={18} />}
                title={alert.title}
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <p>{alert.message}</p>
                  <AdminButton
                    variant="secondary"
                    className="shrink-0"
                    onClick={() => acknowledgeAlert(alert.id)}
                  >
                    Dismiss
                  </AdminButton>
                </div>
              </AdminAlert>
            ))}
          </div>
        ) : !loading && report ? (
          <AdminAlert variant="success" icon={<CheckCircle2 size={18} />} title="No open billing alerts">
            Current thresholds are clear for {formatMonthLabel(monthKey)}.
          </AdminAlert>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <AdminCard className="p-6">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Usage before VAT</p>
            <p className="text-4xl font-black text-vailo-dark font-luxury mt-2">
              {loading ? '—' : formatMoney(report?.usageCost ?? 0, currency)}
            </p>
            <p className="text-sm text-gray-500 mt-1">{formatMonthLabel(monthKey)}</p>
            {report?.projectedUsageCost != null && (
              <p className="text-xs text-gray-400 mt-3">
                Month-end run rate {formatMoney(report.projectedUsageCost, currency)}
              </p>
            )}
          </AdminCard>
          <AdminCard className="p-6">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">VAT</p>
            <p className="text-4xl font-black text-vailo-dark font-luxury mt-2">
              {loading ? '—' : formatMoney(report?.taxCost ?? 0, currency)}
            </p>
            <p className="text-sm text-gray-500 mt-1">Invoice tax from the billing export</p>
          </AdminCard>
          <AdminCard className="p-6">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total with VAT</p>
            <p className="text-4xl font-black text-vailo-dark font-luxury mt-2">
              {loading ? '—' : formatMoney(report?.totalCost ?? 0, currency)}
            </p>
            <div className="mt-3">
              <AdminBadge variant="teal">GCP billing export</AdminBadge>
            </div>
          </AdminCard>
        </div>

        <AdminCard className="p-6">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">
            Monthly usage, last 12 months
          </p>
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-gray-500 py-4">
              <Loader2 size={18} className="animate-spin text-vailo-teal" />
              Loading…
            </div>
          ) : (
            <div className="space-y-2">
              {(report?.history || []).map((row) => (
                <button
                  key={row.monthKey}
                  type="button"
                  onClick={() => setMonthKey(row.monthKey)}
                  className={`w-full text-left rounded-lg px-3 py-2 border transition-colors ${
                    row.monthKey === monthKey
                      ? 'border-vailo-teal/40 bg-vailo-teal/5'
                      : 'border-transparent hover:bg-vailo-surface-elevated'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-vailo-dark">{formatMonthLabel(row.monthKey)}</span>
                    <span className="tabular-nums font-semibold">
                      {formatMoney(row.usageCost, row.currency || currency)}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-vailo-teal"
                      style={{ width: `${Math.max(2, (row.usageCost / maxHistory) * 100)}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </AdminCard>

        <AdminCard className="p-6">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">
            Cost by service
          </p>
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-gray-500 py-4">
              <Loader2 size={18} className="animate-spin text-vailo-teal" />
              Loading service costs…
            </div>
          ) : report && report.services.length > 0 ? (
            <div className="admin-table-wrap border-0">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th className="text-right">Credits</th>
                    <th className="text-right">Net cost</th>
                  </tr>
                </thead>
                <tbody>
                  {report.services.map((service) => {
                    const expanded = openService === service.name;
                    return (
                      <Fragment key={service.name}>
                        <tr
                          className="cursor-pointer"
                          onClick={() => setOpenService(expanded ? null : service.name)}
                        >
                          <td className="font-medium text-vailo-dark">
                            <span className="inline-flex items-center gap-2">
                              {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                              {service.name}
                            </span>
                          </td>
                          <td className="text-right text-gray-500 tabular-nums">
                            {formatMoney(service.credits, currency)}
                          </td>
                          <td className="text-right font-semibold tabular-nums">
                            {formatMoney(service.cost, currency)}
                          </td>
                        </tr>
                        {expanded &&
                          service.skus.map((sku) => (
                            <tr key={`${service.name}-${sku.name}`} className="bg-vailo-surface-elevated/60">
                              <td className="pl-10 text-sm text-gray-600">
                                {sku.name}
                                <span className="block text-xs text-gray-400">
                                  {formatUsage(sku.usageAmount, sku.pricingUnit)}
                                </span>
                              </td>
                              <td className="text-right text-gray-500 tabular-nums text-sm">
                                {formatMoney(sku.credits, currency)}
                              </td>
                              <td className="text-right tabular-nums text-sm">
                                {formatMoney(sku.cost, currency)}
                              </td>
                            </tr>
                          ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-gray-500 py-4">
              No billable Vailo usage recorded for {formatMonthLabel(monthKey)} yet.
            </p>
          )}
        </AdminCard>

        {!!report?.placesCaps.length && (
          <AdminCard className="p-6">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">
              Places API free monthly caps
            </p>
            <div className="space-y-4">
              {report.placesCaps.map((cap) => (
                <div key={cap.sku}>
                  <div className="flex items-center justify-between gap-3 text-sm mb-1.5">
                    <span className="font-medium text-vailo-dark">{cap.sku}</span>
                    <span className="tabular-nums text-gray-500">
                      {cap.used.toLocaleString()} / {cap.cap.toLocaleString()} · {cap.percent}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${cap.percent >= 80 ? 'bg-amber-500' : 'bg-vailo-teal'}`}
                      style={{ width: `${Math.min(100, cap.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </AdminCard>
        )}

        <AdminCard className="p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Billing alerts</p>
            <AdminBadge variant={settings?.enabled ? 'teal' : 'neutral'}>
              {settings?.emailEnabled ? 'Email on' : 'In-app only'}
            </AdminBadge>
          </div>
          {settings ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex items-center gap-2 text-sm text-vailo-dark">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(event) => setDraftSettings({ ...settings, enabled: event.target.checked })}
                />
                Enable alerts
              </label>
              <label className="flex items-center gap-2 text-sm text-vailo-dark">
                <input
                  type="checkbox"
                  checked={settings.emailEnabled}
                  onChange={(event) => setDraftSettings({ ...settings, emailEnabled: event.target.checked })}
                />
                Email me when an alert fires
              </label>
              <label className="text-sm text-gray-600">
                Monthly usage alert (€)
                <input
                  className="admin-input mt-1"
                  type="number"
                  min={0}
                  step={0.5}
                  value={settings.monthlyUsageEur}
                  onChange={(event) =>
                    setDraftSettings({ ...settings, monthlyUsageEur: Number(event.target.value) })
                  }
                />
              </label>
              <label className="text-sm text-gray-600">
                Per-service alert (€)
                <input
                  className="admin-input mt-1"
                  type="number"
                  min={0}
                  step={0.5}
                  value={settings.serviceEur}
                  onChange={(event) =>
                    setDraftSettings({ ...settings, serviceEur: Number(event.target.value) })
                  }
                />
              </label>
              <label className="text-sm text-gray-600">
                Places cost alert (€)
                <input
                  className="admin-input mt-1"
                  type="number"
                  min={0}
                  step={0.1}
                  value={settings.placesCostEur}
                  onChange={(event) =>
                    setDraftSettings({ ...settings, placesCostEur: Number(event.target.value) })
                  }
                />
              </label>
              <label className="text-sm text-gray-600">
                Places free-cap alert (%)
                <input
                  className="admin-input mt-1"
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={settings.placesCapPercent}
                  onChange={(event) =>
                    setDraftSettings({ ...settings, placesCapPercent: Number(event.target.value) })
                  }
                />
              </label>
              <label className="text-sm text-gray-600 md:col-span-2">
                Notify emails (comma separated, leave blank for platform admins)
                <input
                  className="admin-input mt-1"
                  type="text"
                  value={settings.notifyEmails.join(', ')}
                  onChange={(event) =>
                    setDraftSettings({
                      ...settings,
                      notifyEmails: event.target.value.split(',').map((email) => email.trim()).filter(Boolean),
                    })
                  }
                />
              </label>
              <div className="md:col-span-2">
                <AdminButton variant="accent" onClick={handleSaveSettings} disabled={saving || !draftSettings}>
                  {saving ? <Loader2 size={16} className="animate-spin" /> : null}
                  Save alert settings
                </AdminButton>
                <p className="text-xs text-gray-400 mt-2">
                  Alerts are checked every 6 hours and whenever this page loads the current month.
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Alert settings load with the billing report.</p>
          )}
        </AdminCard>

        <AdminCard className="p-6">
          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center text-vailo-dark font-bold">
              <Activity size={18} className="mr-2 text-vailo-teal" /> Live Places API calls
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-vailo-teal bg-vailo-teal/8 px-2.5 py-1 rounded-full border border-vailo-teal/15">
              <Radio size={12} className="animate-pulse" /> Live
            </span>
          </div>
          {usageError && (
            <AdminAlert variant="warning" title="Usage tracker" className="mb-4">
              {usageError}
            </AdminAlert>
          )}
          <div className="flex items-end gap-3 mb-4">
            <h3 className="text-3xl font-black text-vailo-dark font-luxury">
              {usageLoading ? '—' : (stats.placesApi.total || stats.magicFill).toLocaleString()}
            </h3>
            <p className="text-sm text-gray-500 pb-1">{formatMonthLabel(billingCurrentMonthKey())}</p>
          </div>
          {!usageLoading && stats.placesApi.byEndpoint.length > 0 && (
            <div className="admin-table-wrap border-0">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Endpoint</th>
                    <th className="text-right">Calls</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.placesApi.byEndpoint.map((row) => (
                    <tr key={row.key}>
                      <td className="font-medium text-vailo-dark">{row.label}</td>
                      <td className="text-right text-gray-500 tabular-nums">{row.count.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminCard>
      </div>
    </div>
  );
}
