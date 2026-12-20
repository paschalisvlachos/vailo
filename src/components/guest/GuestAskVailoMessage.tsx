import { Compass, ShoppingBag } from 'lucide-react';
import {
  parseAskVailoReply,
  type AskVailoAction,
  type AskVailoInlinePart,
} from '../../lib/guestAskVailoFormat';
import type { AskVailoBookHandoff, AskVailoLocalHandoff } from '../../lib/guestAskVailoHandoff';
import type { AskVailoExcursionCard, AskVailoLocalPlace } from '../../lib/guestAskVailoLocal';
import GuestAskVailoExcursionCards from './GuestAskVailoExcursionCards';
import GuestAskVailoPlaceCards from './GuestAskVailoPlaceCards';

type Props = {
  text: string;
  bookLabel: string;
  localLabel: string;
  places?: AskVailoLocalPlace[];
  excursions?: AskVailoExcursionCard[];
  bookHandoff?: AskVailoBookHandoff;
  localHandoff?: AskVailoLocalHandoff;
  propertyId?: string | null;
  typeId?: string | null;
  mapAreaHint?: string;
  onOpenBookArrange?: (handoff?: AskVailoBookHandoff) => void;
  onOpenLiveLikeLocal?: (handoff?: AskVailoLocalHandoff) => void;
};

