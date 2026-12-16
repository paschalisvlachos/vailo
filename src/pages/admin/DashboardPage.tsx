import { Link, Navigate } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  Globe,
  Users,
  Sparkles,
  Compass,
} from 'lucide-react';
import AdminPageHeader, { AdminCard } from '../../components/admin/AdminPageHeader';
import DashboardStats from '../../components/admin/DashboardStats';
import { useNewDiscoveredPlacesCount } from '../../hooks/useNewDiscoveredPlacesCount';
import { useAdminSession } from '../../context/AdminSessionContext';
import { isAgent, isExcursionProvider, isOwner } from '../../lib/adminAccess';
import { adminPath } from '../../lib/adminRoutes';
import { countListingsTowardCapacity } from '../../lib/ownerListingQuota';

/** Agency-facing product updates — newest first. Keep copy practical, not marketing fluff. */
const WHATS_NEW = [
  {
    id: 'listing-billing-pay',
    title: 'Pay listing capacity from your portfolio',
    body: 'When listings need payment, use Pay now or + Add more properties on the listings page. Unpaid and expired listings stay locked until you renew.',
    dateLabel: '15 Dec 2026',
    dateIso: '2026-12-15',
  },
  {
    id: 'paid-year-counter',
    title: 'Paid-year progress on your listings',
    body: 'After yearly payment you’ll see a day counter (for example 12/365) and a reminder when the paid year is ending.',
    dateLabel: '15 Dec 2026',
    dateIso: '2026-12-15',
  },
  {
    id: 'add-listing-modes',
    title: 'Two ways to add a listing',
    body: 'Add listing now offers Guided setup (Maps auto-fill) or AI Agent (build a draft from listing links).',
    dateLabel: '8 Dec 2026',
    dateIso: '2026-12-08',
  },
  {
    id: 'maps-short-links',
    title: 'Maps short links work in Magic Fill',
    body: 'Paste maps.app.goo.gl or share.google links when filling a listing or local gem — Vailo expands them and pulls place details.',
    dateLabel: '1 Dec 2026',
    dateIso: '2026-12-01',
  },
  {
    id: 'guest-portal-lock',
    title: 'Guest portals follow payment status',
    body: 'Guests only reach active listings. Pending payment or an ended paid year keeps the guest portal offline until you settle capacity.',
    dateLabel: '24 Nov 2026',
    dateIso: '2026-11-24',
  },
] as const;

function AgencyWhatsNewDashboard() {
  const { profile, portfolioProperties, portfolioTypes } = useAdminSession();
  const agencyPropertyCount = countListingsTowardCapacity(
    profile,
    portfolioProperties,
    portfolioTypes
  );
  const agencyName =
    portfolioProperties.find((p) => p.ownerId === profile?.id)?.propertyName ||
    portfolioProperties[0]?.propertyName ||
    'Your agency';

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Dashboard"
        description="What’s new and your agency portfolio at a glance"
      />
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_220px] gap-4 lg:gap-5 items-start">
        <section aria-label="What's new">
          <AdminCard className="p-4 sm:p-5">
            <h2 className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-2.5">
              What’s new
            </h2>
            <ol className="divide-y divide-gray-100">
              {WHATS_NEW.map((item) => (
                <li key={item.id} className="flex items-baseline gap-3 py-2.5 first:pt-0 last:pb-0">
                  <time
                    dateTime={item.dateIso}
                    className="shrink-0 w-[4.75rem] text-[11px] font-medium text-gray-400 tabular-nums"
                  >
                    {item.dateLabel}
                  </time>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-vailo-dark text-sm leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-gray-500 mt-0.5 leading-snug">{item.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </AdminCard>
        </section>

        <aside className="lg:sticky lg:top-24">
          <Link to={adminPath('/properties')}>
            <AdminCard className="p-4 sm:p-5 hover:shadow-[0_8px_24px_-8px_rgba(40,42,57,0.22)] transition-all group">
              <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-3">
                Your agency
              </p>
              <div className="admin-icon-box mb-3 group-hover:bg-vailo-gold/15 group-hover:text-vailo-gold transition-colors">
                <Building2 size={18} />
              </div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                Properties
              </p>
              <p className="text-2xl font-bold text-vailo-dark tabular-nums mt-0.5">
                {agencyPropertyCount}
              </p>
              <p className="text-sm text-gray-500 mt-1.5 leading-snug truncate" title={agencyName}>
                {agencyName}
              </p>
            </AdminCard>
          </Link>
        </aside>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { profile, isPlatformAdmin } = useAdminSession();
  const newDiscoveredCount = useNewDiscoveredPlacesCount();

  if (isExcursionProvider(profile)) {
    return <Navigate to={adminPath('/excursion-portal')} replace />;
  }

  if (!isPlatformAdmin && (isAgent(profile) || isOwner(profile))) {
    return <AgencyWhatsNewDashboard />;
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Dashboard"
        description="Portfolio, guest portal activity, excursions, and platform health"
      />

      {newDiscoveredCount > 0 && (
        <Link
          to={adminPath('/area')}
          className="flex items-start gap-4 p-4 sm:p-5 mb-6 bg-vailo-gold/10 border border-vailo-gold/30 rounded hover:bg-vailo-gold/15 transition-colors"
        >
          <AlertCircle className="text-vailo-gold shrink-0 mt-0.5" size={22} />
          <div className="min-w-0">
            <p className="font-semibold text-vailo-dark text-sm sm:text-base">
              {newDiscoveredCount} discovered place{newDiscoveredCount === 1 ? '' : 's'} need review
            </p>
            <p className="text-sm text-vailo-gold-muted mt-1">
              Open Area Functionality → Discovered Places to verify and promote to Local Gems.
            </p>
          </div>
        </Link>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4 sm:gap-5 mb-10">
        {[
          { icon: Building2, label: 'Properties', to: adminPath('/properties'), desc: 'Portfolio & guest portals' },
          { icon: Users, label: 'Owners CRM', to: adminPath('/owners'), desc: 'Agents, owners & providers' },
          { icon: Compass, label: 'Arrange and Book', to: adminPath('/excursions/providers'), desc: 'Providers & services' },
          { icon: Globe, label: 'Area data', to: adminPath('/area'), desc: 'Gems, features, AI rules' },
          { icon: Sparkles, label: 'Billing', to: adminPath('/billing'), desc: 'API usage & costs' },
        ].map((item) => (
          <Link key={item.label} to={item.to}>
            <AdminCard className="p-5 sm:p-6 hover:shadow-[0_8px_24px_-8px_rgba(40,42,57,0.22)] transition-all h-full group">
              <div className="admin-icon-box mb-4 group-hover:bg-vailo-gold/15 group-hover:text-vailo-gold transition-colors">
                <item.icon size={20} />
              </div>
              <p className="font-semibold text-vailo-dark">{item.label}</p>
              <p className="text-sm text-gray-500 mt-1.5 leading-relaxed">{item.desc}</p>
            </AdminCard>
          </Link>
        ))}
      </div>

      <DashboardStats />
    </div>
  );
}
