import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ImgHTMLAttributes,
  type ReactNode,
} from 'react';
import {
  isGoogleCdnPlacePhotoUrl,
  isGooglePlacesPhotoUrl,
  isPlacesApiMediaPhotoUrl,
  isPlacesPhotoResourceName,
  mirrorPlacePhotoUrl,
  type MirrorPlacePhotoParams,
} from '../../lib/placePhotoResolver';
import { extractGooglePlaceIdFromPhotoUrl } from '../../lib/adminPhotoUrl';
import { getCachedMirrorResult } from '../../lib/photoMirrorCache';

export type MirrorContext = Pick<
  MirrorPlacePhotoParams,
  | 'country'
  | 'areaId'
  | 'docId'
  | 'googlePlaceId'
  | 'propertyId'
  | 'propertyTypeId'
  | 'propertyGemId'
>;

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src?: string | null;
  mirrorContext?: MirrorContext;
  /** Called when a Google URL was mirrored to Firebase Storage (e.g. persist to Firestore). */
  onMirrored?: (firebaseUrl: string) => void;
  fallback?: ReactNode;
};

/** Google hotlinks that cannot reliably load in <img> (403 / metered). */
function needsForcedMirror(url: string): boolean {
  return (
    isPlacesApiMediaPhotoUrl(url) ||
    isPlacesPhotoResourceName(url) ||
    isGoogleCdnPlacePhotoUrl(url)
  );
}

/**
 * Renders place photos from Firebase Storage when needed.
 * Google CDN / Places media URLs are mirrored (queued, viewport-aware) so large
 * area lists do not stampede Cloud Functions.
 */
export default function MirroredPhotoImg({
  src,
  mirrorContext,
  onMirrored,
  fallback = null,
  alt = '',
  ...imgProps
}: Props) {
  const [displaySrc, setDisplaySrc] = useState(() => {
    const trimmed = String(src || '').trim();
    if (!trimmed) return '';
    if (needsForcedMirror(trimmed)) return '';
    return trimmed;
  });
  const [showFallback, setShowFallback] = useState(false);
  const [isMirroring, setIsMirroring] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const onMirroredRef = useRef(onMirrored);
  onMirroredRef.current = onMirrored;
  const mirrorContextRef = useRef(mirrorContext);
  mirrorContextRef.current = mirrorContext;
  const mirrorStartedForSrc = useRef('');

  const runMirror = useCallback((trimmed: string) => {
    if (!trimmed || mirrorStartedForSrc.current === trimmed) return;
    mirrorStartedForSrc.current = trimmed;

    const cached = getCachedMirrorResult(trimmed);
    if (cached) {
      setDisplaySrc(cached);
      setIsMirroring(false);
      setShowFallback(false);
      onMirroredRef.current?.(cached);
      return;
    }
    if (cached === null) {
      setIsMirroring(false);
      setShowFallback(true);
      return;
    }

    setIsMirroring(true);
    setShowFallback(false);

    const ctx = mirrorContextRef.current;
    const googlePlaceId = ctx?.googlePlaceId || extractGooglePlaceIdFromPhotoUrl(trimmed);

    void mirrorPlacePhotoUrl({
      photoUrl: trimmed,
      country: ctx?.country,
      areaId: ctx?.areaId,
      docId: ctx?.docId,
      googlePlaceId,
      propertyId: ctx?.propertyId,
      propertyTypeId: ctx?.propertyTypeId,
      propertyGemId: ctx?.propertyGemId,
    })
      .then((mirrored) => {
        setIsMirroring(false);
        if (mirrored && !isGooglePlacesPhotoUrl(mirrored)) {
          setDisplaySrc(mirrored);
          setShowFallback(false);
          onMirroredRef.current?.(mirrored);
          return;
        }
        setShowFallback(true);
      })
      .catch(() => {
        setIsMirroring(false);
        setShowFallback(true);
      });
  }, []);

  useEffect(() => {
    const trimmed = String(src || '').trim();
    mirrorStartedForSrc.current = '';
    setShowFallback(false);
    setIsMirroring(false);

    if (!trimmed) {
      setDisplaySrc('');
      return;
    }

    const cached = getCachedMirrorResult(trimmed);
    if (cached) {
      setDisplaySrc(cached);
      return;
    }

    if (!needsForcedMirror(trimmed)) {
      setDisplaySrc(trimmed);
      return;
    }

    // Must mirror — wait until near viewport (large Chania lists).
    setDisplaySrc('');
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      runMirror(trimmed);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          runMirror(trimmed);
          observer.disconnect();
        }
      },
      { rootMargin: '240px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    src,
    mirrorContext?.country,
    mirrorContext?.areaId,
    mirrorContext?.docId,
    mirrorContext?.googlePlaceId,
    mirrorContext?.propertyId,
    mirrorContext?.propertyTypeId,
    mirrorContext?.propertyGemId,
    runMirror,
  ]);

  if (!src || showFallback) {
    return <span ref={rootRef}>{fallback}</span>;
  }

  if (isMirroring || !displaySrc) {
    return <span ref={rootRef}>{fallback}</span>;
  }

  const needsNoReferrer =
    isGooglePlacesPhotoUrl(displaySrc) || isGoogleCdnPlacePhotoUrl(displaySrc);

  return (
    <span ref={rootRef} className="contents">
      <img
        {...imgProps}
        src={displaySrc}
        alt={alt}
        {...(needsNoReferrer ? { referrerPolicy: 'no-referrer' as const } : {})}
        onError={() => {
          const trimmed = String(src || '').trim();
          if (trimmed && needsForcedMirror(trimmed)) {
            setDisplaySrc('');
            runMirror(trimmed);
            return;
          }
          setShowFallback(true);
        }}
      />
    </span>
  );
}
