/**
 * NewsletterPopup — dismissible email-capture modal for the homepage.
 *
 * Behaviour:
 *  - Waits `delaySeconds` after mount, then opens (if enabled + not seen).
 *  - Skips if `phlabs_newsletter_seen` timestamp < cooldownDays old.
 *  - Skips if the signed-in user's email is already in `emailSubscribers`.
 *  - Locks focus, closes on Escape or backdrop click.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { X, Loader2, CheckCircle2, Mail, ImageOff } from 'lucide-react';
// Firebase SDK loaded lazily — auth is only read deep in an async effect.

import {
  getPopupConfig,
  type PopupConfig,
  DEFAULT_POPUP_CONFIG,
} from '@/lib/newsletter-config';
import {
  subscribeToNewsletter,
  isEmailSubscribed,
  emailSchema,
} from '@/lib/newsletter';
import { cfImgProps, cfSrcSet, cfImg } from '@/lib/cf-image';

/**
 * Responsive image sizing.
 *
 * Popup image slot:
 *   - mobile: full modal width (max 520px, minus small padding) at h-40
 *   - desktop (≥768px): fixed 180px column at h-full (~360-480px tall)
 *
 * At dpr=3 the mobile slot can consume ~1500px; 720w covers that comfortably
 * after CF's AVIF/WebP negotiation. Widths chosen so the browser picks the
 * smallest candidate that still beats the CSS pixel × dpr requirement.
 */
// Widths cover up to 3x DPR of the largest render size (~520px CSS on mobile
// → ~1560px physical). Anything smaller than that looks soft on modern phones.
const POPUP_IMG_WIDTHS = [360, 540, 720, 1080, 1440, 1600];
const POPUP_IMG_SIZES = '(min-width: 768px) 360px, min(100vw, 520px)';

const STORAGE_KEY = 'phlabs_newsletter_seen';
const DEBUG_KEY = 'phlabs_newsletter_debug';

function safeColor(value: string | undefined, fallback: string) {
  if (!value) return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-f]{6}$/i.test(trimmed) ? trimmed : fallback;
}

/** Reads debug flags from URL (?newsletter=preview|reset|debug) and localStorage. */
function readDebugFlags(): { force: boolean; reset: boolean; persist: boolean } {
  if (typeof window === 'undefined') return { force: false, reset: false, persist: false };
  const params = new URLSearchParams(window.location.search);
  const q = (params.get('newsletter') ?? '').toLowerCase();
  const persist = window.localStorage.getItem(DEBUG_KEY) === '1';
  return {
    force: q === 'preview' || q === 'debug' || persist,
    reset: q === 'reset' || q === 'preview',
    persist: q === 'debug' || persist,
  };
}

