import { FileText, Loader2 } from 'lucide-react';
import type { BrochureFormat } from '../../lib/listingBrochureLayout';

type Props = {
  listingName: string;
  busyFormat: BrochureFormat | null;
  disabled?: boolean;
  title?: string;
  onDownload: (format: BrochureFormat) => void;
};

export default function ListingBrochureActions({
  listingName,
  busyFormat,
  disabled = false,
  title,
  onDownload,
}: Props) {
  const busy = busyFormat != null;
  const blocked = disabled || busy;
  const cursorClass = blocked ? 'cursor-not-allowed' : 'cursor-pointer';

  return (
    <div
      className={`flex items-center text-sm font-medium text-vailo-teal whitespace-nowrap ${
        disabled ? 'opacity-50' : ''
      }`}
      role="group"
      aria-label={`Download brochures for ${listingName}`}
      title={title}
    >
      {busy ? (
        <Loader2 size={14} className="mr-1.5 animate-spin shrink-0" aria-hidden />
      ) : (
        <FileText size={14} className="mr-1.5 shrink-0" aria-hidden />
      )}
      <button
        type="button"
        onClick={() => onDownload('A4')}
        disabled={blocked}
        aria-label={`Download A4 brochure for ${listingName}`}
        aria-busy={busyFormat === 'A4'}
        className={`hover:text-vailo-dark disabled:opacity-50 ${cursorClass}`}
      >
        A4
      </button>
      <span className="mx-1 text-vailo-teal/80" aria-hidden>
        /
      </span>
      <button
        type="button"
        onClick={() => onDownload('A5')}
        disabled={blocked}
        aria-label={`Download A5 brochure for ${listingName}`}
        aria-busy={busyFormat === 'A5'}
        className={`hover:text-vailo-dark disabled:opacity-50 ${cursorClass}`}
      >
        A5
      </button>
      <span className="ml-1">Brochures</span>
    </div>
  );
}
