import { useEffect, useState } from 'react';

type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FsElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};
type LockableScreenOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
  unlock?: () => void;
};

function getFullscreenElement() {
  const doc = document as FsDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isFullscreenSupported() {
  if (typeof document === 'undefined') return false;
  const doc = document as FsDocument;
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

async function toggleFullscreen() {
  const doc = document as FsDocument;
  const orientation =
    typeof screen !== 'undefined'
      ? (screen.orientation as LockableScreenOrientation | undefined)
      : undefined;

  try {
    if (getFullscreenElement()) {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else await doc.webkitExitFullscreen?.();
      try {
        orientation?.unlock?.();
      } catch {
        // Some browsers do not implement orientation unlock.
      }
      return;
    }

    const el = document.documentElement as FsElement;
    if (el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: 'hide' });
    } else {
      await el.webkitRequestFullscreen?.();
    }

    // On supported mobile browsers, landscape locking is normally allowed
    // only after entering fullscreen. This is still a user-initiated action.
    try {
      await orientation?.lock?.('landscape');
    } catch {
      // Fullscreen may still work even if this browser cannot lock orientation.
    }
  } catch {
    // Browser refused the fullscreen request; users can rotate the device manually.
  }
}

interface Props {
  className?: string;
}

export function FullscreenButton({ className = '' }: Props) {
  const [supported] = useState(isFullscreenSupported);
  const [isFullscreen, setIsFullscreen] = useState(() => supported && !!getFullscreenElement());

  useEffect(() => {
    if (!supported) return;
    const sync = () => setIsFullscreen(!!getFullscreenElement());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, [supported]);

  if (!supported) return null;

  const label = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen and landscape mode';

  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid="fullscreen-btn"
      onClick={(e) => {
        e.currentTarget.blur();
        void toggleFullscreen();
      }}
      aria-label={label}
      title={label}
      className={`flex items-center justify-center rounded border border-white/15 text-slate-200 cursor-pointer ${className}`}
    >
      {isFullscreen ? (
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M8 3v3a2 2 0 0 1-2 2H3" />
          <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
          <path d="M3 16h3a2 2 0 0 1 2 2v3" />
          <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M8 3H5a2 2 0 0 0-2 2v3" />
          <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
          <path d="M3 16v3a2 2 0 0 0 2 2h3" />
          <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
        </svg>
      )}
    </button>
  );
}