function withinCooldown(cooldownDays: number): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    const ageMs = Date.now() - ts;
    return ageMs < cooldownDays * 24 * 60 * 60 * 1000;
  } catch {
    return true; // fail-closed: don't nag if storage is unavailable
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

/** Public helper — clears the cooldown timestamp so the popup can show again. */
export function clearNewsletterCooldown() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Public helper — enables/disables persistent debug mode (force-show on every load). */
export function setNewsletterDebug(enabled: boolean) {
  try {
    if (enabled) window.localStorage.setItem(DEBUG_KEY, '1');
    else window.localStorage.removeItem(DEBUG_KEY);
  } catch {
    /* ignore */
  }
}

export function isNewsletterDebugEnabled(): boolean {
  try {
    return window.localStorage.getItem(DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

export default function NewsletterPopup() {
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false); // controls animation
  const [config, setConfig] = useState<PopupConfig>(DEFAULT_POPUP_CONFIG);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);
  // Preload outcome — flipped by the warm-up Image() in the boot effect.
  //   'idle'    — no image configured or preload hasn't started
  //   'loading' — preloader is fetching
  //   'ready'   — preloader decoded successfully; safe to render <img>
  //   'failed'  — preload errored or timed out; render fallback instead
  const [preloadStatus, setPreloadStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [debugForced, setDebugForced] = useState(false);

  const close = useCallback(() => {
    // In debug/force mode, don't persist a "seen" marker so the popup
    // can be reopened for repeated testing.
    if (!debugForced) markSeen();
    setVisible(false);
    // let fade-out play out before unmount
    window.setTimeout(() => setOpen(false), 250);
  }, [debugForced]);

  // Boot: fetch config, respect cooldown, respect existing subscriber
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flags = readDebugFlags();
    if (flags.reset) clearNewsletterCooldown();
    if (flags.force) setDebugForced(true);
    if (flags.force || flags.reset) {
      // Log once so a tester knows debug mode is active.
      console.info('[NewsletterPopup] debug mode:', flags);
    }

    (async () => {
      const cfg = await getPopupConfig();
      if (cancelled) return;
      setConfig(cfg);

      // Warm the browser cache for the popup image during the delay window
      // so it's already decoded by the time the modal mounts. Avoids the
      // "image loads slowly after popup opens" flash.
      if (cfg.imageUrl && cfg.imageUrl.trim() && typeof window !== 'undefined') {
        setPreloadStatus('loading');
        try {
          const preloader = new window.Image();
          preloader.decoding = 'async';
          (preloader as any).fetchPriority = 'low';
          const srcset = cfSrcSet(cfg.imageUrl, POPUP_IMG_WIDTHS, { quality: 90, fit: 'cover' });
          if (srcset) {
            (preloader as any).sizes = POPUP_IMG_SIZES;
            preloader.srcset = srcset;
          }
          preloader.onload = () => {
            if (!cancelled) setPreloadStatus('ready');
          };
          preloader.onerror = () => {
            if (!cancelled) setPreloadStatus('failed');
          };
          preloader.src = cfImg(cfg.imageUrl, { width: 480, quality: 90, fit: 'cover' }) || cfg.imageUrl;

          // Safety timeout — if the image hasn't decoded by the time the
          // modal shows, treat it as failed so users don't sit on a
          // shimmering blank slot. Budget = delaySeconds + 5s cushion.
          const timeoutMs = Math.max(0, cfg.delaySeconds) * 1000 + 5_000;
          window.setTimeout(() => {
            if (cancelled) return;
            setPreloadStatus((prev) => (prev === 'loading' ? 'failed' : prev));
          }, timeoutMs);
        } catch {
          if (!cancelled) setPreloadStatus('failed');
        }
      }

      if (flags.force) {
        // Force-show immediately, bypass cooldown + subscribed checks + enabled flag.
        setOpen(true);
        requestAnimationFrame(() => setVisible(true));
        return;
      }

      if (!cfg.isEnabled) return;
      if (withinCooldown(cfg.cooldownDays)) return;

      let currentEmail: string | undefined;
      try {
        const { auth } = await import('@/lib/firebase');
        currentEmail = auth.currentUser?.email ?? undefined;
      } catch { /* SDK chunk unavailable — treat as anonymous */ }
      if (currentEmail) {
        const already = await isEmailSubscribed(currentEmail);
        if (cancelled || already) return;
      }

      // Don't stack the popup on top of the cookie-consent banner — wait
      // until the visitor has made a consent choice. Poll every 5s; after
      // ~30s open anyway so consent-disabled setups still get the popup.
      let consentWaits = 0;
      const tryOpen = () => {
        if (cancelled) return;
        let consentDecided = false;
        try { consentDecided = !!window.localStorage.getItem('php_cookie_consent'); } catch { /* ignore */ }
        if (!consentDecided && consentWaits < 6) {
          consentWaits += 1;
          timer = setTimeout(tryOpen, 5_000);
          return;
        }
        setOpen(true);
        requestAnimationFrame(() => setVisible(true));
      };
      timer = setTimeout(tryOpen, Math.max(0, cfg.delaySeconds) * 1000);
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Escape + focus management
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, input, [href], [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    closeBtnRef.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid email');
      return;
    }
    setSubmitting(true);
    const result = await subscribeToNewsletter(parsed.data, 'popup');
    setSubmitting(false);
    if (!result.success) {
      setError(result.message);
      return;
    }
    setSuccess(true);
    markSeen();
    setTimeout(() => close(), 3000);
  };

  if (!open) return null;

  const hasImage = Boolean(config.imageUrl && config.imageUrl.trim());
  const accentColor = safeColor(config.accentColor, DEFAULT_POPUP_CONFIG.accentColor);
  const buttonColor = safeColor(config.buttonColor, DEFAULT_POPUP_CONFIG.buttonColor);
  const buttonTextColor = safeColor(config.buttonTextColor, DEFAULT_POPUP_CONFIG.buttonTextColor);
  const popupBackground = safeColor(config.popupBackground, DEFAULT_POPUP_CONFIG.popupBackground);
  const popupPanel = safeColor(config.popupPanel, DEFAULT_POPUP_CONFIG.popupPanel);

  // Responsive image props via the Cloudflare `/_img` resizer. Falls back
  // to the original URL when the source host isn't allow-listed (see
  // src/lib/cf-image.ts). In debug/force mode, append a `_cb` cache-buster
  // so freshly-uploaded popup images become visible without a hard refresh.
  const imgProps = (() => {
    if (!hasImage) return null;
    let source = config.imageUrl!;
    if (debugForced) {
      const params = new URLSearchParams(window.location.search);
      const cb = params.get('imgcb') ?? String(Date.now());
      const sep = source.includes('?') ? '&' : '?';
      source = `${source}${sep}_cb=${encodeURIComponent(cb)}`;
    }
    const base = cfImgProps(source, {
      widths: POPUP_IMG_WIDTHS,
      sizes: POPUP_IMG_SIZES,
      quality: 90,
      fit: 'cover',
      fallbackWidth: 480,
    });
    // When cf-image can't transform (non-allowlisted host), spread only src.
    return base;
  })();

  return (
    <>
    <style>{`@keyframes newsletter-img-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}`}</style>
    <div
      className={`fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      onClick={close}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        // Modal overlay — stays dark in day mode (white-on-slate is AA).
        data-keep-dark
        aria-labelledby="newsletter-popup-title"
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[520px] rounded-2xl border border-slate-700/50 shadow-2xl overflow-hidden transition-all duration-300 ${
          visible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
        } flex flex-col md:flex-row`}
        style={{ background: popupPanel }}
      >
        <button
          ref={closeBtnRef}
          onClick={close}
          aria-label="Close newsletter popup"
          className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {hasImage && imgProps && (preloadStatus !== 'failed' && !imageError) ? (
          <div
            className="md:w-[180px] w-full flex-shrink-0 relative h-48 md:h-auto md:self-stretch overflow-hidden md:rounded-l-2xl rounded-t-2xl md:rounded-tr-none"
            style={{
              background: popupBackground,
              backgroundImage:
                'linear-gradient(90deg, rgba(30,41,59,0) 0%, rgba(51,65,85,0.5) 50%, rgba(30,41,59,0) 100%)',
              backgroundSize: '200% 100%',
              animation: 'newsletter-img-shimmer 1.4s linear infinite',
            }}
          >
            <img
              src={imgProps.src}
              srcSet={imgProps.srcSet}
              sizes={imgProps.sizes}
              alt=""
              className="absolute inset-0 w-full h-full object-cover"
              loading="eager"
              decoding="async"
              fetchPriority="high"
              onError={() => setImageError(true)}
            />
          </div>
        ) : hasImage && (preloadStatus === 'failed' || imageError) ? (

          // Preload failed OR the <img> errored after mount. Render a
          // branded gradient panel using popup accent colours instead of
          // a broken image / blank shimmer. The panel keeps the popup's
          // two-column layout intact on desktop and hides on mobile so
          // the copy sits front-and-centre.
          <div
            aria-hidden="true"
            className="hidden md:flex md:w-[180px] flex-shrink-0 items-center justify-center md:rounded-l-2xl"
            style={{
              background: `linear-gradient(135deg, ${popupBackground} 0%, ${accentColor}22 60%, ${popupPanel} 100%)`,
            }}
          >
            <Mail className="w-10 h-10 opacity-70" style={{ color: accentColor }} />
          </div>
        ) : null}


        <div className={`flex-1 p-6 md:p-7 ${!hasImage ? 'text-center' : ''}`}>
          {success ? (
            <div className="flex flex-col items-center justify-center py-4">
              <CheckCircle2 className="w-12 h-12 mb-3" style={{ color: accentColor }} />
              <h3 id="newsletter-popup-title" className="text-xl font-bold text-white mb-1">
                Check your inbox to confirm your subscription
              </h3>
              <p className="text-sm text-slate-400 text-center">
                Check your inbox soon.
              </p>
            </div>
          ) : (
            <>
              <div className={`flex items-center gap-2 mb-2 ${!hasImage ? 'justify-center' : ''}`}>
                <Mail className="w-5 h-5" style={{ color: accentColor }} />
                <span
                  className="text-xs uppercase tracking-wider font-semibold"
                  style={{ color: accentColor }}
                >
                  {config.labelText}
                </span>
              </div>
              <h3
                id="newsletter-popup-title"
                className="text-2xl font-bold text-white leading-tight"
              >
                {config.headline}
              </h3>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                {config.subheadline}
              </p>
              <form onSubmit={handleSubmit} className="mt-5 space-y-3">
                <label htmlFor="newsletter-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="newsletter-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter your email address"
                  disabled={submitting}
                  className="w-full min-h-[44px] px-4 rounded-lg bg-slate-800 border border-slate-600 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60"
                  style={{ '--tw-ring-color': `${accentColor}33` } as React.CSSProperties}
                  aria-invalid={error ? 'true' : 'false'}
                  aria-describedby={error ? 'newsletter-error' : undefined}
                />
                {error && (
                  <p id="newsletter-error" className="text-xs text-red-400" role="alert">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg font-semibold transition-opacity hover:opacity-90 disabled:opacity-70 disabled:cursor-not-allowed"
                  style={{ backgroundColor: buttonColor, color: buttonTextColor }}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Subscribing…
                    </>
                  ) : (
                    config.buttonText
                  )}
                </button>
                <p className="text-xs text-slate-400 text-center">{config.finePrint}</p>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
    </>
  );
}
