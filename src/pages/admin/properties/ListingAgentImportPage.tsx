import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bot, Check, Copy, Link2, MapPin } from 'lucide-react';
import { adminPath } from '../../../lib/adminRoutes';
import {
  buildListingAgentPrompt,
  getListingAgentPromptFieldErrors,
  isHttpUrl,
  isListingAgentPromptReady,
  type ListingAgentPromptFieldErrors,
  type ListingAgentPromptInput,
} from '../../../lib/listingAgentPrompt';
import {
  EMPTY_WIZARD_LISTING,
  type WizardListingDraft,
} from '../../../lib/wizardListingOnboarding';
import { useToast } from '../../../context/ToastContext';
import { useAdminSession } from '../../../context/AdminSessionContext';
import { AdminButton } from '../../../components/admin/AdminPageHeader';
import AddPropertyGuestPortalPreview from '../../../components/admin/AddPropertyGuestPortalPreview';

const EMPTY_FORM: ListingAgentPromptInput = {
  propertyName: '',
  propertyUrl: '',
  locationUrl: '',
};

function previewDraftFromForm(form: ListingAgentPromptInput): WizardListingDraft {
  const name = form.propertyName.trim();
  const propertyUrl = form.propertyUrl.trim();
  const location = form.locationUrl.trim();
  const maps = isHttpUrl(location);

  return {
    ...EMPTY_WIZARD_LISTING,
    propertyTypeName: name,
    referenceUrls: propertyUrl ? [propertyUrl] : [''],
    googleMapsUrl: maps ? location : '',
    city: maps ? '' : location,
    addressLine: maps ? '' : location,
  };
}

