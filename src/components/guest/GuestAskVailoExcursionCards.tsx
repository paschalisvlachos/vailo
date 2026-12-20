import { ChevronRight, Compass, MapPin } from 'lucide-react';
import type { AskVailoExcursionCard } from '../../lib/guestAskVailoLocal';
import GuestAskVailoCarousel from './GuestAskVailoCarousel';

type Props = {
  excursions: AskVailoExcursionCard[];
  onOpen?: (listingKey: string) => void;
};

export default function GuestAskVailoExcursionCards({ excursions, onOpen }: Props) {
  if (!excursions.length) return null;

  const groups: Array<{ category: string; excursions: AskVailoExcursionCard[] }> = [];
  for (const excursion of excursions) {
    const last = groups[groups.length - 1];
    if (last && last.category === excursion.category) last.excursions.push(excursion);
    else groups.push({ category: excursion.category, excursions: [excursion] });
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <GuestAskVailoCarousel
          key={group.category || 'excursions'}
          title={group.category}
          count={group.excursions.length}
        >
          {group.excursions.map((excursion) => (
            <ExcursionCard
              key={excursion.listingKey || excursion.id}
              excursion={excursion}
              onOpen={onOpen}
            />
          ))}
        </GuestAskVailoCarousel>
      ))}
    </div>
  );
}

function ExcursionCard({
  excursion,
  onOpen,
}: {
  excursion: AskVailoExcursionCard;
  onOpen?: (listingKey: string) => void;
}) {
  return (
    <article className="w-[min(17.5rem,78vw)] shrink-0 snap-start overflow-hidden rounded-[1.05rem] border border-[#EEEAE3] bg-white shadow-[0_10px_24px_-16px_rgba(10,47,50,0.4)]">
      <div className="relative aspect-[5/2.55] bg-[#E8E4DC]">
        {excursion.photoUrl ? (
          <img
            src={excursion.photoUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-[#C5A059]">
            <Compass size={28} />
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2 p-3">
        <div>
          <h3 className="truncate text-[14px] font-semibold leading-snug text-[#0A2F32]">
            {excursion.title}
          </h3>
          {excursion.detail ? (
            <p className="mt-1 line-clamp-1 text-[11px] leading-snug text-[#7A7266]">{excursion.detail}</p>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C564C]">
          {excursion.priceLabel ? (
            <span className="truncate font-semibold text-[#0A2F32]">{excursion.priceLabel}</span>
          ) : (
            <span />
          )}
          {excursion.providerName ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[#7A7266]">
              <MapPin size={11} />
              {excursion.providerName}
            </span>
          ) : null}
        </div>
        {onOpen ? (
          <button
            type="button"
            onClick={() => onOpen(excursion.listingKey || excursion.id)}
            className="mt-0.5 inline-flex w-full items-center justify-center gap-1 rounded-full bg-[#C5A059] px-3 py-2.5 text-[12px] font-semibold text-white hover:bg-[#B8924A] transition-colors"
          >
            View details
            <ChevronRight size={14} />
          </button>
        ) : null}
      </div>
    </article>
  );
}
