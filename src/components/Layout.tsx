import { ReactNode, useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ShoppingCart, X, Plus, Minus, Trash2, User as UserIcon,
  Mail, MapPin, Package, CheckCircle2, ChevronLeft,
  Shield, AlertTriangle, ChevronUp, ChevronDown,
  FlaskConical, BookOpen,
  ArrowRight, Microscope, TestTube, Dna, Settings as SettingsIcon,
  Lock, Landmark, BadgeCheck, Search, Truck, Menu
} from 'lucide-react';
// Type-only import: erased at build time, so the Firebase SDK stays out of
// the initial bundle. All runtime access goes through dynamic import()
// inside effects (the SDK chunk loads once, on demand, after first paint).
import type { FirebaseUser, Product } from '@/lib/firebase';
import { excludeVipProducts } from '@/lib/vip-visibility';


// Articles bundle (~196KB) is loaded lazily — only when the search panel opens —
// to keep it off the critical path of every page render.
type ArticleLite = { title: string; subtitle?: string; slug: string };
// Lazy: cookie banner only paints once, after hydration — off the LCP critical path.
const CookieConsent = lazy(() => import('@/components/CookieConsent').then(m => ({ default: m.CookieConsent })));
// Lazy: pulls framer-motion (~40 KB gz). Only rendered inside the cart drawer,
// which is closed at first paint — keep it off the LCP critical path.
const RecentlyViewedProducts = lazy(() =>
  import('@/components/RecentlyViewedProducts').catch(async (err) => {
    // Stale hashed chunk after redeploy — hard reload so the fresh HTML loads.
    const { isStaleChunkError, hardReload } = await import('@/lib/recovery');
    if (isStaleChunkError(err)) {
      void hardReload({ clean: true });
    }
    // Render nothing rather than crash the cart drawer / product page.
    return { default: () => null };
  }),
);
import { getRecentlyViewed } from '@/hooks/useRecentlyViewed';
import { migrateStoredCart } from '@/lib/cart-migration';
import { safeImageSrc } from '@/lib/safe-image';
import { initAnalytics, trackPageView, trackAddToCart, trackBeginCheckout, renderGoogleMerchantBadge } from '@/lib/analytics';
import { merchantItemId } from '@/lib/merchant-item-id';
import { logCartEvent, safeCartWrite, safeCartRead } from '@/lib/cart-telemetry';
import TransactionalLink from '@/components/TransactionalLink';
import { applyStorefrontTheme, isStorefrontPath } from '@/lib/storefront-theme';
import LegacyHostNotice from '@/components/LegacyHostNotice';
import { isLegacyHost, transactionalHref, buildTransactionalHrefWithCart } from '@/lib/legacy-host';


import { Logo } from './Logo';
import { UnderConstruction } from './UnderConstruction';
import ResearchGate, { isResearchConfirmed } from './ResearchGate';
import { Navigation } from './Navigation';
import LiveSalesPopup from './LiveSalesPopup';
import { WhatsAppIcon, FacebookIcon, InstagramIcon, TwitterXIcon, YoutubeIcon } from './SocialIcons';
import { useMarketingRevalidate } from '@/hooks/useMarketingRevalidate';
import { initVisitorTracking, trackVisitorPageView } from '@/lib/visitor-tracking';
import { DisclaimerBanner } from './DisclaimerBanner';
import TopStripe from './TopStripe';
import { SHIPPING_CONFIG } from '@/lib/shipping/next-day';

interface SiteSettings {
  whatsappNumber?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  twitterUrl?: string;
  youtubeUrl?: string;
  linkedinUrl?: string;
  footerTagline?: string;
  footerLegal?: string;
  contactEmail?: string;
  contactPhone?: string;
  companyRegNumber?: string;
  companyAddress?: string;
  // MHRA banner
  mhraDisclaimerEnabled?: boolean;
  // Batch verification feature (/verify) — absent means ON
  verifyBatchEnabled?: boolean;
  // Maintenance
  maintenanceMode?: boolean;
  maintenanceEndDate?: string;
  // Payment methods
  trueLayerEnabled?: boolean;
  bankTransferEnabled?: boolean;
  bankTransferName?: string;
  bankTransferSortCode?: string;
  bankTransferAccountNumber?: string;
  bankTransferIBAN?: string;
  bankTransferInstructions?: string;
  // Site Features - Age Gate permanently removed
  cookieConsentEnabled?: boolean;
}

interface LayoutProps {
  children: ReactNode;
}

export interface CartItem {
  id: string;
  name: string;
  variantId?: string;
  variantName?: string;
  dosage: string;
  price: string;
  priceNum: number;
  quantity: number;
  image?: string;
  stock?: number;
  
}

const FREE_SHIPPING_THRESHOLD = 50;

// Navigation is handled by Navigation.tsx component

