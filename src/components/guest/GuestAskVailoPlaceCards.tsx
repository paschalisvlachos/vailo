import { MapPin, Navigation } from 'lucide-react';
import { getItemMapLinks, isValidExternalUrl, openExternalUrl } from '../../lib/geocoding';
import type { AskVailoLocalPlace } from '../../lib/guestAskVailoLocal';
import MirroredPhotoImg from '../shared/MirroredPhotoImg';
import GuestAskVailoCarousel from './GuestAskVailoCarousel';

type Props = {
  places: AskVailoLocalPlace[];
  propertyId?: string | null;
  typeId?: string | null;
  mapAreaHint?: string;
};

export default function GuestAskVailoPlaceCards({
  places,
  propertyId,
  typeId,
  mapAreaHint = '',
}: Props) {
  if (!places.length) return null;

  const groups: Array<{ category: string; places: AskVailoLocalPlace[] }> = [];
  for (const place of places) {
    const last = groups[groups.length - 1];
    if (last && last.category === place.category) last.places.push(place);
    else groups.push({ category: place.category, places: [place] });
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <GuestAskVailoCarousel
          key={group.category || 'places'}
          title={group.category}
          count={group.places.length}
        >
          {group.places.map((place) => (
            <PlaceCard
              key={place.id}
              place={place}
              propertyId={propertyId}
              typeId={typeId}
              mapAreaHint={mapAreaHint}
            />
          ))}
        </GuestAskVailoCarousel>
      ))}
    </div>
  );
}

function PlaceCard({
  place,
  propertyId,
  typeId,
  mapAreaHint,
}: {
  place: AskVailoLocalPlace;
  propertyId?: string | null;
  typeId?: string | null;
  mapAreaHint: string;
}) {
  const mapLinks = getItemMapLinks(
    {
      title: place.name,
      googleMapsUrl: place.googleMapsUrl,
      googlePlaceId: place.googlePlaceId,
      latitude: place.latitude ?? undefined,
      longitude: place.longitude ?? undefined,
    },
    mapAreaHint
  );
  const canView = isValidExternalUrl(mapLinks.googleMapsUrl);
  const canGo = isValidExternalUrl(mapLinks.navigateUrl);
  const distance =
    place.distanceKm != null && Number.isFinite(place.distanceKm)
      ? `${place.distanceKm < 10 ? place.distanceKm.toFixed(1) : Math.round(place.distanceKm)} km`
      : '';

  return (
    <article className="w-[min(16.5rem,72vw)] shrink-0 snap-start">
      <div className="relative aspect-[4/3] overflow-hidden rounded-[0.85rem] bg-[#ECEAE4]">
        {place.photoUrl ? (
          <MirroredPhotoImg
            src={place.photoUrl}
            alt={place.name}
            className="h-full w-full object-cover"
            mirrorContext={{
              googlePlaceId: place.googlePlaceId || undefined,
              propertyId: propertyId || undefined,
              propertyTypeId: typeId || undefined,
            }}
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#0A3D3A] to-[#041C1E]" />
        )}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-[13px] font-semibold leading-snug text-[#0A2F32]">{place.name}</h3>
        <p className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-[#7A7266]">
          {[place.category, distance].filter(Boolean).join(' · ')}
        </p>
        {place.detail ? (
          <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-[#5C564C]">{place.detail}</p>
        ) : null}
      </div>
      {(canView || canGo) && (
        <div className="mt-2 flex gap-1.5">
          {canView ? (
            <button
              type="button"
              onClick={() => openExternalUrl(mapLinks.googleMapsUrl)}
              className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#E8DFD0] bg-[#FCFAF6] text-[11px] font-semibold text-[#0A2F32] hover:bg-[#F3EEE4] transition-colors"
            >
              <MapPin size={12} className="shrink-0 text-[#C5A059]" />
              View map
            </button>
          ) : null}
          {canGo ? (
            <button
              type="button"
              onClick={() => openExternalUrl(mapLinks.navigateUrl)}
              className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#0A4544] text-[11px] font-semibold text-white hover:bg-[#083937] transition-colors"
            >
              <Navigation size={12} className="shrink-0" />
              Navigate
            </button>
          ) : null}
        </div>
      )}
    </article>
  );
}
