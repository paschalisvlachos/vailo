import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useToast } from '../../../context/ToastContext';
import { adminPath } from '../../../lib/adminRoutes';
import {
  Globe,
  MapPin,
  Grid,
  Layers,
  Map as MapIcon,
  Briefcase,
  Image as ImageIcon,
  ArrowRight,
  Plus,
  Loader2,
  Radar,
  Link2,
  Footprints,
} from 'lucide-react';
import AreaLanguagesCard from '../../../components/admin/AreaLanguagesCard';
import AreaNeighborsCard from '../../../components/admin/AreaNeighborsCard';
import AreaViatorDestinationCard from '../../../components/admin/AreaViatorDestinationCard';
import { loadCountryNames } from '../../../lib/countryNames';
import { areaIdFromName } from '../../../lib/ensureAreaDocument';
import { seedNewAreaCategories } from '../../../lib/copyAreaCategories';
import { clearPropertyTypeAreaContextCache } from '../../../lib/listingAreaContext';
import AdminPageHeader, {
  AdminCard,
  AdminButton,
  AdminLabel,
  AdminSelect,
  AdminInput,
  AdminSection,
} from '../../../components/admin/AdminPageHeader';

type AreaOption = { id: string; name: string };
type ModuleGroup = 'gems' | 'features' | 'other';

const MODULES: Array<{
  id: string;
  title: string;
  icon: typeof Grid;
  desc: string;
  group: ModuleGroup;
}> = [
  { id: 'local-gems-categories', title: 'Local Gems Categories', icon: Grid, desc: 'Category structure for local recommendations', group: 'gems' },
  { id: 'local-gems', title: 'Local Gems', icon: MapIcon, desc: 'Add restaurants, beaches, and experiences', group: 'gems' },
  { id: 'local-trails', title: 'Local Trails', icon: Footprints, desc: 'AllTrails hiking trails for Live like a local', group: 'gems' },
  { id: 'features-categories', title: 'Partner Categories', icon: Layers, desc: 'Category structure for partners', group: 'features' },
  { id: 'features', title: 'Master Partners', icon: Briefcase, desc: 'Area-wide cooperations: boat rentals, transfers, and more', group: 'features' },
  { id: 'features-photos', title: 'Partner Photos', icon: ImageIcon, desc: 'Default stock photos for partners', group: 'features' },
  { id: 'discovered-places', title: 'Discovered Places', icon: Radar, desc: 'Review curated and imported places before promoting to Local Gems', group: 'other' },
  { id: 'overlap-preview', title: 'Overlap preview', icon: Link2, desc: 'Preview home vs nearby guest content for a property pin', group: 'other' },
];

const MODULE_CARD_TONE: Record<ModuleGroup, string> = {
  gems: 'admin-module-card-gems',
  features: 'admin-module-card-features',
  other: '',
};

