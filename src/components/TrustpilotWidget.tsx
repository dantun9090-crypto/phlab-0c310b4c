/**
 * Trustpilot rating block (homepage + product pages).
 *
 * Purely visual: no price, availability, rating numbers or JSON-LD of our
 * own — the figures shown come live from Trustpilot inside its own iframe.
 *
 * CSP: the loader script is injected by our own (nonce-trusted) bundle, which
 * is what 'strict-dynamic' authorises; the widget iframe needs
 * https://widget.trustpilot.com in frame-src (see src/server.ts and the
 * worker CSP_BASE). Until a Business Unit ID is configured the block falls
 * back to a plain link to the public profile and loads nothing external.
 */
import { useEffect, useRef } from 'react';
import { Star } from 'lucide-react';

/** Trustpilot Business Unit ID (public, from the TrustBox embed code). */
export const TRUSTPILOT_BUSINESS_UNIT_ID = '';
/** "Micro Review Count" TrustBox — a single 24px line. */
const TRUSTPILOT_TEMPLATE_ID = '5419b6a8b0d04a076446a9ad';
// Profile is registered under the legacy shop domain (confirmed by the owner).
// check-domains-allow-next-line: external Trustpilot profile URL, not a site URL
const TRUSTPILOT_PROFILE_URL = 'https://uk.trustpilot.com/review/www.prohealthpeptides.co.uk';
const TRUSTPILOT_SCRIPT_SRC = 'https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js';
const TRUSTPILOT_SCRIPT_ID = 'trustpilot-bootstrap';

interface TrustpilotWindow extends Window {
  Trustpilot?: { loadFromElement: (el: HTMLElement, forceReload?: boolean) => void };
}

interface TrustpilotWidgetProps {
  className?: string;
}

export default function TrustpilotWidget({ className = '' }: TrustpilotWidgetProps) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!TRUSTPILOT_BUSINESS_UNIT_ID) return;
    const el = boxRef.current;
    if (!el) return;
    const render = () => {
      try {
        (window as TrustpilotWindow).Trustpilot?.loadFromElement(el, true);
      } catch (err) {
        console.error('[trustpilot] widget failed to render', err);
      }
    };
    const existing = document.getElementById(TRUSTPILOT_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if ((window as TrustpilotWindow).Trustpilot) render();
      else existing.addEventListener('load', render, { once: true });
      return () => existing.removeEventListener('load', render);
    }
    const script = document.createElement('script');
    script.id = TRUSTPILOT_SCRIPT_ID;
    script.src = TRUSTPILOT_SCRIPT_SRC;
    script.async = true;
    script.addEventListener('load', render, { once: true });
    document.head.appendChild(script);
    return () => script.removeEventListener('load', render);
  }, []);

  return (
    <div
      data-testid="trustpilot-widget"
      className={`flex min-h-[44px] items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.02] px-4 py-2 ${className}`}
    >
      {TRUSTPILOT_BUSINESS_UNIT_ID ? (
        <div
          ref={boxRef}
          className="trustpilot-widget w-full"
          data-locale="en-GB"
          data-template-id={TRUSTPILOT_TEMPLATE_ID}
          data-businessunit-id={TRUSTPILOT_BUSINESS_UNIT_ID}
          data-style-height="24px"
          data-style-width="100%"
          data-theme="dark"
        >
          <a href={TRUSTPILOT_PROFILE_URL} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold text-emerald-300">
            Read our reviews on Trustpilot
          </a>
        </div>
      ) : (
        <a
          href={TRUSTPILOT_PROFILE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center gap-2 text-[12px] font-semibold text-emerald-300 transition-colors hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <Star className="h-4 w-4" aria-hidden="true" />
          Read our reviews on Trustpilot
        </a>
      )}
    </div>
  );
}
