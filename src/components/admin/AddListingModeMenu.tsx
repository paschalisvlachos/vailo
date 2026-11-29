import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, ChevronDown, ListChecks, Plus } from 'lucide-react';
import { adminPath } from '../../lib/adminRoutes';

type AddListingModeMenuProps = {
  /** Guided setup destination (current add-property wizard). */
  guidedHref: string;
  /** AI Agent destination. Defaults to listing-import. */
  aiHref?: string;
  className?: string;
  disabled?: boolean;
  disabledTitle?: string;
};

export default function AddListingModeMenu({
  guidedHref,
  aiHref = adminPath('/listing-import'),
  className = '',
  disabled = false,
  disabledTitle,
}: AddListingModeMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (disabled) {
    return (
      <button
        type="button"
        disabled
        title={disabledTitle}
        className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-bold bg-[#2ec4b6] text-white border border-[#2ec4b6] opacity-50 cursor-not-allowed ${className}`}
      >
        <Plus size={18} />
        Add listing
        <ChevronDown size={16} className="opacity-80" />
      </button>
    );
  }

  return (
    <div className={`relative inline-flex ${className}`} ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-bold transition-colors bg-[#2ec4b6] hover:bg-[#26a99d] text-white border border-[#2ec4b6] w-full"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={menuId}
      >
        <Plus size={18} />
        Add listing
        <ChevronDown size={16} className={`opacity-90 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          className="absolute right-0 top-full mt-1.5 w-[min(100vw-2rem,18.5rem)] bg-white py-1.5 z-50 rounded-lg border border-[#e1e1e1] shadow-[0_10px_10px_0_rgba(0,0,0,0.08)]"
        >
          <Link
            to={guidedHref}
            role="menuitem"
            className="flex items-start gap-3 px-3.5 py-2.5 text-left hover:bg-[#f5f6f8] transition-colors"
            onClick={() => setOpen(false)}
          >
            <span className="mt-0.5 h-8 w-8 rounded-md bg-[#2ec4b6]/15 text-vailo-teal flex items-center justify-center shrink-0">
              <ListChecks size={16} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-bold text-vailo-dark">Guided setup</span>
              <span className="block text-xs text-gray-500 mt-0.5 leading-snug">
                Step-by-step with Maps auto-fill
              </span>
            </span>
          </Link>
          <Link
            to={aiHref}
            role="menuitem"
            className="flex items-start gap-3 px-3.5 py-2.5 text-left hover:bg-[#f5f6f8] transition-colors"
            onClick={() => setOpen(false)}
          >
            <span className="mt-0.5 h-8 w-8 rounded-md bg-[#2ec4b6]/15 text-vailo-teal flex items-center justify-center shrink-0">
              <Bot size={16} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-bold text-vailo-dark">AI Agent</span>
              <span className="block text-xs text-gray-500 mt-0.5 leading-snug">
                Build a draft from listing links
              </span>
            </span>
          </Link>
        </div>
      ) : null}
    </div>
  );
}