export default function AreaSelector() {
  const navigate = useNavigate();
  const toast = useToast();

  const [countries, setCountries] = useState<string[]>([]);
  const [selectedCountry, setSelectedCountry] = useState(localStorage.getItem('vailo_admin_country') || '');
  const [dbAreas, setDbAreas] = useState<AreaOption[]>([]);
  const [selectedAreaId, setSelectedAreaId] = useState('');
  const [newAreaName, setNewAreaName] = useState('');
  const [isAddingArea, setIsAddingArea] = useState(false);
  const [isLoadingCountries, setIsLoadingCountries] = useState(true);

  useEffect(() => {
    loadCountryNames()
      .then(setCountries)
      .catch((err) => {
        console.error('Failed to load countries:', err);
        setIsLoadingCountries(false);
      })
      .finally(() => setIsLoadingCountries(false));
  }, []);

  useEffect(() => {
    if (!selectedCountry) {
      setDbAreas([]);
      return;
    }

    const unsubscribe = onSnapshot(collection(db, 'countries', selectedCountry, 'areas'), (snapshot) => {
      const areasData = snapshot.docs
        .map((d) => ({
          id: d.id,
          name: String(d.data().name || d.id).trim() || d.id,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      setDbAreas(areasData);
    });

    return () => unsubscribe();
  }, [selectedCountry]);

  useEffect(() => {
    if (dbAreas.length === 0) {
      setSelectedAreaId('');
      return;
    }
    const stored = localStorage.getItem('vailo_admin_area') || '';
    const match =
      dbAreas.find((a) => a.id === stored) ||
      dbAreas.find((a) => a.name === stored) ||
      dbAreas.find((a) => a.id === stored.toLowerCase().replace(/\s+/g, '-'));
    setSelectedAreaId(match?.id || '');
  }, [dbAreas]);

  const handleCountryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedCountry(val);
    localStorage.setItem('vailo_admin_country', val);
    setSelectedAreaId('');
    localStorage.removeItem('vailo_admin_area');
  };

  const handleAreaChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedAreaId(val);
    localStorage.setItem('vailo_admin_area', val);
  };

  const handleAddArea = async () => {
    if (!newAreaName.trim() || !selectedCountry) return;

    const isDuplicate = dbAreas.some(
      (area) => area.name.toLowerCase() === newAreaName.trim().toLowerCase()
    );
    if (isDuplicate) {
      toast.warning('This area already exists in the database.');
      return;
    }

    setIsAddingArea(true);
    try {
      const finalName = newAreaName.trim();
      const areaId = areaIdFromName(finalName) || `area-${Date.now()}`;
      const now = new Date().toISOString();

      // Parent country docs must exist so prod→staging clone can discover area trees.
      await setDoc(
        doc(db, 'countries', selectedCountry),
        { name: selectedCountry, updatedAt: now },
        { merge: true }
      );

      await setDoc(doc(db, 'countries', selectedCountry, 'areas', areaId), {
        name: finalName,
        createdAt: now,
      });
      clearPropertyTypeAreaContextCache(selectedCountry, finalName);

      try {
        const seeded = await seedNewAreaCategories({
          country: selectedCountry,
          areaId,
        });
        if (seeded.featuresAdded > 0 || seeded.gemsAdded > 0) {
          toast.success(
            `Area added. Copied ${seeded.featuresAdded} partner and ${seeded.gemsAdded} gem categories.`
          );
        } else {
          toast.success('Area added. Copy categories from another area if needed.');
        }
      } catch (seedErr) {
        console.warn('Category seed failed for new area:', seedErr);
        toast.success('Area added. Copy partner/gem categories from another area next.');
      }

      setNewAreaName('');
      setSelectedAreaId(areaId);
      localStorage.setItem('vailo_admin_area', areaId);
    } catch (error) {
      console.error('Error adding area:', error);
      toast.error('Failed to add area to database.');
    } finally {
      setIsAddingArea(false);
    }
  };

  const selectedArea = dbAreas.find((a) => a.id === selectedAreaId);
  const isReady = selectedCountry.trim() !== '' && !!selectedArea;

  const handleCategoryClick = (categoryPath: string) => {
    if (!isReady || !selectedArea) return;
    navigate(
      adminPath(
        `/area/${encodeURIComponent(selectedCountry)}/${encodeURIComponent(selectedArea.id)}/${categoryPath}`
      )
    );
  };

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Area Functionality"
        description="Configure databases, AI rules, and services by location"
        icon={<Globe size={26} />}
      />

      <AdminSection title="Select target location" icon={<MapPin size={18} className="text-vailo-teal/60" />} className="mb-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-10">
          <div>
            <AdminLabel>1. Select country</AdminLabel>
            <AdminSelect value={selectedCountry} onChange={handleCountryChange} disabled={isLoadingCountries}>
              <option value="" disabled>
                {isLoadingCountries ? 'Loading countries…' : 'Choose a country'}
              </option>
              {countries.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </AdminSelect>
          </div>

          <div className={`transition-opacity duration-300 ${selectedCountry ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
            <AdminLabel>2. Select area / municipality</AdminLabel>
            <AdminSelect value={selectedAreaId} onChange={handleAreaChange} className="mb-3">
              <option value="" disabled>
                {dbAreas.length === 0 ? 'No areas found — add one below' : 'Choose an existing area'}
              </option>
              {dbAreas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </AdminSelect>

            <div className="flex gap-2">
              <AdminInput
                type="text"
                value={newAreaName}
                onChange={(e) => setNewAreaName(e.target.value)}
                placeholder="Or type a new area name…"
                onKeyDown={(e) => e.key === 'Enter' && handleAddArea()}
                className="flex-1"
              />
              <AdminButton variant="accent" onClick={handleAddArea} disabled={isAddingArea || !newAreaName.trim()} className="shrink-0">
                {isAddingArea ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                Add
              </AdminButton>
            </div>
          </div>
        </div>
      </AdminSection>

      {isReady && (
        <div className="mb-8 space-y-6">
          <AreaLanguagesCard
            country={selectedCountry}
            areaId={selectedArea.id}
            areaName={selectedArea.name}
          />
          <AreaNeighborsCard
            country={selectedCountry}
            areaId={selectedArea.id}
            areaName={selectedArea.name}
            allAreas={dbAreas}
          />
          <AreaViatorDestinationCard
            country={selectedCountry}
            areaId={selectedArea.id}
            areaName={selectedArea.name}
          />
        </div>
      )}

      <div>
        <h3 className={`text-lg font-bold font-luxury mb-5 ${isReady ? 'text-vailo-dark' : 'text-gray-400'}`}>
          Configuration modules
        </h3>

        {!isReady && (
          <AdminCard className="p-10 text-center mb-6 border-dashed border-gray-200 bg-vailo-surface-elevated">
            <Globe className="mx-auto text-gray-300 mb-3" size={36} />
            <p className="text-gray-500 font-medium">Select a country and area above to unlock modules.</p>
          </AdminCard>
        )}

        <div
          className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-5 transition-all duration-300 ${
            isReady ? 'opacity-100' : 'opacity-35 grayscale'
          }`}
        >
          {MODULES.map((mod) => (
            <button
              key={mod.id}
              type="button"
              disabled={!isReady}
              onClick={() => handleCategoryClick(mod.id)}
              className={`admin-module-card group disabled:cursor-not-allowed ${MODULE_CARD_TONE[mod.group] || 'disabled:hover:border-gray-100'}`}
            >
              <div
                className={`${
                  mod.group === 'gems' ? 'admin-icon-box-gold' : 'admin-icon-box'
                } mb-4 group-hover:bg-vailo-gold/15 group-hover:text-vailo-gold transition-colors`}
              >
                <mod.icon size={20} />
              </div>
              <h4 className="text-base font-bold text-vailo-dark font-luxury mb-1.5">{mod.title}</h4>
              <p className="text-sm text-gray-500 mb-5 flex-1 leading-relaxed">{mod.desc}</p>
              <span className="inline-flex items-center text-sm font-semibold text-vailo-teal group-hover:text-vailo-gold transition-colors">
                Configure <ArrowRight size={15} className="ml-1.5" />
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
