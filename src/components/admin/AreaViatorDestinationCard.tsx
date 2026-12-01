import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { Compass, Loader2, Save, Search } from 'lucide-react';
import { db } from '../../lib/firebase';
import { useToast } from '../../context/ToastContext';
import {
  viatorListDestinations,
  type ViatorDestination,
} from '../../lib/viatorPartner';
import { AdminButton, AdminCard, AdminInput, AdminLabel } from './AdminPageHeader';

type Props = {
  country: string;
  areaId: string;
  areaName: string;
};

function destinationLabel(d: ViatorDestination): string {
  const id = String(d.destinationId ?? '').trim();
  const name = String(d.name || '').trim() || 'Unnamed';
  const type = String(d.type || '').trim();
  return type ? `${name} (${type}) · ${id}` : `${name} · ${id}`;
}

export default function AreaViatorDestinationCard({ country, areaId, areaName }: Props) {
  const toast = useToast();
  const [storedId, setStoredId] = useState('');
  const [draftId, setDraftId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [destinations, setDestinations] = useState<ViatorDestination[]>([]);
  const [destLoading, setDestLoading] = useState(false);
  const [destError, setDestError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!country || !areaId) return;
    setLoading(true);
    const unsub = onSnapshot(doc(db, 'countries', country, 'areas', areaId), (snap) => {
      const raw = snap.exists() ? snap.data()?.viatorDestinationId : '';
      const id = String(raw || '').trim();
      setStoredId(id);
      setDraftId(id);
      setLoading(false);
    });
    return () => unsub();
  }, [country, areaId]);

  const loadDestinations = async () => {
    setDestLoading(true);
    setDestError('');
    try {
      const list = await viatorListDestinations('en-US');
      setDestinations(list);
      if (list.length === 0) {
        toast.warning('No destinations returned — check VIATOR_API_KEY on Functions.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load destinations.';
      setDestError(msg);
      toast.error(msg);
    } finally {
      setDestLoading(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return destinations.slice(0, 40);
    return destinations
      .filter((d) => {
        const hay = `${d.name || ''} ${d.destinationId ?? ''} ${d.type || ''} ${d.iataCode || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 60);
  }, [destinations, query]);

  const dirty = draftId.trim() !== storedId.trim();

  const handleSave = async () => {
    setSaving(true);
    try {
      const next = draftId.trim();
      await updateDoc(doc(db, 'countries', country, 'areas', areaId), {
        viatorDestinationId: next || null,
        updatedAt: new Date().toISOString(),
      });
      setStoredId(next);
      toast.success(
        next
          ? `Viator destination ${next} linked to ${areaName}.`
          : `Viator destination cleared for ${areaName}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save destination.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminCard className="p-5 sm:p-6">
      <div className="flex items-start gap-3 mb-4">
        <span className="h-10 w-10 rounded-xl bg-vailo-teal/10 text-vailo-teal flex items-center justify-center shrink-0">
          <Compass size={18} />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-vailo-dark">Viator destination</h3>
          <p className="text-sm text-gray-500 mt-1 leading-relaxed">
            Map this area to a Viator destination so guest Book & Arrange can show the live
            partner catalog (affiliate commission — booking completes on Viator until Full +
            Booking access).
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500 py-4">
          <Loader2 size={16} className="animate-spin" /> Loading…
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <AdminLabel htmlFor="viatorDestinationId">Destination ID</AdminLabel>
            <AdminInput
              id="viatorDestinationId"
              value={draftId}
              onChange={(e) => setDraftId(e.target.value)}
              placeholder="e.g. 557"
              className="font-mono"
            />
            <p className="text-xs text-gray-500 mt-1">
              Numeric Viator destination ref (from taxonomy). Leave empty to hide Viator for
              this area.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <AdminButton
              type="button"
              variant="secondary"
              onClick={() => void loadDestinations()}
              disabled={destLoading}
            >
              {destLoading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Search size={16} />
              )}
              Load destination list
            </AdminButton>
            <AdminButton
              type="button"
              variant="primary"
              onClick={() => void handleSave()}
              disabled={saving || !dirty}
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              Save
            </AdminButton>
          </div>

          {destError ? <p className="text-sm text-red-600">{destError}</p> : null}

          {destinations.length > 0 ? (
            <div className="space-y-2">
              <AdminInput
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter destinations (e.g. Crete, Santorini)…"
              />
              <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-100">
                {filtered.map((d) => {
                  const id = String(d.destinationId ?? '').trim();
                  if (!id) return null;
                  const selected = draftId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDraftId(id)}
                      className={`w-full text-left px-3 py-2.5 text-sm transition-colors ${
                        selected
                          ? 'bg-vailo-teal/10 text-vailo-dark font-semibold'
                          : 'hover:bg-gray-50 text-gray-700'
                      }`}
                    >
                      {destinationLabel(d)}
                    </button>
                  );
                })}
                {filtered.length === 0 ? (
                  <p className="px-3 py-3 text-sm text-gray-500">No matches.</p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </AdminCard>
  );
}
