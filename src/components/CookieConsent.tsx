import { useState, useEffect } from 'react';
import { Cookie, ShieldCheck, BarChart2 } from 'lucide-react';
import { Link } from 'react-router-dom';

const STORAGE_KEY = 'php_cookie_consent';
const OPEN_EVENT = 'php:open-cookie-settings';

export type CookiePreferences = {
  essential: true;
  analytics: boolean;
  marketing: boolean;
};

export function getCookiePreferences(): CookiePreferences | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Re-open the consent banner from anywhere (e.g. footer "Cookie Settings"). */
export function openCookieSettings() {
  try {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT));
  } catch {
    /* noop */
  }
}

function savePreferences(prefs: CookiePreferences) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  try {
    window.dispatchEvent(new CustomEvent('php:cookie-consent-changed', {
      detail: { analytics: prefs.analytics, marketing: prefs.marketing },
    }));
  } catch {
    /* noop */
  }
}

export function CookieConsent() {
  // Initialize dismissed from localStorage synchronously so a stored consent
  // hides the banner on first paint — no flash, no reload race.
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try { return !!localStorage.getItem(STORAGE_KEY); } catch { return false; }
  });
  const [visible, setVisible] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);

  useEffect(() => {
    // Allow re-opening the banner from anywhere (footer link, account page).
    const onOpen = () => {
      const existing = getCookiePreferences();
      if (existing) {
        setAnalytics(!!existing.analytics);
        setMarketing(!!existing.marketing);
      }
      setShowDetails(true);
      setDismissed(false);
      setVisible(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen as EventListener);

    if (getCookiePreferences()) return () => window.removeEventListener(OPEN_EVENT, onOpen as EventListener);

    // Wait until the Research Gate is confirmed/dismissed before showing
    // the cookie banner — otherwise on small viewports the banner overlaps
    // the gate's primary CTA and the user can't enter the store.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const show = () => {
      if (getCookiePreferences()) return; // guard: consent may have been stored between mount and delayed show
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (getCookiePreferences()) return;
        setVisible(true);
      }, 1200);
    };

    const isGateBlocking = () => {
      try {
        const raw = localStorage.getItem('php_research_confirmed');
        if (!raw) return true;
        const { ts } = JSON.parse(raw);
        return !(Date.now() - ts < 30 * 864e5);
      } catch { return false; }
    };

    if (!isGateBlocking()) {
      show();
      return () => {
        if (timer) clearTimeout(timer);
        window.removeEventListener(OPEN_EVENT, onOpen as EventListener);
      };
    }

    // Wait for the gate to clear (covers both confirm and dismiss), with polling as fallback.
    const poll = setInterval(() => {
      if (!isGateBlocking() || !document.querySelector('[aria-label="Research use confirmation"]')) {
        clearInterval(poll);
        show();
      }
    }, 400);
    const onGateCleared = () => {
      clearInterval(poll);
      show();
    };
    window.addEventListener('php:research-gate-cleared', onGateCleared, { once: true });

    return () => {
      clearInterval(poll);
      window.removeEventListener('php:research-gate-cleared', onGateCleared);
      window.removeEventListener(OPEN_EVENT, onOpen as EventListener);
      if (timer) clearTimeout(timer);
    };
  }, []);

  /** Fade the bar out, then unmount once the 300ms transition finishes. */
  const closeWithFade = () => {
    setVisible(false);
    window.setTimeout(() => setDismissed(true), 320);
  };

  const acceptAll = () => {
    savePreferences({ essential: true, analytics: true, marketing: true });
    closeWithFade();
  };

  const rejectAll = () => {
    savePreferences({ essential: true, analytics: false, marketing: false });
    setAnalytics(false);
    setMarketing(false);
    closeWithFade();
  };

  const acceptSelected = () => {
    savePreferences({ essential: true, analytics, marketing });
    closeWithFade();
  };

  // Consent already stored → do not render the banner at all. The footer
  // "Cookie Settings" link dispatches OPEN_EVENT which resets `dismissed`.
  if (dismissed) return null;

  return (
    <div
      data-cookie-consent
      className={`fixed bottom-0 sm:bottom-4 left-0 right-0 sm:left-4 sm:right-4 z-[9999] flex justify-center transition-all duration-300 ease-out ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Cookie consent"
    >
      <div className="w-full sm:max-w-3xl bg-[var(--sf-card,#0b1a30)]/95 backdrop-blur-md border border-white/[0.08] sm:rounded-2xl shadow-2xl shadow-black/60 overflow-hidden">

        <div className="flex items-start gap-3 px-4 sm:px-5 pt-4 pb-3">
          {/* Friendly cookie mark */}
          <span
            aria-hidden="true"
            className="w-10 h-10 rounded-full bg-amber-400/15 border border-amber-300/25 flex items-center justify-center shrink-0"
          >
            <svg viewBox="0 0 32 32" className="w-6 h-6" role="presentation">
              <circle cx="16" cy="16" r="12" fill="#d9a15b" />
              <path d="M16 4a12 12 0 1 0 12 12 6 6 0 0 1-7-5 6 6 0 0 1-5-7z" fill="#c78b45" />
              <circle cx="12" cy="12.5" r="1.7" fill="#6b4423" />
              <circle cx="19.5" cy="18.5" r="1.7" fill="#6b4423" />
              <circle cx="13" cy="20" r="1.3" fill="#6b4423" />
              <circle cx="20" cy="11.5" r="1.1" fill="#6b4423" />
            </svg>
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-[var(--sf-text,#f0f6ff)] text-sm font-semibold leading-snug">
              We use cookies to make your experience smoother
            </p>
            <p className="text-[var(--sf-text2,#9cb8d9)] text-xs mt-1 leading-relaxed">
              Accept to unlock the best, most personalised version of the site. You can change your
              mind any time.{" "}
              <Link to="/privacy-policy" onClick={() => setVisible(false)} className="text-blue-300 underline hover:text-blue-200">
                Privacy Policy
              </Link>
            </p>
          </div>
        </div>

        {/* Details panel — CSS max-height transition, zero JS overhead */}
        <div
          className="overflow-hidden transition-all duration-220"
          style={{ maxHeight: showDetails ? '400px' : '0px', opacity: showDetails ? 1 : 0 }}
        >
          <div className="px-4 sm:px-5 py-4 space-y-2.5 border-b border-white/[0.06] max-h-[45vh] overflow-y-auto">

            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03]">
              <ShieldCheck className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[var(--sf-text,#f0f6ff)] text-xs font-semibold">Essential Cookies</p>
                  <span className="text-green-400 text-[10px] font-medium bg-green-400/10 px-2 py-0.5 rounded-full whitespace-nowrap">Always Active</span>
                </div>
                <p className="text-[var(--sf-text2,#9cb8d9)] text-[11px] mt-1 leading-relaxed">
                  Required for the site to function: cart, checkout, session. Cannot be disabled.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03]">
              <BarChart2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[var(--sf-text,#f0f6ff)] text-xs font-semibold">Analytics Cookies</p>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={analytics}
                    aria-label="Toggle analytics cookies"
                    onClick={() => setAnalytics(v => !v)}
                    className={"relative w-10 h-6 rounded-full transition-colors shrink-0 " + (analytics ? "bg-blue-600" : "bg-white/10")}
                  >
                    <span className="sr-only">Toggle analytics cookies</span>
                    <span aria-hidden="true" className={"absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform " + (analytics ? "translate-x-4" : "translate-x-0")} />
                  </button>
                </div>
                <p className="text-[var(--sf-text2,#9cb8d9)] text-[11px] mt-1 leading-relaxed">
                  Helps us understand site usage. No personal data stored.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03]">
              <Cookie className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[var(--sf-text,#f0f6ff)] text-xs font-semibold">Marketing Cookies</p>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={marketing}
                    aria-label="Toggle marketing cookies"
                    onClick={() => setMarketing(v => !v)}
                    className={"relative w-10 h-6 rounded-full transition-colors shrink-0 " + (marketing ? "bg-blue-600" : "bg-white/10")}
                  >
                    <span className="sr-only">Toggle marketing cookies</span>
                    <span aria-hidden="true" className={"absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform " + (marketing ? "translate-x-4" : "translate-x-0")} />
                  </button>
                </div>
                <p className="text-[var(--sf-text2,#9cb8d9)] text-[11px] mt-1 leading-relaxed">
                  Used for personalised ads. We do not share data without consent.
                </p>
              </div>
            </div>

          </div>
        </div>

        <div className="px-4 sm:px-5 pb-4 pt-1 flex flex-col sm:flex-row sm:items-center gap-2">
          <button
            onClick={acceptAll}
            className="w-full sm:flex-[2] min-h-[52px] bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-[#04180f] text-[15px] font-bold rounded-xl shadow-lg shadow-emerald-500/25 transition-all hover:shadow-emerald-400/35 hover:-translate-y-[1px]"
          >
            Accept all &amp; continue
          </button>
          <button
            onClick={rejectAll}
            className="w-full sm:flex-1 min-h-[44px] px-4 text-[var(--sf-text2,#9cb8d9)] hover:text-[var(--sf-text,#f0f6ff)] text-[13px] font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] rounded-xl transition-colors"
          >
            Only necessary
          </button>
          {showDetails ? (
            <button
              onClick={acceptSelected}
              className="w-full sm:w-auto min-h-[44px] px-4 text-[var(--sf-text2,#9cb8d9)] hover:text-[var(--sf-text,#f0f6ff)] text-[13px] font-medium border border-white/[0.1] hover:border-white/[0.2] rounded-xl transition-colors"
            >
              Save my choices
            </button>
          ) : (
            <button
              onClick={() => setShowDetails(true)}
              className="w-full sm:w-auto min-h-[44px] px-3 text-[var(--sf-muted,#7f9bbc)] hover:text-[var(--sf-text,#f0f6ff)] text-[13px] font-medium rounded-xl transition-colors"
            >
              Customise
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