function ActionButton({
  action,
  label,
  onOpenBookArrange,
  onOpenLiveLikeLocal,
  bookHandoff,
  localHandoff,
}: {
  action: AskVailoAction;
  label: string;
  onOpenBookArrange?: (handoff?: AskVailoBookHandoff) => void;
  onOpenLiveLikeLocal?: (handoff?: AskVailoLocalHandoff) => void;
  bookHandoff?: AskVailoBookHandoff;
  localHandoff?: AskVailoLocalHandoff;
}) {
  const onClick =
    action === 'book'
      ? onOpenBookArrange
        ? () => onOpenBookArrange(bookHandoff)
        : undefined
      : onOpenLiveLikeLocal
        ? () => onOpenLiveLikeLocal(localHandoff)
        : undefined;
  if (!onClick) {
    return <span className="font-semibold text-[#0B4F5C]">{label}</span>;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 align-middle mx-0.5 my-0.5 rounded-full border border-[#C5A059]/45 bg-[#C5A059]/12 px-2.5 py-1 text-[13px] font-semibold text-[#0B4F5C] hover:bg-[#C5A059]/22 transition-colors"
    >
      {action === 'book' ? <ShoppingBag size={13} /> : <Compass size={13} />}
      {label}
    </button>
  );
}

function InlineParts({
  parts,
  onOpenBookArrange,
  onOpenLiveLikeLocal,
  bookHandoff,
  localHandoff,
}: {
  parts: AskVailoInlinePart[];
  onOpenBookArrange?: (handoff?: AskVailoBookHandoff) => void;
  onOpenLiveLikeLocal?: (handoff?: AskVailoLocalHandoff) => void;
  bookHandoff?: AskVailoBookHandoff;
  localHandoff?: AskVailoLocalHandoff;
}) {
  return (
    <>
      {parts.map((part, index) =>
        part.type === 'text' ? (
          <span key={`t-${index}`}>{part.text}</span>
        ) : (
          <ActionButton
            key={`a-${index}`}
            action={part.action}
            label={part.label}
            onOpenBookArrange={onOpenBookArrange}
            onOpenLiveLikeLocal={onOpenLiveLikeLocal}
            bookHandoff={bookHandoff}
            localHandoff={localHandoff}
          />
        )
      )}
    </>
  );
}

export default function GuestAskVailoMessage({
  text,
  bookLabel,
  localLabel,
  places,
  excursions,
  bookHandoff,
  localHandoff,
  propertyId,
  typeId,
  mapAreaHint,
  onOpenBookArrange,
  onOpenLiveLikeLocal,
}: Props) {
  const blocks = parseAskVailoReply(text);
  const hasStructuredResults = Boolean(places?.length || excursions?.length);
  const actions = new Set<AskVailoAction>();
  for (const block of blocks) {
    if (block.type !== 'paragraph') continue;
    for (const part of block.parts) {
      if (part.type === 'action') actions.add(part.action);
    }
  }
  if (/book\s*&\s*arrange|book and arrange/i.test(text)) actions.add('book');
  if (/live like a local/i.test(text)) actions.add('local');
  if (excursions?.length) actions.add('book');
  if (places?.length) actions.add('local');

  const cardAction: AskVailoAction | null =
    actions.has('book') && onOpenBookArrange
      ? 'book'
      : actions.has('local') && onOpenLiveLikeLocal
        ? 'local'
        : null;
  const onOpenCard =
    cardAction === 'book'
      ? () => onOpenBookArrange?.(bookHandoff)
      : cardAction === 'local'
        ? () => onOpenLiveLikeLocal?.(localHandoff)
        : undefined;

  return (
    <div className="space-y-3">
      {blocks.map((block, index) =>
        block.type === 'paragraph' ? (
          <p key={`p-${index}`} className="text-base leading-relaxed text-gray-800">
            <InlineParts
              parts={block.parts}
              onOpenBookArrange={onOpenBookArrange}
              onOpenLiveLikeLocal={onOpenLiveLikeLocal}
              bookHandoff={bookHandoff}
              localHandoff={localHandoff}
            />
          </p>
        ) : hasStructuredResults ? null : (
          <div key={`i-${index}`} className="space-y-2">
            {block.items.map((item, itemIndex) => {
              const body = (
                <>
                  <p className="text-[15px] font-semibold leading-snug text-[#0B4F5C]">{item.title}</p>
                  {item.detail ? (
                    <p className="mt-1 text-sm leading-relaxed text-gray-600">{item.detail}</p>
                  ) : null}
                </>
              );
              const className =
                'w-full text-left rounded-xl border border-[#0B4F5C]/10 bg-[#F7F4EE] px-3 py-2.5';
              return onOpenCard ? (
                <button
                  key={`${item.title}-${itemIndex}`}
                  type="button"
                  onClick={onOpenCard}
                  className={`${className} hover:border-[#C5A059]/40 hover:bg-[#C5A059]/10 transition-colors`}
                >
                  {body}
                </button>
              ) : (
                <div key={`${item.title}-${itemIndex}`} className={className}>
                  {body}
                </div>
              );
            })}
          </div>
        )
      )}

      {places?.length ? (
        <GuestAskVailoPlaceCards
          places={places}
          propertyId={propertyId}
          typeId={typeId}
          mapAreaHint={mapAreaHint}
        />
      ) : null}
      {excursions?.length ? (
        <GuestAskVailoExcursionCards
          excursions={excursions}
          onOpen={(listingKey) =>
            onOpenBookArrange?.(
              listingKey
                ? {
                    listingKeys: bookHandoff?.listingKeys?.length
                      ? bookHandoff.listingKeys
                      : [listingKey],
                    openListingKey: listingKey,
                  }
                : bookHandoff
            )
          }
        />
      ) : null}

      {actions.size > 0 && (
        <div className="flex flex-col gap-2 pt-1">
          {actions.has('book') && onOpenBookArrange ? (
            <button
              type="button"
              onClick={() => onOpenBookArrange(bookHandoff)}
              className="guest-btn-action w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0B4F5C] text-[#C5A059] hover:bg-[#083a43] transition-colors"
            >
              <ShoppingBag size={16} />
              {bookLabel}
            </button>
          ) : null}
          {actions.has('local') && onOpenLiveLikeLocal ? (
            <button
              type="button"
              onClick={() => onOpenLiveLikeLocal(localHandoff)}
              className="guest-btn-action w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-[#0B4F5C]/15 bg-white text-[#0B4F5C] hover:bg-[#0B4F5C]/5 transition-colors"
            >
              <Compass size={16} />
              {localLabel}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