export default function ListingAgentImportPage() {
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const { profile, portfolioProperties, selectedAgencyId, isPlatformAdmin } =
    useAdminSession();
  const lockedParentId = (searchParams.get('parent') || '').trim();
  const agencyParentId =
    lockedParentId ||
    selectedAgencyId ||
    portfolioProperties.find((p) => p.ownerId === profile?.id)?.id ||
    portfolioProperties[0]?.id ||
    '';
  const effectiveParentId = isPlatformAdmin ? lockedParentId : agencyParentId;

  const [form, setForm] = useState<ListingAgentPromptInput>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<ListingAgentPromptFieldErrors>({});
  const [promptVisible, setPromptVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  const listingsBackPath = effectiveParentId
    ? adminPath(`/properties/${effectiveParentId}/types`)
    : adminPath('/properties');
  const listingsBackLabel = effectiveParentId ? 'Back to listings' : 'Back to Properties';
  const lockedParentName =
    portfolioProperties.find((p) => p.id === effectiveParentId)?.propertyName ||
    effectiveParentId;

  const promptReady = isListingAgentPromptReady(form);
  const promptText = useMemo(
    () => (promptVisible && promptReady ? buildListingAgentPrompt(form) : ''),
    [form, promptReady, promptVisible]
  );
  const previewDraft = useMemo(() => previewDraftFromForm(form), [form]);

  const patchField = <K extends keyof ListingAgentPromptInput>(
    key: K,
    value: ListingAgentPromptInput[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setPromptVisible(false);
    setCopied(false);
  };

  const handleGenerate = () => {
    const errors = getListingAgentPromptFieldErrors(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast.warning('Please complete the highlighted fields.');
      setPromptVisible(false);
      return;
    }
    setPromptVisible(true);
    setCopied(false);
    window.setTimeout(() => {
      document.getElementById('listing-agent-prompt')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
  };

  const handleCopy = async () => {
    if (!promptText) return;
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      toast.success('Prompt copied. Paste it into your AI Agent.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy the prompt.');
    }
  };

  const fieldClass = (key: keyof ListingAgentPromptInput) =>
    `w-full rounded-xl border px-3 py-2.5 text-sm text-vailo-dark outline-none bg-white focus:ring-2 focus:ring-vailo-teal/30 ${
      fieldErrors[key] ? 'border-red-300 bg-red-50/40' : 'border-slate-200'
    }`;

  return (
    <div className="admin-page max-w-6xl mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_232px] gap-6 xl:gap-8 items-start">
        <div className="min-w-0 order-2 lg:order-1">
          <Link to={listingsBackPath} className="admin-back-link">
            <ArrowLeft size={16} />
            {listingsBackLabel}
          </Link>

          <div className="mt-4 mb-7 max-w-xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-gray-400 mb-1.5">
              Add property · AI Agent
            </p>
            <h1 className="text-xl sm:text-[1.35rem] font-bold text-vailo-dark leading-snug">
              Let the AI Agent build your listing
            </h1>
            <p className="text-sm text-gray-500 mt-2 leading-relaxed">
              Enter the property name, a listing or agency URL, and the location. Then copy a
              ready-made prompt into your AI Agent.
            </p>
          </div>

          {effectiveParentId ? (
            <div className="mb-5 rounded-2xl border border-slate-100 bg-white p-4 sm:p-5">
              <p className="text-sm font-bold text-vailo-dark mb-1">Parent agency / portfolio</p>
              <p className="text-sm text-gray-700">{lockedParentName}</p>
              <p className="text-xs text-gray-500 mt-1.5">
                {isPlatformAdmin
                  ? 'This listing will be added to the agency you opened.'
                  : 'New listings are added to your signed-in agency portfolio.'}
              </p>
            </div>
          ) : null}

          <div className="rounded-3xl border border-slate-100 bg-white p-5 sm:p-6 space-y-5">
            <div>
              <label
                htmlFor="agentPropertyName"
                className="block text-sm font-bold text-vailo-dark mb-1.5"
              >
                Property name
              </label>
              <p className="text-xs text-gray-500 mb-2">
                The villa or listing title the AI Agent should create.
              </p>
              <input
                id="agentPropertyName"
                type="text"
                value={form.propertyName}
                onChange={(e) => patchField('propertyName', e.target.value)}
                placeholder="e.g. Villa La Luna"
                className={fieldClass('propertyName')}
                autoComplete="off"
              />
              {fieldErrors.propertyName ? (
                <p className="text-xs text-red-600 mt-1.5">{fieldErrors.propertyName}</p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="agentPropertyUrl"
                className="block text-sm font-bold text-vailo-dark mb-1.5"
              >
                Property URL
              </label>
              <p className="text-xs text-gray-500 mb-2">
                Agency page, Airbnb, Booking.com, your website, or any public listing URL.
              </p>
              <div className="relative">
                <Link2
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                />
                <input
                  id="agentPropertyUrl"
                  type="url"
                  value={form.propertyUrl}
                  onChange={(e) => patchField('propertyUrl', e.target.value)}
                  placeholder="https://…"
                  className={`${fieldClass('propertyUrl')} pl-9`}
                  autoComplete="off"
                />
              </div>
              {fieldErrors.propertyUrl ? (
                <p className="text-xs text-red-600 mt-1.5">{fieldErrors.propertyUrl}</p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="agentLocationUrl"
                className="block text-sm font-bold text-vailo-dark mb-1.5"
              >
                Location
              </label>
              <p className="text-xs text-gray-500 mb-2">
                Paste a Google Maps place link, or write the place / address (e.g. Kalathas, Chania).
              </p>
              <div className="relative">
                <MapPin
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                />
                <input
                  id="agentLocationUrl"
                  type="text"
                  value={form.locationUrl}
                  onChange={(e) => patchField('locationUrl', e.target.value)}
                  placeholder="Maps link or place name / address"
                  className={`${fieldClass('locationUrl')} pl-9`}
                  autoComplete="off"
                />
              </div>
              {fieldErrors.locationUrl ? (
                <p className="text-xs text-red-600 mt-1.5">{fieldErrors.locationUrl}</p>
              ) : null}
            </div>
          </div>

          <div className="mt-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-slate-100 pt-5">
            <p className="text-xs text-gray-400">
              Next: a prompt ready to paste into your AI Agent.
            </p>
            <AdminButton type="button" onClick={handleGenerate} className="sm:min-w-[11rem]">
              <ArrowRight size={16} />
              Generate prompt
            </AdminButton>
          </div>

          {promptVisible && promptText ? (
            <div id="listing-agent-prompt" className="mt-8 space-y-5">
              <div className="rounded-2xl border border-slate-100 bg-white p-4 sm:p-5">
                <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-gray-400 mb-1.5">
                  AI Agent · How to use
                </p>
                <h2 className="text-lg font-bold text-vailo-dark">
                  Ready to paste into your AI Agent
                </h2>
                <ol className="mt-3 space-y-2 text-sm text-gray-500 leading-relaxed list-decimal list-inside">
                  <li>
                    Click <strong className="text-vailo-dark">Copy prompt</strong> below.
                  </li>
                  <li>
                    Open a <strong className="text-vailo-dark">new AI Agent</strong> chat.
                  </li>
                  <li>Paste the prompt and send it. Let the AI Agent work on its own.</li>
                  <li>
                    When the Vailo admin login screen appears, take control, sign in, then let the AI
                    Agent continue.
                  </li>
                  <li>
                    When it finishes, it should reply with the new listing’s admin link and any
                    missing fields for you to fill in.
                  </li>
                </ol>
              </div>

              <div className="rounded-3xl border border-slate-100 bg-white overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-100">
                  <div>
                    <p className="text-sm font-bold text-vailo-dark flex items-center gap-2">
                      <Bot size={15} className="text-vailo-teal" />
                      AI Agent prompt
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Includes your name, URL, and location — copy the whole block.
                    </p>
                  </div>
                  <AdminButton type="button" variant="accent" onClick={() => void handleCopy()}>
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? 'Copied' : 'Copy prompt'}
                  </AdminButton>
                </div>
                <pre className="p-4 sm:p-5 text-[12px] sm:text-[13px] leading-relaxed text-gray-700 whitespace-pre-wrap break-words font-mono max-h-[28rem] overflow-y-auto bg-white">
                  {promptText}
                </pre>
              </div>
            </div>
          ) : null}
        </div>

        <aside className="order-1 lg:order-2 lg:sticky lg:top-24">
          <AddPropertyGuestPortalPreview
            draft={previewDraft}
            stepLabel={
              promptVisible ? 'AI Agent · Prompt ready' : 'AI Agent · Listing details'
            }
          />
        </aside>
      </div>
    </div>
  );
}
