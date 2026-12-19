import { MapPin } from 'lucide-react';
import { isValidExternalUrl, openExternalUrl } from '../../lib/geocoding';
import type { AskVailoLocalPlace } from '../../lib/guestAskVailoLocal';
import MirroredPhotoImg from '../shared/MirroredPhotoImg';

type Props = {
  places: AskVailoLocalPlace[];
};

export default function GuestAskVailoPlaceCards({ places }: Props) {
  if (!places.length) return null;

  const groups: Array<{ category: string; places: AskVailoLocalPlace[] }> = [];
  for (const place of places) {
    const last = groups[groups.length - 1];
    if (last && last.category === place.category) last.places.push(place);
    else groups.push({ category: place.category, places: [place] });
  }
  const showHeadings = groups.length > 1;

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <div key={group.category || 'places'} className="space-y-2.5">
          {showHeadings && group.category ? (
            <p className="px-0.5 text-[11px] font-bold uppercase tracking-wide text-[#0B4F5C]/70">
              {group.category}
            </p>
          ) : null}
          {group.places.map((place) => {

        const mapsUrl = place.googleMapsUrl && isValidExternalUrl(place.googleMapsUrl)
          ? place.googleMapsUrl
          : '';
        const distance =
          place.distanceKm != null && Number.isFinite(place.distanceKm)
            ? `${place.distanceKm < 10 ? place.distanceKm.toFixed(1) : Math.round(place.distanceKm)} km`
            : '';

        const body = (
          <>
            <div className="h-[72px] w-[72px] rounded-xl overflow-hidden bg-white border border-[#0B4F5C]/8 shrink-0">
              {place.photoUrl ? (
                <MirroredPhotoImg
                  src={place.photoUrl}
                  alt=""
                  className="h-full w-full object-cover"
                  mirrorContext={{ googlePlaceId: place.googlePlaceId || undefined }}
                  fallback={
                    <div className="h-full w-full flex items-center justify-center text-[#0B4F5C]/35">
                      <MapPin size={20} />
                    </div>
                  }
                />
              ) : (
                <div className="h-full w-full flex items-center justify-center text-[#0B4F5C]/35 bg-[#F7F4EE]">
                  <MapPin size={20} />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-snug text-[#0B4F5C]">{place.name}</p>
              <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-[#C5A059]">
                {[place.category, distance].filter(Boolean).join(' · ')}
              </p>
              {place.detail ? (
                <p className="mt-1 text-sm leading-relaxed text-gray-600 line-clamp-2">{place.detail}</p>
              ) : null}
            </div>
          </>
        );

        const className =
          'w-full text-left flex gap-3 rounded-2xl border border-[#0B4F5C]/10 bg-[#F7F4EE] p-2.5';

        return mapsUrl ? (
          <button
            key={place.id}
            type="button"
            onClick={() => openExternalUrl(mapsUrl)}
            className={`${className} hover:border-[#C5A059]/40 hover:bg-[#C5A059]/10 transition-colors`}
          >
            {body}
          </button>
        ) : (
          <div key={place.id} className={className}>
            {body}
          </div>
        );
          })}
        </div>
      ))}
    </div>
  );
}