export function Layout({ children }: LayoutProps) {
  const location = useLocation();

  // Keep the light shop look in step with client-side navigation (/vip stays
  // dark), and hand the dark look back when leaving the shop layout.
  useEffect(() => {
    applyStorefrontTheme(isStorefrontPath(location.pathname));
  }, [location.pathname]);
  useEffect(() => () => applyStorefrontTheme(false), []);
  const navigate = useNavigate();
  // /contact is the Google Ads landing page — keep its chrome free of
  // peptide-named elements (policy bot follows the bridge-page CTA here).
  // Ads-safe pages: destinations used by Google Ads (bridge CTA + sitelinks).
  // On these routes the chrome stays policy-neutral (no Peptides nav, no
  // disclaimers, no HPLC badges) — same content for users and bots.
  const isContactPage = ['/contact', '/shipping-policy', '/privacy-policy'].includes(location.pathname);

  // Research-gate content hold (CLS): on the homepage, unconfirmed visitors
  // get ONLY the gate overlay from the first frame — no page content renders
  // behind it, so the async hero/banner/product-grid renders can't shift the
  // layout while the modal is open (measured as CLS 0.211 on mobile
  // Lighthouse; previously 0.123). Confirmed users, search/social bots and
  // the ads crawler see the full page immediately (bot UA auto-confirms,
  // so SEO/prerender output is unchanged). Post-confirm renders are excluded
  // from CLS by the hadRecentInput rule.
  const isHomePage = location.pathname === '/';
  const [researchConfirmed, setResearchConfirmed] = useState<boolean>(() => isResearchConfirmed());
  useEffect(() => {
    const onCleared = () => setResearchConfirmed(isResearchConfirmed());
    window.addEventListener('php:research-gate-cleared', onCleared);
    return () => window.removeEventListener('php:research-gate-cleared', onCleared);
  }, []);
  const holdForResearchGate = isHomePage && !researchConfirmed;
  // Peptide Supermarket badge: self-hosted from /public/images (the remote
  // SVG on peptidesupermarket.co.uk sends Cross-Origin-Resource-Policy, so
  // browsers block it as <img> — it rendered as a blank broken image).
  // If the file is missing the badge hides instead of showing a broken icon.
  const [psBadgeOk, setPsBadgeOk] = useState(true);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [addToast, setAddToast] = useState<string | null>(null);
  const addToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Global marketing revalidation subscription. Lives in Layout so EVERY
  // storefront route (current and future) automatically clears its banner /
  // advert localStorage caches and receives a `marketing:revalidate` window
  // event the moment an admin saves in BannerTab / AdvertsTab. Per-page
  // refetch logic (Home / Products / ProductDetail) also calls the hook
  // directly for explicit refetch; this guarantees future pages that mount
  // MarketingAdvertSlot or read settings/promoBanner are covered too.
  useMarketingRevalidate(() => { /* cache clear + event dispatch handled in hook */ });

  // First-party visitor analytics — feeds the Admin → Visitors tab so we can
  // see how many people visited and how long they stayed without depending
  // on GA4. Skips /admin routes internally.
  useEffect(() => { initVisitorTracking(); }, []);
  useEffect(() => {
    trackVisitorPageView(location.pathname + location.search);
  }, [location.pathname, location.search]);




  // Body scroll lock + scroll-to-top while cart/mobile-menu overlay is open,
  // so the fixed drawer is always anchored to the top of the viewport on
  // mobile/tablet/desktop (otherwise users land mid-page and have to scroll
  // up manually to see the drawer contents).
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const open = isCartOpen || isMobileMenuOpen;
    if (!open) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const prev = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    return () => {
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.left = prev.left;
      body.style.right = prev.right;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [isCartOpen, isMobileMenuOpen]);

  // While the mobile nav drawer is open, mark the body so global CSS
  // can hide the shipping bar, research-gate tape, and cookie banner —
  // giving the drawer full ownership of the mobile viewport.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const cls = 'mobile-drawer-open';
    if (isMobileMenuOpen) document.body.classList.add(cls);
    else document.body.classList.remove(cls);
    return () => { document.body.classList.remove(cls); };
  }, [isMobileMenuOpen]);


  // Google Analytics 4 — load once on mount, then fire page_view on every SPA route change
  useEffect(() => {
    let id: string | undefined;
    try {
      const cached = localStorage.getItem('php_site_settings');
      if (cached) id = (JSON.parse(cached) as { googleAnalyticsId?: string }).googleAnalyticsId?.trim() || undefined;
    } catch { /* ignore */ }
    initAnalytics(id);
    // Recover purchase conversions for buyers who never returned to the
    // checkout success page after the bank app-switch.
    void import('@/lib/purchase-recovery').then((m) => m.recoverPendingPurchase());
    // Google Customer Reviews floating badge (sitewide trust signal).
    // Skips admin/auth pages where the badge would obscure UI.
    // Deferred until first user interaction OR 10s — whichever comes first.
    // Keeps the third-party widget script off LCP/TBT path on home.
    const path = window.location.pathname;
    const skip = path.startsWith('/admin') || path === '/login' || path === '/register';
    if (!skip) {
      let fired = false;
      const fire = () => {
        if (fired) return;
        fired = true;
        cleanup();
        renderGoogleMerchantBadge({ position: 'BOTTOM_RIGHT', region: 'GB' });
      };
      const events: Array<keyof WindowEventMap> = ['scroll', 'pointerdown', 'keydown', 'touchstart'];
      const cleanup = () => {
        events.forEach(ev => window.removeEventListener(ev, fire));
        clearTimeout(t);
      };
      events.forEach(ev => window.addEventListener(ev, fire, { once: true, passive: true } as AddEventListenerOptions));
      const t = setTimeout(fire, 10000);
      return cleanup;
    }
  }, []);
  useEffect(() => {
    trackPageView(location.pathname + location.search);
  }, [location.pathname, location.search]);



  // Auth pages handle their own full-screen layout — no nav padding needed
  const isAuthPage = ['/login', '/register'].includes(location.pathname);
  // Admin also gets clean layout — no overlapping fixed bars
  const isAdminPage = location.pathname.startsWith('/admin');
  const isLandingPage = location.pathname.startsWith('/landing');
  const isCleanPage = isAuthPage || isAdminPage;
  const researchBannerOffset = isLandingPage ? '0px' : 'var(--rg-banner-h, 0px)';
  const disclaimerVisible = !isCleanPage && !isLandingPage;
  const layoutVars = {
    // --phl-disclaimer-h is controlled by DisclaimerBanner component
  } as CSSProperties;
  
  // Check if any cart items have no variant selected
  // An item has a selected variant if ANY of variantId / variantName / dosage
  // is populated. Legacy cached carts on Safari/iPhone (where localStorage
  // survives across deploys) may only carry `variantId` + `variantName`
  // without a `dosage` string — those must NOT trip the "Variant Required"
  // gate, otherwise the customer sees the correct variant on the row but
  // cannot check out.
  const hasItemsWithoutVariant = useMemo(() => {
    return cart.some(item => {
      const hasVariantId = typeof item.variantId === 'string' && item.variantId.trim() !== '';
      const hasVariantName = typeof item.variantName === 'string' && item.variantName.trim() !== '';
      const hasDosage = typeof item.dosage === 'string' && item.dosage.trim() !== '';
      return !hasVariantId && !hasVariantName && !hasDosage;
    });
  }, [cart]);
  // Age Gate REMOVED — no longer blocking content
  
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // Packing staff (staffRole 'orders') only get the admin entry link.
  const [isOrdersStaff, setIsOrdersStaff] = useState(false);
  const [isVip, setIsVip] = useState(false);
  // settingsLoaded removed - no longer needed without Age Gate
  const [siteSettings, setSiteSettings] = useState<SiteSettings>({
    trueLayerEnabled: false,
    bankTransferEnabled: true,
    whatsappNumber: '447514190390',
    cookieConsentEnabled: true,
  });
  
  // Load settings synchronously from localStorage first (before render)
  useEffect(() => {
    try {
      const cached = localStorage.getItem('php_site_settings');
      if (cached) {
        const data = JSON.parse(cached);
        setSiteSettings(prev => ({
          ...prev,
          ...data,
          trueLayerEnabled: data.trueLayerEnabled !== undefined ? Boolean(data.trueLayerEnabled) : false,
          bankTransferEnabled: data.bankTransferEnabled !== undefined ? Boolean(data.bankTransferEnabled) : true,
        }));
      }
    } catch {
      // ignore
    }
    // setSettingsLoaded removed - no longer needed without Age Gate
  }, []);
  
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchProducts, setSearchProducts] = useState<Product[]>([]);
  const [suggestions, setSuggestions] = useState<{ type: 'product' | 'article'; label: string; href: string }[]>([]);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('php_recent_searches') || '[]');
      if (Array.isArray(saved)) setRecentSearches(saved);
    } catch { /* ignore */ }
  }, []);

  // Track whether the initial cart hydration from localStorage has completed.
  // Until it has, we must NOT persist the empty initial React state — otherwise
  // we'd clobber the stored cart on first paint.
  const cartHydratedRef = useRef(false);

  // Load cart from localStorage — deferred to avoid blocking paint.
  // Runs `migrateStoredCart` first so legacy carts that stored the variantId
  // concatenated into `id` (e.g. `"retatrutide-5mg"`) get rewritten into the
  // canonical `{ id, variantId }` shape before anything reads them.
  useEffect(() => {
    const loadCart = () => {
      try {
        const migrated = migrateStoredCart<CartItem>();
        if (migrated && migrated.length > 0) {
          setCart(migrated);
          return;
        }
        const saved = safeCartRead<CartItem[] | null>('php_cart', null, 'layout:hydrate');
        if (saved && Array.isArray(saved)) setCart(saved);
      } catch (e) {
        const err = e as { name?: string; message?: string };
        logCartEvent({
          type: 'storage_read_failure',
          key: 'php_cart',
          code: err?.name || 'hydrate_error',
          message: err?.message || 'cart hydration failed',
          source: 'layout:hydrate',
        });
      }
      finally { cartHydratedRef.current = true; }
    };
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(loadCart, { timeout: 1000 });
    } else {
      setTimeout(loadCart, 50);
    }
  }, []);

  // Load site settings — defer all reads to idle time to avoid blocking LCP
  useEffect(() => {
    const load = () => {
      // Fetch fresh from Firestore (localStorage already loaded synchronously above)
      import('@/lib/firebase').then(({ getDoc, doc, db }) =>
      getDoc(doc(db, 'settings', 'siteSettings')).then(snap => {
        if (snap.exists()) {
          const data = snap.data();
          const trueLayerOn = data.trueLayerEnabled !== undefined ? Boolean(data.trueLayerEnabled) : false;
          const bankOn = data.bankTransferEnabled !== undefined ? Boolean(data.bankTransferEnabled) : true;
          setSiteSettings(prev => ({ ...prev, ...data, trueLayerEnabled: trueLayerOn, bankTransferEnabled: bankOn }));
          try { localStorage.setItem('php_site_settings', JSON.stringify(data)); } catch { /* ignore */ }
        }
      }).catch(() => {}));
    };
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(load, { timeout: 5000 });
    } else {
      setTimeout(load, 1000);
    }
  }, []);

  // Save cart to localStorage synchronously. Previously deferred via
  // requestIdleCallback, but the cleanup cancelled the pending save on
  // unmount — clicking "Continue to Checkout" right after Add to Cart
  // raced the idle callback, the write was cancelled, and the checkout
  // route then read `null` from localStorage and showed "Your cart is
  // empty" while the header badge still showed the in-memory count.
  useEffect(() => {
    try {
      // Don't clobber a persisted non-empty cart with the empty initial
      // state — on a fresh mount React renders cart=[] before the load
      // effect runs, and this save effect would otherwise wipe the
      // localStorage written synchronously by dispatchAddToCart.
      // After hydration completes, always persist (including empty cart,
      // so removing all items doesn't bring them back on next mount).
      if (cart.length === 0 && !cartHydratedRef.current) {
        const existing = localStorage.getItem('php_cart');
        if (existing && existing !== '[]' && existing !== 'null') return;
      }
      // Detect an unexpected clear: hydrated, in-memory empty, but persisted non-empty.
      if (cart.length === 0 && cartHydratedRef.current) {
        try {
          const existing = localStorage.getItem('php_cart');
          if (existing && existing !== '[]' && existing !== 'null') {
            const parsed = JSON.parse(existing);
            if (Array.isArray(parsed) && parsed.length > 0) {
              logCartEvent({
                type: 'cart_cleared_unexpectedly',
                memoryCount: 0,
                storedCount: parsed.length,
                source: 'layout:save',
                message: 'In-memory cart became empty while localStorage still had items',
              });
            }
          }
        } catch { /* ignore */ }
      }
      safeCartWrite('php_cart', JSON.stringify(cart), 'layout:save');
    } catch (e) {
      const err = e as { name?: string; message?: string };
      logCartEvent({
        type: 'unknown_error',
        code: err?.name || 'save_effect',
        message: err?.message || 'cart save effect crashed',
        source: 'layout:save',
      });
    }
  }, [cart]);

  // Auth state listener
  useEffect(() => {
    // Complete Google sign-in redirect flow (mobile). Safe to call always —
    // it's a no-op when there's no pending redirect.
    import('@/lib/firebase').then(m => {
      m.completeGoogleRedirect?.().catch(() => { /* ignore */ });
    }).catch(() => { /* ignore */ });

    let unsub: (() => void) | undefined;
    let cancelled = false;
    import('@/lib/firebase').then(({ onAuthStateChanged, auth, getDoc, doc, db }) => {
      if (cancelled) return;
      unsub = onAuthStateChanged(auth, (user) => {
        setFirebaseUser(user);
        if (user) {
          // Defer Firestore profile read — not needed for above-fold rendering
          const loadProfile = () => {
            getDoc(doc(db, 'customers', user.uid)).then(snap => {
              if (snap.exists()) {
                setIsAdmin(snap.data()?.isAdmin === true);
                setIsOrdersStaff(snap.data()?.staffRole === 'orders');
                setIsVip(snap.data()?.isVip === true);
              }
            }).catch(() => { /* ignore */ });
          };
          if (typeof requestIdleCallback !== 'undefined') {
            requestIdleCallback(loadProfile, { timeout: 2000 });
          } else {
            setTimeout(loadProfile, 300);
          }
        } else {
          setIsAdmin(false);
          setIsOrdersStaff(false);
          setIsVip(false);
        }
      });
    }).catch(() => { /* ignore */ });
    return () => { cancelled = true; unsub?.(); };
  }, []);

  // Idle auto-logout — sign user out after 30 minutes of inactivity.
  // Previously 60 seconds, which logged users out mid-read and broke
  // checkout flows. Admin has its own stricter 15-min handler.
  useEffect(() => {
    if (!firebaseUser) return;
    if (location.pathname.startsWith('/admin')) return; // admin owns its own idle flow

    const IDLE_MS = 30 * 60 * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const doLogout = () => {
      import('@/lib/firebase').then(m => m.logoutUser?.()).catch(() => { /* ignore */ });
    };

    const reset = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(doLogout, IDLE_MS);
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel', 'visibilitychange'] as const;
    events.forEach(ev => window.addEventListener(ev, reset, { passive: true } as AddEventListenerOptions));
    reset();

    return () => {
      if (timer) clearTimeout(timer);
      events.forEach(ev => window.removeEventListener(ev, reset));
    };
  }, [firebaseUser, location.pathname]);




  // Legacy mirror: bulletproof cart handoff. ANY click that would navigate
  // to /checkout (menu links, promo CTAs, future buttons — not just the
  // drawer CTA above) is rewritten to carry the cart in the URL, because
  // localStorage doesn't cross origins. The canonical /checkout imports it.
  useEffect(() => {
    if (!isLegacyHost()) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      let isCheckout = false;
      try {
        const u = new URL(anchor.getAttribute('href') || '', window.location.origin);
        isCheckout = u.pathname === '/checkout' || u.pathname.startsWith('/checkout/');
      } catch { return; }
      if (!isCheckout) return;
      e.preventDefault();
      window.location.href = buildTransactionalHrefWithCart('/checkout', cart);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [cart]);

  // Listen for add-to-cart events
  useEffect(() => {
    const handleAdd = (e: any) => {
      const item = e.detail as CartItem;
      addToCart(item);
    };
    window.addEventListener('php:add-to-cart', handleAdd);
    return () => window.removeEventListener('php:add-to-cart', handleAdd);
  }, []);

  // Close menu on route change
  useEffect(() => {
    setIsMobileMenuOpen(false);
    setIsCartOpen(false);
    setIsSearchOpen(false);
    setSearchQuery('');
  }, [location.pathname]);

  // Focus search input when opened
  useEffect(() => {
    if (isSearchOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else {
      setSuggestions([]);
      setActiveSuggestion(-1);
    }
  }, [isSearchOpen]);

  // Lazily load products for autocomplete (one-time cached read; avoids a sitewide live stream)
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      import('@/lib/firebase').then(({ getAllProducts }) => getAllProducts()).then((prods) => {
        if (!cancelled) setSearchProducts(excludeVipProducts(prods));
      }).catch(() => {
        if (!cancelled) setSearchProducts([]);
      });
    };
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(load, { timeout: 5000 });
    } else {
      setTimeout(load, 1500);
    }
    return () => { cancelled = true; };
  }, []);

  // Lazy-load the articles bundle the first time the search panel opens.
  const [searchArticles, setSearchArticles] = useState<ArticleLite[]>([]);
  useEffect(() => {
    if (!isSearchOpen || searchArticles.length > 0) return;
    let cancelled = false;
    import('@/pages/Resources/data/articles').then(m => {
      if (!cancelled) setSearchArticles(m.articles as ArticleLite[]);
    });
    return () => { cancelled = true; };
  }, [isSearchOpen, searchArticles.length]);

  // Save a search term to recent history
  const saveRecentSearch = useCallback((term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setRecentSearches(prev => {
      const next = [trimmed, ...prev.filter(s => s.toLowerCase() !== trimmed.toLowerCase())].slice(0, 5);
      try { localStorage.setItem('php_recent_searches', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  // Compute autocomplete suggestions from query
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) { setSuggestions([]); setActiveSuggestion(-1); return; }
    const prodSuggs = searchProducts
      .filter(p => p.name?.toLowerCase().includes(q))
      .slice(0, 4)
      .map(p => ({ type: 'product' as const, label: p.name, href: `/products/${p.slug || p.name?.toLowerCase().replace(/\s+/g, '-')}` }));
    const artSuggs = searchArticles
      .filter(a => a.title.toLowerCase().includes(q) || a.subtitle?.toLowerCase().includes(q))
      .slice(0, 3)
      .map(a => ({ type: 'article' as const, label: a.title, href: `/resources/${a.slug}` }));
    setSuggestions([...prodSuggs, ...artSuggs].slice(0, 6));
    setActiveSuggestion(-1);
  }, [searchQuery, searchProducts, searchArticles]);

  const totalItems = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);
  const getTotalItems = useCallback(() => totalItems, [totalItems]);
  
  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.priceNum * item.quantity, 0), [cart]);
  const getSubtotal = useCallback(() => subtotal, [subtotal]);

  const shippingCost = useMemo(() => subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_CONFIG.standardPrice, [subtotal]);
  const getTotalPrice = useCallback(() => Math.max(0, subtotal + shippingCost).toFixed(2), [subtotal, shippingCost]);

  const addToCart = (item: CartItem) => {
    setCart(prev => {
      const key = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
      const existing = prev.find(i => {
        const iKey = i.variantId ? `${i.id}-${i.variantId}` : String(i.id);
        return iKey === key;
      });
      if (existing) {
        return prev.map(i => {
          const iKey = i.variantId ? `${i.id}-${i.variantId}` : String(i.id);
          return iKey === key ? { ...i, quantity: i.quantity + 1 } : i;
        });
      }
      return [...prev, { ...item, quantity: 1 }];
    });
    // Show a small toast instead of auto-opening the drawer so the page
    // doesn't jump and the researcher can keep adding more blends in one go.
    setAddToast(`Added ${item.name}${item.dosage ? ` · ${item.dosage}` : ''} — keep adding or open cart`);
    if (addToastTimer.current) clearTimeout(addToastTimer.current);
    addToastTimer.current = setTimeout(() => setAddToast(null), 2800);
    try {
      trackAddToCart({
        item_id: merchantItemId(item.id),
        item_name: item.name,
        item_variant: item.dosage || item.variantId,
        price: item.priceNum || Number(item.price) || 0,
        quantity: 1,
        currency: 'GBP',
      });
    } catch { /* analytics never breaks UX */ }
  };


  const updateQuantity = (cartKey: string, delta: number) => {
    setCart(prev =>
      prev
        .map(item => {
          const key = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
          if (key !== cartKey) return item;
          const newQty = item.quantity + delta;
          if (item.stock !== undefined && newQty > item.stock) return item;
          return { ...item, quantity: newQty };
        })
        .filter(item => item.quantity > 0)
    );
  };

  const removeFromCart = (cartKey: string) => {
    setCart(prev => prev.filter(item => {
      const key = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
      return key !== cartKey;
    }));
  };

  const closeCart = () => {
    setIsCartOpen(false);
  };


  // Age Gate handlers REMOVED


  return (
    <div className="min-h-screen bg-gray-900 text-white flex flex-col" style={layoutVars}>
      {/* Research confirmation gate + sticky research banner */}
      {!isCleanPage && !isLandingPage && !isContactPage && <ResearchGate forceOpen={holdForResearchGate} />}

      {/* Maintenance Mode — admins bypass */}
      {siteSettings.maintenanceMode && !isAdmin && (
        <UnderConstruction targetDate={siteSettings.maintenanceEndDate || undefined} />
      )}

      {/* ═══════════════════════════════════════════════════════════════
          UNIFIED TOP STRIPE — replaces the legacy shipping bar +
          yellow research tape + promo. Rotating messages, dismissible,
          hidden on auth/admin pages. Height 36px.
      ═══════════════════════════════════════════════════════════════ */}
      {!isCleanPage && <TopStripe />}

      {/* ═══════════════════════════════════════════════════════════════
          PREMIUM NAVBAR — hidden on auth pages
      ═══════════════════════════════════════════════════════════════ */}
      {!isAuthPage && <header
        className={`site-header fixed left-0 right-0 border-b border-white/[0.06] ${isMobileMenuOpen ? 'z-[10020]' : 'z-[100]'}`}
        style={{ background: 'var(--sf-bg, #030a14)', top: `calc(${researchBannerOffset} + 36px)`, paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)' }}
      >
        <div className="w-full pl-4 pr-4 sm:pl-4 sm:pr-6">
          <div className="navbar flex items-center justify-between h-[64px]">

            {/* ── Logo (far left) ── */}
            <Link to="/" className="flex flex-col self-center min-w-0 mr-auto group">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="site-logo-wrap relative shrink-0 flex items-center" style={{ height: '48px', width: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Logo size="lg" />
                </div>
                <div className="flex flex-col leading-[1.05] min-w-0">
                  <span className="font-extrabold text-white text-[18px] sm:text-[22px] tracking-tight group-hover:text-emerald-300 transition-colors duration-200 truncate">PH Labs</span>
                  <span className="text-[10px] sm:text-[11px] text-emerald-400/90 font-semibold tracking-[0.22em] uppercase mt-0.5">Research Grade</span>
                </div>
              </div>
              {/* Disclaimer moved to DisclaimerBanner component below header */}
            </Link>

            {/* ── Desktop + Mobile Nav (Navigation component) ── */}
            <Navigation
              user={firebaseUser}
              isAdmin={isAdmin || isOrdersStaff}
              isVip={isVip}
              isMobileMenuOpen={isMobileMenuOpen}
              onMobileMenuToggle={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            />
            {/* ── Right actions ── */}
            <div className="flex items-center gap-1.5 sm:gap-1.5 shrink-0 pl-2">


              {/* Browse CTA */}
              {!isContactPage && (
              <a
                href="/products"
                className="group hidden lg:inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-emerald-600 via-emerald-500 to-emerald-600 hover:from-emerald-500 hover:via-emerald-400 hover:to-emerald-500 text-white text-[13px] font-bold rounded-xl transition-all duration-300 border border-emerald-400/30 hover:border-emerald-400/50 relative overflow-hidden"
              >
                <span className="absolute inset-0 bg-white/10 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-500 skew-x-12" />
                <FlaskConical className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">Browse Peptides</span>
              </a>
              )}

              {/* Account */}
              {firebaseUser ? (
                <TransactionalLink
                  to="/account"
                  className="group hidden md:flex items-center gap-1.5 px-3 py-2 text-[var(--sf-muted,#7a9ec8)] hover:text-white hover:bg-white/[0.06] rounded-xl text-[13px] font-medium transition-all duration-300 border border-transparent hover:border-white/[0.08]"
                >
                  <UserIcon className="w-4 h-4 text-blue-400/60 group-hover:text-emerald-400 transition-colors" />
                  <span>Account</span>
                </TransactionalLink>
              ) : (
                <TransactionalLink
                  to="/login"
                  className="group hidden md:flex items-center gap-1.5 px-3 py-2 text-[var(--sf-muted,#7a9ec8)] hover:text-white hover:bg-white/[0.06] rounded-xl text-[13px] font-medium transition-all duration-300 border border-transparent hover:border-white/[0.08]"
                >
                  <UserIcon className="w-4 h-4 text-blue-400/60 group-hover:text-emerald-400 transition-colors" />
                  <span>Login</span>
                </TransactionalLink>
              )}


              {/* Day / Night theme toggle disabled per request */}

              {/* Search */}
              <button
                onClick={() => setIsSearchOpen(!isSearchOpen)}
                aria-label="Search"
                className="group relative min-w-[44px] min-h-[44px] flex items-center justify-center text-[var(--sf-muted,#7a9ec8)] hover:text-white transition-all duration-300 rounded-xl hover:bg-white/[0.06] border border-transparent hover:border-white/[0.08]"
              >
                <Search className="w-[17px] h-[17px] group-hover:text-emerald-400 transition-colors" />
              </button>

              {/* Cart */}
              <button
                onClick={() => setIsCartOpen(true)}
                aria-label="Open shopping cart"
                className="group relative min-w-[44px] min-h-[44px] flex items-center justify-center text-[var(--sf-muted,#7a9ec8)] hover:text-white transition-all duration-300 rounded-xl hover:bg-white/[0.06] border border-transparent hover:border-white/[0.08]"
              >
                <ShoppingCart className="w-[18px] h-[18px] group-hover:text-emerald-400 transition-colors" />
                {getTotalItems() > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] bg-gradient-to-r from-emerald-600 to-emerald-500 text-white text-[10px] rounded-full flex items-center justify-center font-bold px-1 shadow-[0_0_12px_rgba(16,185,129,0.6)] animate-pulse">
                    {getTotalItems()}
                  </span>
                )}
              </button>

              {/* Hamburger — mobile only, always last on the right */}
              <button
                className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-all duration-200 text-white hover:bg-white/10"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={isMobileMenuOpen}
              >
                {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>

            </div>
          </div>
        </div>

        {/* ── Search Bar Dropdown ── */}
        <div
          className={`overflow-hidden transition-all duration-300 ease-in-out ${
            isSearchOpen ? 'max-h-[400px] opacity-100' : 'max-h-0 opacity-0'
          }`}
          style={{ background: 'var(--sf-glass, rgba(4,16,31,0.98))', borderTop: '1px solid var(--sf-line, rgba(255,255,255,0.06))' }}
        >
          <div className="px-4 py-3 max-w-2xl mx-auto relative">
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                const suggestion = activeSuggestion >= 0 ? suggestions[activeSuggestion] : null;
                if (suggestion) {
                  saveRecentSearch(suggestion.label);
                  navigate(suggestion.href);
                } else {
                  const raw = searchQuery.trim();
                  if (raw) {
                    saveRecentSearch(raw);
                    navigate(`/search?q=${encodeURIComponent(raw)}`);
                  } else {
                    navigate('/search');
                  }
                }
                setIsSearchOpen(false);
                setSearchQuery('');
              }}
              className="flex items-center gap-3"
            >
              <Search className="w-4 h-4 text-[var(--sf-text2,#9cb8d9)] shrink-0" />
              <label htmlFor="site-search" className="sr-only">Search</label>
              <input
                ref={searchInputRef}
                id="site-search"
                name="q"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (!suggestions.length) return;
                  if (e.key === 'ArrowDown') { e.preventDefault(); setActiveSuggestion(i => Math.min(i + 1, suggestions.length - 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveSuggestion(i => Math.max(i - 1, -1)); }
                  else if (e.key === 'Escape') { setIsSearchOpen(false); setSearchQuery(''); }
                }}
                placeholder="Search peptides, articles, guides..."
                aria-label="Search peptides, articles, guides"
                className="flex-1 bg-transparent text-[var(--sf-text,#f0f6ff)] placeholder-[var(--sf-muted,#5a80a6)] text-sm outline-none"
                autoComplete="off"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setSuggestions([]); searchInputRef.current?.focus(); }}
                  aria-label="Clear search"
                  className="text-[var(--sf-text2,#8aa8c8)] hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                className="px-3 py-1.5 bg-blue-600/80 hover:bg-blue-600 text-white text-xs font-semibold rounded-lg transition-colors shrink-0"
              >
                Search
              </button>
            </form>

            {/* Autocomplete dropdown */}
            {suggestions.length > 0 && (
              <div
                ref={suggestionsRef}
                className="absolute left-4 right-4 top-full mt-1 rounded-xl overflow-hidden z-50"
                style={{ background: 'var(--sf-bg, #07121f)', border: '1px solid var(--sf-line2, rgba(255,255,255,0.09))', boxShadow: 'var(--sf-shadow, 0 16px 40px rgba(0,0,0,0.7))' }}
              >
                {suggestions.map((s, i) => (
                  <button
                    key={s.href}
                    type="button"
                    onMouseEnter={() => setActiveSuggestion(i)}
                    onClick={() => {
                      saveRecentSearch(s.label);
                      navigate(s.href);
                      setIsSearchOpen(false);
                      setSearchQuery('');
                    }}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors text-sm"
                    style={{
                      background: activeSuggestion === i ? 'var(--sf-tint2, rgba(255,255,255,0.06))' : 'transparent',
                      borderBottom: i < suggestions.length - 1 ? '1px solid var(--sf-line, rgba(255,255,255,0.04))' : 'none',
                    }}
                  >
                    {s.type === 'product'
                      ? <FlaskConical className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--sf-accent, #16a34a)' }} />
                      : <BookOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--sf-info, #3b82f6)' }} />
                    }
                    <span style={{ color: 'var(--sf-text, #c8dff0)' }}>{s.label}</span>
                    <span className="ml-auto text-[10px] font-medium shrink-0" style={{ color: s.type === 'product' ? 'var(--sf-accent, #166534)' : 'var(--sf-subtle, #1e3a8a)' }}>
                      {s.type === 'product' ? 'Peptide' : 'Article'}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Recent searches — shown when no query and there's history */}
            {!searchQuery && recentSearches.length > 0 && (
              <div
                className="absolute left-4 right-4 top-full mt-1 rounded-xl overflow-hidden z-50"
                style={{ background: 'var(--sf-bg, #07121f)', border: '1px solid var(--sf-line2, rgba(255,255,255,0.09))', boxShadow: 'var(--sf-shadow, 0 16px 40px rgba(0,0,0,0.7))' }}
              >
                <div className="flex items-center justify-between px-4 pt-2.5 pb-1.5">
                  <span className="text-[10px] font-bold tracking-widest uppercase" style={{ color: 'var(--sf-subtle, #2a4a6a)' }}>Recent searches</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRecentSearches([]);
                      try { localStorage.removeItem('php_recent_searches'); } catch { /* ignore */ }
                    }}
                    className="text-[10px] transition-colors hover:text-white"
                    style={{ color: 'var(--sf-subtle, #2a4a6a)' }}
                  >
                    Clear all
                  </button>
                </div>
                {recentSearches.map((term, i) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      navigate(`/search?q=${encodeURIComponent(term)}`);
                      setIsSearchOpen(false);
                    }}
                    className="w-full flex items-center gap-3 px-4 py-2 text-left transition-colors text-sm hover:bg-white/[0.05]"
                    style={{ borderBottom: i < recentSearches.length - 1 ? '1px solid var(--sf-line, rgba(255,255,255,0.04))' : 'none' }}
                  >
                    <Search className="w-3 h-3 shrink-0" style={{ color: 'var(--sf-subtle, #2a4a6a)' }} />
                    <span style={{ color: 'var(--sf-text2, #8caad4)' }}>{term}</span>
                    <ArrowRight className="w-3 h-3 ml-auto shrink-0" style={{ color: 'var(--sf-subtle, #1e3a5a)' }} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

      </header>}

      {/* Professional disclaimer banner — full-width amber strip below header */}
      {disclaimerVisible && !isContactPage && <DisclaimerBanner />}

      {/* Main content (withheld on home until the research gate is confirmed) */}
      {!holdForResearchGate && (
      <main
        className="flex-1"
        style={isAuthPage
          ? { paddingTop: 0 }
          : { paddingTop: 'calc(var(--rg-banner-h, 0px) + 36px + 64px + var(--phl-disclaimer-h, 0px) + env(safe-area-inset-top))' }
        }
      >
        {children}
      </main>
      )}

      <LiveSalesPopup />

      {/* Cart / Checkout Drawer */}
      {isCartOpen && (
        <div className="fixed inset-0 z-[10001] flex justify-end" onClick={(e) => { if (e.target === e.currentTarget) closeCart(); }}>
          <div className="absolute inset-0 bg-black/75 pointer-events-none" />

          <div data-cart-scope className="relative w-full max-w-lg bg-gray-900 shadow-2xl border-l border-white/10 flex flex-col" style={{ height: '100dvh', maxHeight: '100dvh' }} onClick={e => e.stopPropagation()}>
            {/* Scroll Up/Down buttons — desktop only */}
            <div className="hidden md:flex flex-col gap-1.5 absolute right-3 top-1/2 -translate-y-1/2 z-10">
              <button
                onClick={() => scrollRef.current?.scrollBy({ top: -300, behavior: 'smooth' })}
                className="w-11 h-11 rounded-full bg-gray-700/80 hover:bg-blue-600 border border-white/10 hover:border-blue-500 flex items-center justify-center text-gray-200 hover:text-white transition-all shadow-lg"
                aria-label="Scroll up"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                onClick={() => scrollRef.current?.scrollBy({ top: 300, behavior: 'smooth' })}
                className="w-11 h-11 rounded-full bg-gray-700/80 hover:bg-blue-600 border border-white/10 hover:border-blue-500 flex items-center justify-center text-gray-200 hover:text-white transition-all shadow-lg"
                aria-label="Scroll down"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
            {/* Drawer Header */}
            <div className="flex items-center justify-between p-5 border-b border-white/10 flex-shrink-0" style={{ paddingTop: 'max(20px, calc(20px + env(safe-area-inset-top)))' }}>
              <h2 className="text-lg font-semibold text-white">Cart ({getTotalItems()})</h2>
              <button onClick={closeCart} aria-label="Close cart" className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto overscroll-contain min-h-0 scroll-smooth"
              style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.2) transparent' }}
            >

              {
                cart.length === 0 ? (
                  <div className="p-6 flex flex-col items-center justify-center text-center h-64">
                    <div className="w-16 h-16 bg-gray-800 rounded-full flex items-center justify-center mb-4">
                      <ShoppingCart className="w-8 h-8 text-gray-600" />
                    </div>
                    <p className="text-gray-400 mb-4">Your cart is empty</p>
                    <Link
                      to="/products"
                      onClick={closeCart}
                      className="bg-blue-600 text-white px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
                    >
                      Browse Products
                    </Link>
                  </div>
                ) : (
                  <div className="overflow-y-auto max-h-[60vh] p-4 space-y-3 scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent">
                    
                    {/* Validation Warning */}
                    {hasItemsWithoutVariant && (
                      <div className="p-3 rounded-lg border mb-3" style={{ background: 'rgba(245,158,11,0.1)', borderColor: 'rgba(245,158,11,0.2)' }}>
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                          <div>
                            <p className="text-amber-400 font-semibold text-xs mb-0.5">Variant Required</p>
                            <p className="text-amber-400/80 text-[10px] leading-relaxed">
                              Some items in your cart were added without a variant and can't be checked out.
                              Remove them (bin icon) and add them again from the product page to pick a variant.
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Cart step indicator */}
                    <div className="flex items-center gap-2 pb-2">
                      {[{ n: 1, label: 'Cart' }, { n: 2, label: 'Details' }, { n: 3, label: 'Payment' }].map(({ n, label }, i) => (
                        <div key={n} className="flex items-center gap-1 flex-1">
                          <div className="flex items-center gap-1.5">
                            <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${n === 1 ? 'bg-blue-600 text-white' : 'bg-white/10 text-white/30'}`}>{n}</div>
                            <span className={`text-[10px] font-medium whitespace-nowrap ${n === 1 ? 'text-white' : 'text-white/30'}`}>{label}</span>
                          </div>
                          {i < 2 && <div className="flex-1 h-px bg-white/[0.08] mx-1" />}
                        </div>
                      ))}
                    </div>
                    {cart.map(item => {
                      const cartKey = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
                      const cartImgSrc = safeImageSrc(item.image);
                      const isLowStock = item.stock !== undefined && item.stock > 0 && item.stock <= 5;
                      const isOutOfStock = item.stock !== undefined && item.stock === 0;
                      return (
                        <div key={cartKey} className="flex gap-3 bg-gray-800/50 rounded-xl p-3 border border-white/10">
                          {/* Product Image */}
                          <div className="w-16 h-16 rounded-lg overflow-hidden flex-shrink-0 flex items-center justify-center bg-[var(--sf-bg,#030a14)] border border-white/5">
                            {cartImgSrc ? (
                              // codeql[js/xss] codeql[js/client-side-unvalidated-url-redirection] — URL whitelistowany przez safeImageSrc (http/https/względny/data:image)
                              <img src={cartImgSrc} alt={item.name} width="64" height="64" className="w-full h-full object-contain" loading="lazy" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-gray-900">
                                <Package className="w-6 h-6 text-gray-600" />
                              </div>
                            )}
                          </div>
                          {/* Details */}
                          <div className="flex-1 min-w-0">
                            <h3 className="font-medium text-white text-sm truncate">{item.name}</h3>
                            {(item.variantName || item.dosage) ? (
                              <p className="text-xs text-gray-400">{item.variantName || item.dosage}</p>
                            ) : (
                              <p className="text-xs text-amber-400 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                No variant selected
                              </p>
                            )}
                            <p className="text-blue-400 font-semibold text-sm mt-0.5">£{(item.priceNum * item.quantity).toFixed(2)}</p>
                            {isLowStock && <p className="text-xs text-amber-400 mt-0.5">Only {item.stock} left!</p>}
                            {isOutOfStock && <p className="text-xs text-red-400 mt-0.5">Out of stock</p>}
                            <div className="flex items-center justify-between mt-2">
                              <div className="flex items-center bg-gray-900 rounded-lg border border-white/10">
                                <button onClick={() => updateQuantity(cartKey, -1)} aria-label="Decrease quantity" className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-800 rounded-l-lg text-gray-400 hover:text-white transition-colors">
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-7 text-center text-xs font-medium text-white">{item.quantity}</span>
                                <button
                                  onClick={() => updateQuantity(cartKey, 1)}
                                  disabled={isOutOfStock || (item.stock !== undefined && item.quantity >= item.stock)}
                                  aria-label="Increase quantity"
                                  className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-800 rounded-r-lg text-gray-400 hover:text-white transition-colors disabled:opacity-30"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                              <button onClick={() => removeFromCart(cartKey)} aria-label="Remove item from cart" className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-600 hover:text-red-400 transition-colors rounded-lg -mr-1">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {/* Recently Viewed in cart */}
                    <Suspense fallback={null}>
                      <RecentlyViewedProducts
                        items={getRecentlyViewed()}
                        variant="compact"
                      />
                    </Suspense>
                  </div>
                )
              }
            </div>

            {/* Drawer Footer */}
              <div className="border-t border-white/10 p-4 space-y-3 bg-gray-900 flex-shrink-0">
                {cart.length > 0 ? (
                  <>
                    {/* Free shipping progress bar */}
                    {getSubtotal() < FREE_SHIPPING_THRESHOLD ? (
                      <div className="bg-[var(--sf-card,#0a1929)] border border-white/[0.08] rounded-xl p-3">
                        <div className="flex justify-between items-center mb-1.5">
                          <span className="text-xs text-gray-400 flex items-center gap-1.5">
                            <Truck className="w-3 h-3 text-emerald-400" />
                            Add <span className="text-white font-semibold ml-1">£{(FREE_SHIPPING_THRESHOLD - getSubtotal()).toFixed(2)}</span>&nbsp;more for free shipping
                          </span>
                        </div>
                        <div className="h-1.5 bg-gray-700 rounded-full overflow-hidden">
                          <div className="h-full bg-gradient-to-r from-emerald-600 to-emerald-400 rounded-full transition-all duration-500" style={{ width: `${Math.min(100, (getSubtotal() / FREE_SHIPPING_THRESHOLD) * 100)}%` }} />
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                        <p className="text-xs text-emerald-400 font-medium">Free UK shipping unlocked on this order!</p>
                      </div>
                    )}
                    {/* Order total */}
                    <div className="flex items-center justify-between text-sm font-semibold">
                      <span className="text-gray-400">Total ({getTotalItems()} items)</span>
                      <span className="text-white text-lg">£{getTotalPrice()}</span>
                    </div>
                    <button
                      onClick={() => {
                        if (hasItemsWithoutVariant) return;
                        try {
                          trackBeginCheckout(
                            cart.map(c => ({
                              item_id: merchantItemId(c.id),
                              item_name: c.name,
                              item_variant: c.dosage || c.variantId,
                              price: c.priceNum || Number(c.price) || 0,
                              quantity: c.quantity,
                              currency: 'GBP',
                            })),
                            Number(getTotalPrice()),
                          );
                        } catch { /* never block checkout */ }
                        closeCart();
                        // Legacy SEO mirror (prohealthpeptides.co.uk) cannot own check-domains-allow-line
                        // a checkout session — send the shopper to the canonical
                        // origin explicitly instead of being 302'd mid-flow.
                        if (isLegacyHost()) {
                          // Cross-origin hop: carry the cart in the URL —
                          // localStorage doesn't cross origins, so without
                          // this the canonical checkout shows "cart empty".
                          window.location.href = buildTransactionalHrefWithCart('/checkout', cart);
                          return;
                        }
                        navigate('/checkout');
                      }}
                      disabled={hasItemsWithoutVariant}
                      aria-label="Proceed to checkout"
                      className={`w-full py-3.5 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 ${
                        hasItemsWithoutVariant
                          ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                          : 'bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 text-white '
                      }`}
                    >
                      <Lock className="w-4 h-4" />
                      {hasItemsWithoutVariant ? 'Select variant for all items' : 'Continue to Checkout'}
                    </button>
                    <LegacyHostNotice className="pt-1" />

                    {/* Cart trust badges */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      {[
                        { icon: Lock, label: 'SSL Secure', color: 'text-blue-400' },
                        { icon: BadgeCheck, label: '≥99% HPLC', color: 'text-emerald-400' },
                        { icon: Truck, label: 'UK Based', color: 'text-cyan-400' },
                      ].map(({ icon: Icon, label, color }) => (
                        <div key={label} className="flex flex-col items-center gap-1 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06]">
                          <Icon className={`w-3.5 h-3.5 ${color}`} />
                          <span className={`text-[10px] font-semibold ${color} uppercase tracking-wide`}>{label}</span>
                        </div>
                      ))}
                    </div>
                    {/* Continue Shopping — closes drawer and keeps your scroll position */}
                    <button
                      type="button"
                      onClick={closeCart}
                      className="w-full py-2.5 rounded-xl border border-emerald-500/30 hover:border-emerald-400/60 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 hover:text-emerald-200 text-sm font-semibold transition-all flex items-center justify-center gap-2"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      Continue Shopping — add more products
                    </button>
                    <p className="text-[10px] text-[var(--sf-muted,#7895bd)] text-center">Your cart stays saved while you keep browsing.</p>
                  </>
                ) : null}
              </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          PREMIUM FOOTER
      ═══════════════════════════════════════════════════════════════ */}
      {!isAuthPage && !holdForResearchGate && <footer className="relative bg-[var(--sf-bg,#03080f)] mt-auto overflow-hidden">
        {/* Background glow */}



        {/* Top divider */}
        <div className="h-px bg-gradient-to-r from-transparent via-blue-600/30 to-transparent" />

        {/* ── Newsletter / CTA banner ── */}
        <div className="border-b border-white/[0.05]">
          <div className="container mx-auto px-6 py-8">
            <div className="flex flex-col md:flex-row items-center justify-between gap-6 rounded-2xl border border-blue-500/15 bg-gradient-to-r from-blue-900/20 via-[var(--sf-bg,#060f1e)]/60 to-indigo-900/20 px-7 py-6">
              <div>
                <div className="text-[10px] font-bold tracking-[0.18em] uppercase text-blue-300 mb-1">Research Updates</div>
                <div className="text-lg font-bold text-white">{isContactPage ? 'Stay at the frontier of laboratory science' : 'Stay at the frontier of peptide science'}</div>
                <p className="text-[var(--sf-muted,#5a80a6)] text-sm mt-1">{isContactPage ? 'New arrivals and research breakthroughs.' : 'New arrivals, HPLC reports, and research breakthroughs.'}</p>
              </div>
              <a
                href="/contact"
                className="flex-shrink-0 inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-sm rounded-xl shadow-[0_4px_20px_rgba(37,99,235,0.4)] hover:shadow-[0_4px_28px_rgba(37,99,235,0.6)] transition-all duration-200 hover:-translate-y-px border border-blue-400/20"
              >
                <Mail className="w-4 h-4" /> Contact Us
              </a>
            </div>
          </div>
        </div>

        {/* ── Main footer grid ── */}
        <div className="container mx-auto px-6 pt-16 pb-10">
          <div className="grid grid-cols-2 lg:grid-cols-[1.8fr_1fr_1fr_1fr_1fr] gap-8 mb-14">

            {/* Brand column */}
            <div className="col-span-2 lg:col-span-1">
              <a href="/" className="inline-flex items-center gap-3 mb-5 group">
                <div className="relative">
                  <div className="absolute inset-0 bg-blue-500/15 rounded-xl" />
                  <Logo size="md" />
                </div>
                <div className="flex flex-col leading-none">
                  <span className="font-bold text-white text-[15px] tracking-tight group-hover:text-blue-300 transition-colors">PH Labs</span>
                  <span className="text-[10px] text-blue-300/90 font-medium tracking-widest uppercase">Research Grade</span>
                </div>
              </a>
              <p className="text-[var(--sf-muted,#5a80a6)] text-sm leading-relaxed mb-4 max-w-[260px]">
                {isContactPage
                  ? 'UK-registered laboratory supplier supporting qualified research teams.'
                  : (siteSettings.footerTagline || 'HPLC-tested, research-grade lyophilised peptides. For laboratory research use only.')}
              </p>

              {/* Quality badges */}
              <div className="flex flex-col gap-2 mb-6">
                {[
                  { icon: FlaskConical, label: '≥99% HPLC Purity', color: 'text-blue-400', bg: 'bg-blue-500/10', border: 'border-blue-500/20' },
                  { icon: TestTube, label: 'Third-Party Lab Tested', color: 'text-indigo-400', bg: 'bg-indigo-500/10', border: 'border-indigo-500/20' },
                  { icon: Shield, label: 'UK Registered Company', color: 'text-green-400', bg: 'bg-green-500/10', border: 'border-green-500/20' },
                ].filter(b => !(isContactPage && b.label === '≥99% HPLC Purity')).map(b => (
                  <div key={b.label} className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg ${b.bg} border ${b.border} w-fit`}>
                    <b.icon className={`w-3.5 h-3.5 ${b.color}`} />
                    <span className={`text-[11px] font-semibold ${b.color}`}>{b.label}</span>
                  </div>
                ))}
              </div>

              {/* Social icons */}
              <div className="flex items-center gap-2 flex-wrap">
                {siteSettings.whatsappNumber && (
                  <a href={`https://wa.me/${siteSettings.whatsappNumber}`} target="_blank" rel="noopener noreferrer"
                    aria-label="Contact us on WhatsApp"
                    className="w-9 h-9 rounded-xl bg-green-600/15 hover:bg-green-600/30 border border-green-600/20 hover:border-green-500/40 flex items-center justify-center text-green-500 hover:text-green-400 transition-all duration-200 hover:-translate-y-px">
                    <WhatsAppIcon className="w-4 h-4" />
                  </a>
                )}
                {siteSettings.facebookUrl && (
                  <a href={siteSettings.facebookUrl} target="_blank" rel="noopener noreferrer"
                    aria-label="Follow us on Facebook"
                    className="w-9 h-9 rounded-xl bg-blue-600/15 hover:bg-blue-600/30 border border-blue-600/20 hover:border-blue-500/40 flex items-center justify-center text-blue-400 hover:text-blue-300 transition-all duration-200 hover:-translate-y-px">
                    <FacebookIcon className="w-3.5 h-3.5" />
                  </a>
                )}
                {siteSettings.instagramUrl && (
                  <a href={siteSettings.instagramUrl} target="_blank" rel="noopener noreferrer"
                    aria-label="Follow us on Instagram"
                    className="w-9 h-9 rounded-xl bg-pink-600/15 hover:bg-pink-600/30 border border-pink-600/20 hover:border-pink-500/40 flex items-center justify-center text-pink-400 hover:text-pink-300 transition-all duration-200 hover:-translate-y-px">
                    <InstagramIcon className="w-4 h-4" />
                  </a>
                )}
                {siteSettings.twitterUrl && (
                  <a href={siteSettings.twitterUrl} target="_blank" rel="noopener noreferrer"
                    aria-label="Follow us on X (Twitter)"
                    className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 hover:border-white/20 flex items-center justify-center text-[var(--sf-text2,#8caad4)] hover:text-white transition-all duration-200 hover:-translate-y-px">
                    <TwitterXIcon className="w-3.5 h-3.5" />
                  </a>
                )}
                {siteSettings.youtubeUrl && (
                  <a href={siteSettings.youtubeUrl} target="_blank" rel="noopener noreferrer"
                    aria-label="Subscribe on YouTube"
                    className="w-9 h-9 rounded-xl bg-red-600/15 hover:bg-red-600/30 border border-red-600/20 hover:border-red-500/40 flex items-center justify-center text-red-400 hover:text-red-300 transition-all duration-200 hover:-translate-y-px">
                    <YoutubeIcon className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>

            {/* Products column */}
            <div>
              <h3 className="text-[11px] font-bold tracking-[0.14em] uppercase text-blue-300 mb-5 flex items-center gap-2">
                <FlaskConical className="w-3.5 h-3.5" /> Products
              </h3>
              <ul className="space-y-2.5">
                <li>
                  <a href="/products" className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm">
                    <span className="w-1 h-1 rounded-full bg-blue-600/40 group-hover:bg-blue-400 transition-colors flex-shrink-0" />
                    {isContactPage ? 'All Products' : 'All Peptides'}
                  </a>
                </li>
                {!isContactPage && (() => {
                  const activeProds = searchProducts.filter(p => p.isActive !== false && p.stock > 0);
                  const cats = Array.from(
                    new Map(
                      activeProds
                        .filter(p => p.category)
                        .map(p => {
                          const slug = p.category!.toLowerCase().replace(/\s+/g, '-');
                          const label = p.category!.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                          return [slug, label] as [string, string];
                        })
                    ).entries()
                  );
                  return cats.map(([slug, label]) => (
                    <li key={slug}>
                      <a href={`/products?category=${slug}`} className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm">
                        <span className="w-1 h-1 rounded-full bg-blue-600/40 group-hover:bg-blue-400 transition-colors flex-shrink-0" />
                        {label}
                      </a>
                    </li>
                  ));
                })()}
                {isVip && (
                  <li>
                    <a href="/vip" className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm">
                      <span className="w-1 h-1 rounded-full bg-blue-600/40 group-hover:bg-blue-400 transition-colors flex-shrink-0" />
                      VIP Store
                    </a>
                  </li>
                )}
              </ul>
            </div>

            {/* Company column */}
            <div>
              <h3 className="text-[11px] font-bold tracking-[0.14em] uppercase text-blue-300 mb-5 flex items-center gap-2">
                <Microscope className="w-3.5 h-3.5" /> Company
              </h3>
              <ul className="space-y-2.5">
                {[
                  { label: 'About Us', href: '/about' },
                  { label: 'Who Tests Our Products', href: '/about#who-tests-our-products' },
                  { label: 'Quality Control', href: '/quality-control' },
                  { label: 'Research Library', href: '/resources' },
                  isContactPage
                    ? { label: 'Lab Reports', href: '/lab-reports' }
                    : { label: 'HPLC Lab Reports', href: '/lab-reports' },
                  { label: 'Lab Test Verification', href: '/verify' },
                  { label: 'FAQ', href: '/#faq' },
                  { label: 'Contact Us', href: '/contact' },
                  { label: 'Storage Guide', href: '/storage-guide' },
                  
                ].filter(l => l.href !== '/verify' || siteSettings.verifyBatchEnabled !== false).map(l => (
                  <li key={l.label}>
                    <a href={l.href} className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm">
                      <span className="w-1 h-1 rounded-full bg-blue-600/40 group-hover:bg-blue-400 transition-colors flex-shrink-0" />
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Legal column */}
            <div>
              <h3 className="text-[11px] font-bold tracking-[0.14em] uppercase text-blue-300 mb-5 flex items-center gap-2">
                <Dna className="w-3.5 h-3.5" /> Legal
              </h3>
              <ul className="space-y-2.5">
                {[
                  { label: 'Terms & Conditions', href: '/terms-and-conditions' },
                  { label: 'Privacy Policy', href: '/privacy-policy' },
                  { label: 'Refund Policy', href: '/refund-policy' },
                  { label: 'Shipping Policy', href: '/shipping-policy' },
                  { label: 'Cookie Policy', href: '/cookies' },
                  { label: 'Privacy Requests', href: '/privacy-requests' },
                ].map(l => (
                  <li key={l.label}>
                    <Link to={l.href} className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm">
                      <span className="w-1 h-1 rounded-full bg-blue-600/40 group-hover:bg-blue-400 transition-colors flex-shrink-0" />
                      {l.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      import('@/components/CookieConsent').then(m => m.openCookieSettings());
                    }}
                    className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm w-full text-left"
                  >
                    <span className="w-1 h-1 rounded-full bg-blue-600/40 group-hover:bg-blue-400 transition-colors flex-shrink-0" />
                    Cookie Settings
                  </button>
                </li>
              </ul>
            </div>

            {/* Contact column */}
            <div>
              <h3 className="text-[11px] font-bold tracking-[0.14em] uppercase text-blue-300 mb-5 flex items-center gap-2">
                <Mail className="w-3.5 h-3.5" /> Contact
              </h3>
              <div className="space-y-3 mb-6">
                <p className="font-semibold text-sm" style={{ color: 'var(--sf-muted, #7a9ec2)' }}>PH Labs</p>
                <p className="text-xs" style={{ color: 'var(--sf-muted, #5a80a6)' }}>Registered in England &amp; Wales</p>
                <a href="mailto:info@phlabs.co.uk"
                  className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm break-all">
                  <Mail className="w-3.5 h-3.5 flex-shrink-0 text-blue-500/60 group-hover:text-blue-400 transition-colors" />
                  info@phlabs.co.uk
                </a>
                {siteSettings.contactPhone && (
                  <a href={`tel:${siteSettings.contactPhone}`}
                    className="group flex items-center gap-2 text-[var(--sf-muted,#5a80a6)] hover:text-[var(--sf-text2,#8caad4)] transition-colors text-sm">
                    <MapPin className="w-3.5 h-3.5 flex-shrink-0 text-blue-500/60 group-hover:text-blue-400 transition-colors" />
                    {siteSettings.contactPhone}
                  </a>
                )}
                {siteSettings.whatsappNumber && (
                  <a href={`https://wa.me/${siteSettings.whatsappNumber}`} target="_blank" rel="noopener noreferrer"
                    className="group flex items-center gap-2 text-[var(--sf-text2,#8aa8c8)] hover:text-green-400 transition-colors text-sm">
                    <WhatsAppIcon className="w-3.5 h-3.5 flex-shrink-0 text-green-600/50 group-hover:text-green-400 transition-colors" />
                    WhatsApp
                  </a>
                )}
              </div>
              {/* Payment info */}
              <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--sf-accent-soft, rgba(37,99,235,0.05))', border: '1px solid var(--sf-line, rgba(37,99,235,0.1))' }}>
                <div className="text-[10px] font-bold tracking-wider uppercase" style={{ color: 'var(--sf-text2, #9cb8d9)' }}>Secure Payment</div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--sf-text2, #8aa8c8)' }}>
                  Secure Open Banking / Pay by Bank — FCA-regulated, bank-grade security. No card details stored.
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { icon: Lock, label: 'SSL Secure' },
                    { icon: Shield, label: 'FCA-Regulated' },
                    { icon: Landmark, label: 'Open Banking' },
                  ].map(({ icon: BIcon, label }) => (
                    <div key={label} className="flex items-center gap-1 px-2 py-1 rounded-lg" style={{ background: 'var(--sf-accent-soft, rgba(37,99,235,0.06))', border: '1px solid var(--sf-line, rgba(37,99,235,0.12))' }}>
                      <BIcon className="w-2.5 h-2.5 text-blue-500/60" />
                      <span className="text-[10px] font-semibold" style={{ color: 'var(--sf-text2, #9cb8d9)' }}>{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* ── Payment & Security section ── */}
          <div className="border-t border-white/[0.05] pt-8 mb-8">
            {/* Payment & Security card */}
            <div className="rounded-2xl border border-green-500/15 bg-green-500/[0.04] p-5 mb-6">
              <div className="flex items-center gap-2 mb-4">
                <Lock className="w-4 h-4 text-green-400 shrink-0" />
                <span className="text-[11px] font-bold tracking-[0.12em] uppercase text-green-400/80">Payment &amp; Security</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Open Banking */}
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0 mt-0.5">
                    <Landmark className="w-4 h-4 text-blue-400" />
                  </div>
                  <div>
                    <p className="text-[var(--sf-text,#c8daf0)] text-xs font-semibold mb-0.5">Secure Open Banking / Pay by Bank</p>
                    <p className="text-[var(--sf-text2,#8aa8c8)] text-[11px] leading-relaxed">
                      Payments processed directly via your bank — no card details stored. FCA-regulated, bank-grade security.
                    </p>
                  </div>
                </div>
                {/* SSL */}
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center shrink-0 mt-0.5">
                    <Shield className="w-4 h-4 text-green-400" />
                  </div>
                  <div>
                    <p className="text-[var(--sf-text,#c8daf0)] text-xs font-semibold mb-0.5">256-bit SSL Encryption</p>
                    <p className="text-[var(--sf-text2,#8aa8c8)] text-[11px] leading-relaxed">
                      All data transmitted over this site is protected by industry-standard TLS/SSL encryption.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Trust badges */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              {[
                { icon: Lock, label: '256-bit SSL Encrypted', color: 'text-green-400', bg: 'bg-green-500/[0.07]', border: 'border-green-500/15' },
                { icon: Landmark, label: 'Open Banking / Pay by Bank', color: 'text-blue-400', bg: 'bg-blue-500/[0.07]', border: 'border-blue-500/15' },
                { icon: BadgeCheck, label: 'FCA-Regulated Payments', color: 'text-sky-400', bg: 'bg-sky-500/[0.07]', border: 'border-sky-500/15' },
                { icon: FlaskConical, label: 'HPLC Lab Tested', color: 'text-indigo-400', bg: 'bg-indigo-500/[0.07]', border: 'border-indigo-500/15' },
                { icon: MapPin, label: 'UK Based & Registered', color: 'text-blue-400', bg: 'bg-blue-500/[0.07]', border: 'border-blue-500/15' },
              ].filter(b => !(isContactPage && b.label === 'HPLC Lab Tested')).map(b => (
                <div key={b.label} className={`flex items-center gap-2 px-3.5 py-2 rounded-xl ${b.bg} border ${b.border}`}>
                  <b.icon className={`w-3.5 h-3.5 ${b.color} shrink-0`} />
                  <span className={`${b.color} text-[10px] font-semibold tracking-wide`}>{b.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* ── MHRA Disclaimer ── */}
          {siteSettings.mhraDisclaimerEnabled !== false && !isContactPage && (
            <div className="border border-amber-500/25 bg-amber-500/[0.06] rounded-2xl px-6 py-5 mb-6">
              <p className="text-[11px] text-amber-300/85 font-semibold text-center leading-relaxed uppercase tracking-[0.06em]">
                ⚠ All products sold by PH Labs are strictly for laboratory research use only. Not for human or veterinary consumption. Not intended to diagnose, treat, cure or prevent any disease. Products have not been evaluated or approved by the MHRA or FDA. Must be 18+ to purchase.
              </p>
            </div>
          )}

          {/* Purity badge strip */}
          <div className="flex flex-wrap items-center justify-center gap-4 mb-6">
            {(isContactPage
              ? ['Third-Party Lab Tested', 'UK Registered Company']
              : ['≥99% HPLC Purity', 'Third-Party Lab Tested', 'UK Registered Company', 'CoA With Every Order']
            ).map(badge => (
              <span key={badge} className="text-[10px] font-bold tracking-wider uppercase" style={{ color: 'var(--sf-text2, #8caad4)' }}>
                {badge}
              </span>
            ))}
          </div>

          {/* ── Listed on Peptide Supermarket verification badge ── */}
          {!isContactPage && psBadgeOk && (
          <div className="flex justify-center mb-6">
            <a
              href="https://peptidesupermarket.co.uk/suppliers/ph-labs?utm_source=supplier_badge&utm_medium=referral&utm_campaign=listed_on"
              title="PH Labs on Peptide Supermarket"
              target="_blank"
              rel="noopener"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '8px 16px',
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: '8px',
                textDecoration: 'none',
                fontFamily: 'system-ui, -apple-system, sans-serif',
                fontSize: '14px',
                color: 'var(--sf-accent, #166534)',
              }}
            >
              <img
                src="/images/peptide-supermarket-badge.svg"
                alt="Peptide Supermarket"
                width={24}
                height={24}
                style={{ verticalAlign: 'middle', marginRight: '8px' }}
                onError={() => setPsBadgeOk(false)}
              />
              <span>Listed on <strong>Peptide Supermarket</strong></span>
            </a>
          </div>
          )}

          {/* ── Bottom bar ── */}

          <div className="flex flex-col md:flex-row justify-between items-center gap-3">
            <p className="text-[var(--sf-muted,#7a9ec2)] text-xs">
              © 2026 PH Labs — All rights reserved. Registered in England &amp; Wales, United Kingdom.

              {siteSettings.companyRegNumber && (
                /sole\s*trader/i.test(siteSettings.companyRegNumber)
                  ? <> {siteSettings.companyRegNumber}.</>
                  : <> Company No. {siteSettings.companyRegNumber}.</>
              )}
              {siteSettings.companyAddress && <> {siteSettings.companyAddress}.</>}
            </p>
            {!isContactPage && (
            <p className="text-[var(--sf-muted,#7a9ec2)] text-xs text-center md:text-right">
              For laboratory research use only. Not for human or veterinary consumption.
            </p>
            )}

          </div>
        </div>
      </footer>}

      {/* GDPR Cookie Consent Banner */}
      {siteSettings.cookieConsentEnabled && !isLandingPage && (
        <Suspense fallback={null}><CookieConsent /></Suspense>
      )}

      {/* Admin Quick-Access Button — admins + packing staff */}
      {(isAdmin || isOrdersStaff) && (
        <div className="fixed z-[9999]" style={{ bottom: '5.5rem', right: '1.5rem' }}>
          {/* Tooltip label */}
          <div className="group relative flex items-center justify-end">
            <Link
              to="/admin"
              aria-label="Admin panel"
              className="flex items-center gap-3"
              style={{ textDecoration: 'none' }}
            >
              {/* Tooltip — visible on hover of the link */}
              <span
                className="opacity-0 group-hover:opacity-100 transition-all duration-200 translate-x-2 group-hover:translate-x-0 bg-[var(--sf-card,#0b1a30)] border border-white/10 text-white text-xs font-semibold px-3 py-2 rounded-xl whitespace-nowrap pointer-events-none select-none"
                style={{ boxShadow: 'var(--sf-shadow, 0 4px 20px rgba(0,0,0,0.5))' }}
              >
                Admin Panel
              </span>
              {/* Circle button */}
              <div
                className="w-14 h-14 rounded-full bg-[var(--sf-card,#0d1f3c)] border-2 border-blue-500/50 flex items-center justify-center group-hover:bg-[var(--sf-card,#1a3a6c)] group-hover:border-blue-400 group-hover:scale-110 active:scale-95 transition-all duration-300 shrink-0"
                style={{ boxShadow: '0 4px 20px rgba(37,99,235,0.35)' }}
              >
                <SettingsIcon
                  className="text-blue-400 group-hover:text-blue-200 transition-all duration-300 group-hover:rotate-45"
                  style={{ width: 22, height: 22 }}
                />
              </div>
            </Link>
          </div>
        </div>
      )}

      {/* WhatsApp Floating Button */}
      {siteSettings.whatsappNumber && location.pathname === '/contact' && (
        <a
          href={`https://wa.me/${siteSettings.whatsappNumber}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with us on WhatsApp"
          className="fixed bottom-24 right-6 z-50 group flex items-center gap-3"
          style={{ filter: 'drop-shadow(0 4px 20px rgba(37,211,102,0.4))' }}
        >
          {/* Tooltip */}
          <span
            className="hidden sm:block opacity-0 group-hover:opacity-100 transition-all duration-200 translate-x-2 group-hover:translate-x-0 bg-[var(--sf-card,#0b1a30)] border border-white/10 text-white text-xs font-semibold px-3 py-2 rounded-xl whitespace-nowrap pointer-events-none"
            style={{ boxShadow: 'var(--sf-shadow, 0 4px 20px rgba(0,0,0,0.4))' }}
          >
            Chat with us
          </span>
          {/* Button */}
          <div className="relative w-11 h-11 shrink-0">
            {/* Pulse rings */}
            <span className="absolute inset-0 rounded-full bg-[#25D366]/40 animate-ping" style={{ animationDuration: '2s' }} />
            <span className="absolute inset-1 rounded-full bg-[#25D366]/20 animate-ping" style={{ animationDuration: '2s', animationDelay: '0.4s' }} />
            {/* Main circle */}
            <span className="absolute inset-0 w-11 h-11 rounded-full bg-[#25D366] group-hover:bg-[var(--sf-primary-fill,#1ebe5c)] flex items-center justify-center transition-all duration-300 group-hover:scale-110 active:scale-95 shadow-[0_4px_24px_rgba(37,211,102,0.5)]">
              <WhatsAppIcon className="w-5 h-5 text-white" />
            </span>
          </div>
        </a>
      )}

      {/* ── Add-to-cart toast (replaces auto-opening drawer so page doesn't jump) ── */}
      {addToast && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-[10002] pointer-events-auto"
          style={{ bottom: 'calc(72px + env(safe-area-inset-bottom))' }}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-emerald-500/40 bg-[var(--sf-card,#0b1a30)]/95 backdrop-blur shadow-2xl shadow-emerald-500/10 max-w-[92vw]">
            <div className="w-7 h-7 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
              <ShoppingCart className="w-4 h-4 text-emerald-300" />
            </div>
            <p className="text-white text-xs font-medium flex-1 min-w-0 truncate">{addToast}</p>
            <button
              type="button"
              onClick={() => { setAddToast(null); setIsCartOpen(true); }}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#04101f] text-xs font-bold transition-colors"
            >
              View cart
            </button>
          </div>
        </div>
      )}

      {/* ── Sticky MHRA Disclaimer Bar — hidden on auth/admin pages ── */}
      {/* In-flow spacer so the fixed bar never covers the footer at page end */}
      {!isCleanPage && !isContactPage && <div aria-hidden="true" style={{ height: '44px' }} />}
      {!isCleanPage && !isContactPage && <div className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none">
        <div
          className="px-4 py-2.5 text-center"
          style={{
            background: 'var(--sf-bg, linear-gradient(to top, rgba(4,8,18,0.98) 0%, rgba(4,8,18,0.92) 100%))',
            borderTop: '1px solid rgba(245,158,11,0.2)',
          }}
        >
          <p className="text-[10px] leading-relaxed" style={{ color: 'var(--sf-warn, rgba(245,158,11,0.7))' }}>
            <span className="font-bold">Research use only.</span>{' '}
            All products are strictly for laboratory research. Not for human or veterinary consumption. Not intended to diagnose, treat, cure or prevent any disease. Not evaluated by MHRA or FDA. 18+ only.
          </p>
        </div>
      </div>}

    </div>
  );
}

// Export helper for product pages to add items via event
export const cartEventName = 'php:add-to-cart';
export function dispatchAddToCart(item: CartItem) {
  // Persist to localStorage SYNCHRONOUSLY first, so a navigation to /checkout
  // that happens before React's save effect commits still finds the item.
  // The Layout's event handler will then reconcile in-memory state.
  try {
    const raw = localStorage.getItem('php_cart');
    const existing: CartItem[] = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(existing) ? existing : [];
    const key = item.variantId ? `${item.id}-${item.variantId}` : String(item.id);
    const idx = list.findIndex(i => {
      const k = i.variantId ? `${i.id}-${i.variantId}` : String(i.id);
      return k === key;
    });
    if (idx >= 0) {
      list[idx] = { ...list[idx], quantity: (list[idx].quantity || 0) + 1 };
    } else {
      list.push({ ...item, quantity: 1 });
    }
    const ok = safeCartWrite('php_cart', JSON.stringify(list), 'dispatchAddToCart');
    if (!ok) {
      logCartEvent({
        type: 'add_to_cart_failure',
        key: String(item.id),
        message: 'localStorage write failed during add-to-cart',
        source: 'dispatchAddToCart',
        extra: { productId: item.id, variantId: item.variantId ?? null, listSize: list.length },
      });
    }
  } catch (e) {
    const err = e as { name?: string; message?: string };
    logCartEvent({
      type: 'add_to_cart_failure',
      key: String(item.id),
      code: err?.name || 'unknown',
      message: err?.message || 'dispatchAddToCart crashed',
      source: 'dispatchAddToCart',
      extra: { productId: item.id, variantId: item.variantId ?? null },
    });
  }
  window.dispatchEvent(new CustomEvent(cartEventName, { detail: item }));
}



