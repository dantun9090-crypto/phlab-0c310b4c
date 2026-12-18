import { useState, useEffect, useRef, Component, ReactNode, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { logoutUser } from '@/lib/firebase';
import { useAdminGuard } from '@/hooks/useAdminGuard';
import { ensureAdminUnlock } from '@/lib/admin-unlock';

import { checkAdminIpAllowed } from '@/lib/admin-ip-gate.functions';
import { logSecurityEvent } from '@/lib/security-events';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Loader2, Menu, WifiOff, RefreshCw, Clock, Command as CmdIcon, ExternalLink, LogOut, Cloud } from 'lucide-react';
import AdminSidebar from './components/AdminSidebar';
import CommandPalette, { type CommandItem } from './components/CommandPalette';
import DevModeBanner from './components/DevModeBanner';
import AdminSpaFallbackBanner from '@/components/admin/AdminSpaFallbackBanner';
import DashboardTab from './tabs/DashboardTab';

/**
 * Admin-scoped React Query client. The storefront never imports this module,
 * so its cache/defaults stay isolated to the panel. Module-level singleton:
 * one cache shared by every tab (see src/lib/queries/all-orders.ts).
 */
const adminQueryClient = new QueryClient();
const InventoryTab = lazy(() => import('./tabs/InventoryTab'));
const OrdersTab = lazy(() => import('./tabs/OrdersTab'));
const RevenueTab = lazy(() => import('./tabs/RevenueTab'));
const CustomersTab = lazy(() => import('./tabs/CustomersTab'));
const MarketingTab = lazy(() => import('./tabs/MarketingTab'));
const DatabaseTab = lazy(() => import('./tabs/DatabaseTab'));
const InvoicesTab = lazy(() => import('./tabs/InvoicesTab'));
const OrderInvoicesTab = lazy(() => import('./tabs/OrderInvoicesTab'));
const BannerTab = lazy(() => import('./tabs/BannerTab'));
const SiteSettingsTab = lazy(() => import('./tabs/SiteSettingsTab'));
const ToolsTab = lazy(() => import('./tabs/ToolsTab'));
const ThemesTab = lazy(() => import('./tabs/ThemesTab'));
const BackupTab = lazy(() => import('./tabs/BackupTab'));
const FirestoreBackupsTab = lazy(() => import('./tabs/FirestoreBackupsTab'));
const BackupAuditLogTab = lazy(() => import('./tabs/BackupAuditLogTab'));
const AdvertsTab = lazy(() => import('./tabs/AdvertsTab'));
const PoliciesTab = lazy(() => import('./tabs/PoliciesTab'));
const LandingPageTab = lazy(() => import('./tabs/LandingPageTab'));
const AdsDomainsTab = lazy(() => import('./tabs/AdsDomainsTab'));
const ComplianceTab = lazy(() => import('./tabs/ComplianceTab'));
const AuditLogTab = lazy(() => import('./tabs/AuditLogTab'));
const EmailMarketingTab = lazy(() => import('./tabs/EmailMarketingTab'));
const EmailBrandingTab = lazy(() => import('./tabs/EmailBrandingTab'));
const NewsletterTab = lazy(() => import('./tabs/NewsletterTab'));
const EmailPreviewTab = lazy(() => import('./tabs/EmailPreviewTab'));
const EmailQueueTab = lazy(() => import('./tabs/EmailQueueTab'));
const IpWhitelistTab = lazy(() => import('./tabs/IpWhitelistTab'));
const SEOTab = lazy(() => import('./tabs/SEOTab'));
const FeaturedProductsTab = lazy(() =>
  import('./tabs/FeaturedProductsTab').then((m) => ({ default: m.FeaturedProductsTab })),
);
const QCDashboardTab = lazy(() => import('./tabs/QCDashboardTab'));
const LabTestsTab = lazy(() => import('./tabs/LabTestsTab'));
const SitemapTab = lazy(() => import('./tabs/SitemapTab'));
const SitemapAuditTab = lazy(() => import('./tabs/SitemapAuditTab'));
const PromoCodesTab = lazy(() => import('./tabs/PromoCodesTab'));
const FreeGiftTab = lazy(() => import('./tabs/FreeGiftTab'));
const ReviewsTab = lazy(() => import('./tabs/ReviewsTab'));
const DiagnosticsTab = lazy(() => import('./tabs/DiagnosticsTab'));
const PrerenderStatusTab = lazy(() => import('./tabs/PrerenderStatusTab'));
const GSCMonitorTab = lazy(() => import('./tabs/GSCMonitorTab'));
const MarketingCoverageTab = lazy(() => import('./tabs/MarketingCoverageTab'));
const MerchantFeedTab = lazy(() => import('./tabs/MerchantFeedTab'));
const MerchantFeedEditorTab = lazy(() => import('./tabs/MerchantFeedEditorTab'));
const BingFeedTab = lazy(() => import('./tabs/BingFeedTab'));
const IndexNowTab = lazy(() => import('./tabs/IndexNowTab'));
const ReindexHookTab = lazy(() => import('./tabs/ReindexHookTab'));
const AuthEventsTab = lazy(() => import('./tabs/AuthEventsTab'));
const VisitorsTab = lazy(() => import('./tabs/VisitorsTab'));
const PrivacyRequestsTab = lazy(() => import('./tabs/PrivacyRequestsTab'));
const CartEventsTab = lazy(() => import('./tabs/CartEventsTab'));
const MailHealthTab = lazy(() => import('./tabs/MailHealthTab'));
const SecurityAuditTab = lazy(() => import('./tabs/SecurityAuditTab'));
const EdgeMonitorTab = lazy(() => import('./tabs/EdgeMonitorTab'));
const SecurityEventsTab = lazy(() => import('./tabs/SecurityEventsTab'));
const FenaTab = lazy(() => import('./tabs/FenaTab'));
const PaymentsTab = lazy(() => import('./tabs/PaymentsTab'));
const BrokkrPayTab = lazy(() => import('./tabs/BrokkrPayTab'));
const PaymentTriageTab = lazy(() => import('./tabs/PaymentTriageTab'));

// ── Tab chunk prefetch ─────────────────────────────────────────────────
// Every tab above is a lazy chunk: first click = network wait before the
// tab renders. Warm the daily-driver chunks on idle and any tab chunk on
// sidebar hover/focus. Import specifiers mirror the lazy() declarations —
// Vite dedupes them into the same chunks, so this is pure pre-warming.
const TAB_PREFETCHERS: Record<string, () => Promise<unknown>> = {
  orders: () => import('./tabs/OrdersTab'),
  inventory: () => import('./tabs/InventoryTab'),
  customers: () => import('./tabs/CustomersTab'),
  revenue: () => import('./tabs/RevenueTab'),
  visitors: () => import('./tabs/VisitorsTab'),
  emailmarketing: () => import('./tabs/EmailMarketingTab'),
  newsletter: () => import('./tabs/NewsletterTab'),
  marketing: () => import('./tabs/MarketingTab'),
  promocodes: () => import('./tabs/PromoCodesTab'),
  freegift: () => import('./tabs/FreeGiftTab'),
  banner: () => import('./tabs/BannerTab'),
  adverts: () => import('./tabs/AdvertsTab'),
  featured: () => import('./tabs/FeaturedProductsTab'),
  qc: () => import('./tabs/QCDashboardTab'),
  labtests: () => import('./tabs/LabTestsTab'),
  tools: () => import('./tabs/ToolsTab'),
  settings: () => import('./tabs/SiteSettingsTab'),
};

const prefetchedTabs = new Set<string>();

/** Warm a lazy tab chunk (hover/focus intent or idle). Fire-and-forget. */
function prefetchTab(id: string) {
  if (prefetchedTabs.has(id)) return;
  const load = TAB_PREFETCHERS[id];
  if (!load) return;
  prefetchedTabs.add(id);
  load().catch(() => {
    // Prefetch is best-effort — let the click-time lazy() retry on failure.
    prefetchedTabs.delete(id);
  });
}

const AIAssistantTab = lazy(() => import('./tabs/AIAssistantTab'));
const AIGraphicsTab = lazy(() => import('./tabs/AIGraphicsTab'));
const ShopifyTab = lazy(() => import('./tabs/ShopifyTab'));
const SemrushTab = lazy(() => import('./tabs/SemrushTab'));
const SEOOpportunitiesTab = lazy(() => import('./tabs/SEOOpportunitiesTab'));
const BacklinkOutreachTab = lazy(() => import('./tabs/BacklinkOutreachTab'));
const BacklinkChangesTab = lazy(() => import('./tabs/BacklinkChangesTab'));
const GoogleAdsTab = lazy(() => import('./tabs/GoogleAdsTab'));
const AdsInsightsTab = lazy(() => import('./tabs/AdsInsightsTab'));
const CompoundQueriesTab = lazy(() => import('./tabs/CompoundQueriesTab'));
const CompoundNegativesAuditTab = lazy(() => import('./tabs/CompoundNegativesAuditTab'));
const InternalLinksTab = lazy(() => import('./tabs/InternalLinksTab'));
const WebVitalsTab = lazy(() => import('./tabs/WebVitalsTab'));
const CacheRecacheTab = lazy(() => import('./tabs/CacheRecacheTab'));
const UrlMonitorTab = lazy(() => import('./tabs/UrlMonitorTab'));
const RoyalMailTab = lazy(() => import('./tabs/RoyalMailTab'));
const WebhookTestTab = lazy(() => import('./tabs/WebhookTestTab'));
const WallidPreviewTab = lazy(() => import('./tabs/WallidPreviewTab'));
const WallidBadgesTab = lazy(() => import('./tabs/WallidBadgesTab'));
const WallidBanksTab = lazy(() => import('./tabs/WallidBanksTab'));
const WatchdogTab = lazy(() => import('./tabs/WatchdogTab'));
const HealthMonitorTab = lazy(() => import('./tabs/HealthMonitorTab'));
const ResearchIncidentsTab = lazy(() => import('./tabs/ResearchIncidentsTab'));
const LiveActivityTab = lazy(() => import('./tabs/LiveActivityTab'));
const ToastAuditTab = lazy(() => import('./tabs/ToastAuditTab'));
const BlankWatchdogTab = lazy(() => import('./tabs/BlankWatchdogTab'));
const InfraHealthTab = lazy(() => import('./tabs/InfraHealthTab'));
const PurgeIncidentsTab = lazy(() => import('./tabs/PurgeIncidentsTab'));
const SwTelemetryDebugTab = lazy(() => import('./tabs/SwTelemetryDebugTab'));
const MonitorLogTab = lazy(() => import('./tabs/MonitorLogTab'));
const StaleAssetsTab = lazy(() => import('./tabs/StaleAssetsTab'));
const SentryIssuesTab = lazy(() => import('./tabs/SentryIssuesTab'));
const PublishStatusTab = lazy(() => import('./tabs/PublishStatusTab'));
const AuditReportTab = lazy(() => import('./tabs/AuditReportTab'));
const EmergencyPurgeTab = lazy(() => import('./tabs/EmergencyPurgeTab'));
const CloudflareStatusTab = lazy(() => import('./tabs/CloudflareStatusTab'));
const TagGatewayTab = lazy(() => import('./tabs/TagGatewayTab'));
const CloudflareAnalyticsTab = lazy(() => import('./tabs/CloudflareAnalyticsTab'));
const CloudflareVsAnalyticsTab = lazy(() => import('./tabs/CloudflareVsAnalyticsTab'));

type Tab = 'dashboard' | 'ai' | 'aigraphics' | 'inventory' | 'orders' | 'revenue' | 'customers' | 'marketing' | 'database' | 'invoices' | 'orderinvoices' | 'banner' | 'settings' | 'tools' | 'themes' | 'backup' | 'firestorebackups' | 'backupauditlog' | 'adverts' | 'policies' | 'landing' | 'compliance' | 'auditlog' | 'authevents' | 'visitors' | 'liveactivity' | 'toastaudit' | 'privacyrequests' | 'cartevents' | 'mailhealth' | 'emailmarketing' | 'emailbranding' | 'emailpreview' | 'emailqueue' | 'ipwhitelist' | 'featured' | 'seo' | 'qc' | 'labtests' | 'sitemap' | 'sitemapaudit' | 'promocodes' | 'freegift' | 'reviews' | 'diagnostics' | 'prerenderstatus' | 'cacherecache' | 'gscmonitor' | 'marketingcoverage' | 'urlmonitor' | 'merchantfeed' | 'merchantfeededitor' | 'bingfeed' | 'indexnow' | 'reindexhook' | 'securityaudit' | 'edgemonitor' | 'securityevents' | 'fena' | 'payments' | 'brokkrpay' | 'paymenttriage' | 'shopify' | 'semrush' | 'seoopportunities' | 'backlinkoutreach' | 'backlinkchanges' | 'googleads' | 'adsinsights' | 'compoundqueries' | 'compoundnegativesaudit' | 'internallinks' | 'webvitals' | 'royalmail' | 'webhooktest' | 'wallidpreview' | 'wallidbadges' | 'wallidbanks' | 'watchdog' | 'blankwatchdog' | 'healthmonitor' | 'infrahealth' | 'researchincidents' | 'purgeincidents' | 'swtelemetrydebug' | 'monitorlog' | 'staleassets' | 'sentryissues' | 'publishstatus' | 'auditreport' | 'emergencypurge' | 'cloudflarestatus' | 'taggateway' | 'newsletter' | 'cloudflareanalytics' | 'cfvsanalytics' | 'adsdomains';



// IP whitelist enforcement now lives in src/lib/admin-ip-gate.functions.ts
// (a TanStack server function running in the Cloudflare Worker). The Worker
// reads cf-connecting-ip from the request — the client cannot forge it from
// JS, and the server fails closed if the whitelist is enabled but unreadable.


// Per-tab error boundary — crashes one tab without killing the whole Admin.
// Also reports the failure to /api/public/admin-errors so we can see the
// exact failing field (e.g. `A.expiryDate.toDate is not a function`) in
// server-function-logs + Firestore `admin_errors`.
function reportAdminError(payload: Record<string, unknown>) {
  try {
    const body = JSON.stringify(payload);
    const url = '/api/public/admin-errors';
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(url, blob)) return;
    }
    void fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* never throw from error reporter */ }
}

class TabErrorBoundary extends Component<{ children: ReactNode; tabName?: string }, { hasError: boolean; error?: Error; info?: string }> {
  state = { hasError: false, error: undefined as Error | undefined, info: undefined as string | undefined };
  static getDerivedStateFromError(e: Error) { return { hasError: true, error: e }; }
  componentDidCatch(error: Error, info: { componentStack?: string }) {
    const msg = error?.message || String(error);
    // Heuristic: pull `something.field is not a function` or `Cannot read properties of undefined (reading 'field')`
    const field =
      /([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\s+is not a function/.exec(msg)?.[0] ??
      /reading '([^']+)'/.exec(msg)?.[1] ??
      undefined;
    this.setState({ info: info?.componentStack });
    reportAdminError({
      tab: this.props.tabName,
      message: msg,
      stack: error?.stack,
      componentStack: info?.componentStack,
      field,
      url: typeof location !== 'undefined' ? location.href : undefined,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
      buildId: (typeof window !== 'undefined' && (window as unknown as { __BUILD_ID__?: string }).__BUILD_ID__) || undefined,
    });
    // eslint-disable-next-line no-console
    console.error('[admin-tab-error]', this.props.tabName, msg, error?.stack);
  }
  render() {
    if (this.state.hasError) return (
      <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center px-6">
        <div className="w-14 h-14 rounded-full bg-red-500/10 flex items-center justify-center">
          <WifiOff className="w-7 h-7 text-red-400" />
        </div>
        <div>
          <p className="text-white font-semibold mb-1">This tab failed to load</p>
          <p className="text-[#3a5a82] text-xs font-mono break-all max-w-md">{this.state.error?.message}</p>
          {this.state.info && (
            <details className="mt-2 text-left max-w-md mx-auto">
              <summary className="text-[#3a5a82] text-[11px] cursor-pointer">Stack</summary>
              <pre className="mt-1 text-[10px] text-[#3a5a82] whitespace-pre-wrap break-all">{this.state.info}</pre>
            </details>
          )}
          <p className="text-[#3a5a82] text-[10px] mt-2">Reported to admin_errors</p>
        </div>
        <button onClick={() => this.setState({ hasError: false, error: undefined, info: undefined })} className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg transition-colors flex items-center gap-2">
          <RefreshCw className="w-4 h-4" /> Retry
        </button>
      </div>
    );
    return this.props.children;
  }
}


export default function AdminPage() {
  const navigate = useNavigate();
  // Admin gating lives in one shared hook (customers/{uid}.isAdmin).
  // redirectTo: null → keep the in-place "Access Denied" screen below.
  const { isAdmin: isFullAdmin, ordersOnly, loading: adminLoading, firestoreError } = useAdminGuard({
    redirectTo: null,
    onRedirect: (path) => navigate(path),
  });
  const authChecked = !adminLoading;
  // Packing staff get into the panel but only see the Orders tab.
  const isAdmin = isFullAdmin || ordersOnly;
  const ORDERS_ONLY_TABS = ['orders', 'customers'];

  const [unlockChecked, setUnlockChecked] = useState(false);
  const [ipChecked, setIpChecked] = useState(false);
  const [ipAllowed, setIpAllowed] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/admin/health') {
      return 'infrahealth';
    }
    if (typeof window !== 'undefined' && window.location.pathname === '/admin/publish-status') {
      return 'publishstatus';
    }
    if (typeof window !== 'undefined' && window.location.pathname === '/admin/audit-report') {
      return 'auditreport';
    }
    if (typeof window !== 'undefined' && window.location.pathname === '/admin/purge') {
      return 'emergencypurge';
    }
    if (typeof window !== 'undefined' && window.location.pathname === '/admin/newsletter') {
      return 'newsletter';
    }
    return 'dashboard';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isLargeScreen, setIsLargeScreen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);
  const [idleWarningSec, setIdleWarningSec] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recachePending, setRecachePending] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Warm the daily-driver tab chunks once the panel is idle — first clicks
  // then render instantly instead of waiting on the network.
  useEffect(() => {
    const warm = () =>
      ['orders', 'inventory', 'customers', 'visitors', 'emailmarketing', 'revenue'].forEach(prefetchTab);
    const ric = (window as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void })
      .requestIdleCallback;
    if (typeof ric === 'function') {
      ric(warm, { timeout: 5000 });
      return;
    }
    const t = window.setTimeout(warm, 2500);
    return () => window.clearTimeout(t);
  }, []);

  // ⌘K / Ctrl+K opens the command palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Track recache-pending flag (set elsewhere via window event 'admin:save')
  useEffect(() => {
    const read = () => {
      try { setRecachePending(localStorage.getItem('php_recache_pending') === '1'); } catch { /* noop */ }
    };
    read();
    const onSave = () => { try { localStorage.setItem('php_recache_pending', '1'); } catch { /* noop */ } read(); };
    const onStorage = (e: StorageEvent) => { if (e.key === 'php_recache_pending') read(); };
    window.addEventListener('admin:save', onSave);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('admin:save', onSave);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    const update = () => setIsLargeScreen(window.innerWidth >= 1024);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Noindex for SEO
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    meta.id = 'noindex-admin';
    document.head.appendChild(meta);
    return () => document.getElementById('noindex-admin')?.remove();
  }, []);

  // (admin gating handled by useAdminGuard above)



  // Listen for quick-action navigation events from DashboardTab
  useEffect(() => {
    const handler = (e: Event) => {
      const tab = (e as CustomEvent).detail as Tab;
      if (tab) {
        setActiveTab(tab);
        setIsMobileSidebarOpen(false); // Close sidebar on mobile after navigation
      }
    };
    window.addEventListener('admin:navigate', handler);
    return () => window.removeEventListener('admin:navigate', handler);
  }, []);

  // Mark recache as pending whenever any admin save fires
  useEffect(() => {
    const handler = () => localStorage.setItem('php_recache_pending', String(Date.now()));
    window.addEventListener('admin:save', handler);
    return () => window.removeEventListener('admin:save', handler);
  }, []);

  // Apply admin dark theme class to body — MUST be before any early returns
  useEffect(() => {
    document.body.classList.add('admin-dark');
    return () => {
      document.body.classList.remove('admin-dark');
    };
  }, []);

  // IP whitelist check — runs once after auth confirms admin. Enforcement
  // happens server-side (Worker reads cf-connecting-ip); the client only
  // renders the result. Fail closed on RPC errors.
  useEffect(() => {
    if (!authChecked || !isAdmin) return;
    checkAdminIpAllowed()
      .then((result) => {
        setIpAllowed(result.allowed);
        setIpChecked(true);
      })
      .catch(() => {
        setIpAllowed(false);
        setIpChecked(true);
      });
  }, [authChecked, isAdmin]);
  // Second unlock: bind the /admin-unlock gate to this sign-in session before
  // any tab loads, so the database (not just this screen) enforces it. The
  // grant is renewed while the panel stays open.
  useEffect(() => {
    if (!authChecked || !isAdmin) return;
    let alive = true;
    const run = () =>
      ensureAdminUnlock().then((state) => {
        if (!alive) return;
        if (state === 'unlock_required') {
          window.location.href = '/admin-unlock';
          return;
        }
        setUnlockChecked(true);
      });
    void run();
    const timer = window.setInterval(() => void run(), 30 * 60 * 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [authChecked, isAdmin]);
  // D: Admin idle auto-logout — 15 min idle, with 60s warning modal.
  useEffect(() => {
    if (!authChecked || !isAdmin) return;
    const IDLE_MS = 15 * 60 * 1000;
    const WARN_MS = 60 * 1000;

    const clearAll = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
      if (countdownRef.current) clearInterval(countdownRef.current);
    };

    const doLogout = async () => {
      clearAll();
      logSecurityEvent({ type: 'admin_idle_logout', route: '/admin', message: 'idle-15m' });
      try { await logoutUser(); } catch { /* ignore */ }
      navigate('/login');
    };

    const startCountdown = () => {
      setIdleWarningSec(WARN_MS / 1000);
      countdownRef.current = setInterval(() => {
        setIdleWarningSec(s => {
          if (s <= 1) { return 0; }
          return s - 1;
        });
      }, 1000);
    };

    const reset = () => {
      clearAll();
      setIdleWarningSec(0);
      warningTimerRef.current = setTimeout(() => {
        startCountdown();
        idleTimerRef.current = setTimeout(doLogout, WARN_MS);
      }, IDLE_MS - WARN_MS);
    };

    const events: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach(e => window.addEventListener(e, reset, { passive: true }));
    reset();

    return () => {
      clearAll();
      events.forEach(e => window.removeEventListener(e, reset));
    };
  }, [authChecked, isAdmin, navigate]);


  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#060f1e] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
          <p className="text-[#9cb8d9] text-sm">Verifying access...</p>
        </div>
      </div>
    );
  }

  if (firestoreError) {
    return (
      <div className="min-h-screen bg-[#060f1e] flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center p-8 bg-[#04101f] rounded-2xl border border-red-500/20 max-w-sm mx-4"
        >
          <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <WifiOff className="w-8 h-8 text-red-400" />
          </div>
          <h2 className="text-white text-xl font-bold mb-2">Database Unavailable</h2>
          <p className="text-[#9cb8d9] text-sm mb-2">
            Cannot connect to the database right now. This may be due to Firestore rules not being deployed or a temporary network issue.
          </p>
          <p className="text-[#3a5a82] text-xs mb-6">
            If this persists, deploy Firestore rules via Firebase Console → Firestore → Rules.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="w-full flex items-center justify-center gap-2 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-medium transition-colors mb-3"
          >
            <RefreshCw className="w-4 h-4" />
            Retry Connection
          </button>
          <button
            onClick={() => navigate('/')}
            className="w-full py-2.5 bg-[#0f2640] hover:bg-[#1a3a5c] text-white rounded-xl text-sm font-medium transition-colors"
          >
            Return Home
          </button>
        </motion.div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#060f1e] flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center p-8 bg-[#04101f] rounded-2xl border border-red-500/20 max-w-sm mx-4"
        >
          <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <Shield className="w-8 h-8 text-red-400" />
          </div>
          <h2 className="text-white text-xl font-bold mb-2">Access Denied</h2>
          <p className="text-[#9cb8d9] text-sm mb-6">
            This area is restricted to admin accounts only.
            Your account role does not have the required permissions.
          </p>
          <button
            onClick={() => navigate('/')}
            className="w-full py-2.5 bg-[#0f2640] hover:bg-[#1a3a5c] text-white rounded-xl text-sm font-medium transition-colors"
          >
            Return Home
          </button>
        </motion.div>
      </div>
    );
  }

  // Show spinner while IP check runs
  if (!ipChecked || !unlockChecked) {
    return (
      <div className="min-h-screen bg-[#060f1e] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
          <p className="text-[#9cb8d9] text-sm">Verifying connection...</p>
        </div>
      </div>
    );
  }

  if (!ipAllowed) {
    return (
      <div className="min-h-screen bg-[#060f1e] flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center p-8 bg-[#04101f] rounded-2xl border border-orange-500/20 max-w-sm mx-4"
        >
          <div className="w-16 h-16 bg-orange-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <Shield className="w-8 h-8 text-orange-400" />
          </div>
          <h2 className="text-white text-xl font-bold mb-2">IP Not Authorised</h2>
          <p className="text-[#9cb8d9] text-sm mb-2">
            Your current IP address is not on the admin access whitelist.
          </p>
          <p className="text-[#3a5a82] text-xs mb-6">
            If you need access, ask an admin to add your IP in Admin → IP Whitelist.
          </p>
          <button
            onClick={() => navigate('/')}
            className="w-full py-2.5 bg-[#0f2640] hover:bg-[#1a3a5c] text-white rounded-xl text-sm font-medium transition-colors"
          >
            Return Home
          </button>
        </motion.div>
      </div>
    );
  }

  const renderTab = () => {
    const tab = (() => {
      if (ordersOnly) return activeTab === 'customers' ? <CustomersTab readOnly canToggleVip /> : <OrdersTab />;
      switch (activeTab) {

        case 'dashboard': return <DashboardTab />;
        case 'ai': return <AIAssistantTab />;
        case 'aigraphics': return <AIGraphicsTab />;
        case 'inventory': return <InventoryTab />;
        case 'orders': return <OrdersTab />;
        case 'revenue': return <RevenueTab />;
        case 'customers': return <CustomersTab />;
        case 'invoices': return <InvoicesTab />;
        case 'orderinvoices': return <OrderInvoicesTab />;
        case 'banner': return <BannerTab />;
        case 'settings': return <SiteSettingsTab />;
        case 'tools': return <ToolsTab />;
        case 'themes': return <ThemesTab />;
        case 'marketing': return <MarketingTab />;
        case 'database': return <DatabaseTab />;
        case 'backup': return <BackupTab />;
        case 'firestorebackups': return <FirestoreBackupsTab />;
        case 'backupauditlog': return <BackupAuditLogTab />;
        case 'adverts': return <AdvertsTab />;
        case 'policies': return <PoliciesTab />;
        case 'landing': return <LandingPageTab />;
        case 'adsdomains': return <AdsDomainsTab />;
        case 'compliance': return <ComplianceTab />;
        case 'auditlog': return <AuditLogTab />;
        case 'authevents': return <AuthEventsTab />;
        case 'visitors': return <VisitorsTab />;
        case 'liveactivity': return <LiveActivityTab />;
        case 'toastaudit': return <ToastAuditTab />;
        case 'privacyrequests': return <PrivacyRequestsTab />;
        case 'cartevents': return <CartEventsTab />;
        case 'mailhealth': return <MailHealthTab />;
        case 'fena': return <FenaTab />;
        case 'payments': return <PaymentsTab />;
        case 'brokkrpay': return <BrokkrPayTab />;
        case 'paymenttriage': return <PaymentTriageTab />;

        case 'emailmarketing': return <EmailMarketingTab />;
        case 'emailbranding': return <EmailBrandingTab />;

        case 'emailpreview': return <EmailPreviewTab />;
        case 'emailqueue': return <EmailQueueTab />;
        case 'ipwhitelist': return <IpWhitelistTab />;
        case 'featured': return <FeaturedProductsTab />;
        case 'seo': return <SEOTab />;
        case 'sitemap': return <SitemapTab />;
        case 'sitemapaudit': return <SitemapAuditTab />;
        case 'qc': return <QCDashboardTab />;
        case 'labtests': return <LabTestsTab />;
        case 'promocodes': return <PromoCodesTab />;
        case 'freegift': return <FreeGiftTab />;
        case 'reviews': return <ReviewsTab />;
        case 'diagnostics': return <DiagnosticsTab />;
        case 'prerenderstatus': return <PrerenderStatusTab />;
        case 'cacherecache': return <CacheRecacheTab />;
        case 'gscmonitor': return <GSCMonitorTab />;
        case 'marketingcoverage': return <MarketingCoverageTab />;
        case 'urlmonitor': return <UrlMonitorTab />;
        case 'merchantfeed': return <MerchantFeedTab />;
        case 'merchantfeededitor': return <MerchantFeedEditorTab />;
        case 'bingfeed': return <BingFeedTab />;
        case 'indexnow': return <IndexNowTab />;
        case 'reindexhook': return <ReindexHookTab />;
        case 'securityaudit': return <SecurityAuditTab />;
        case 'edgemonitor': return <EdgeMonitorTab />;
        case 'securityevents': return <SecurityEventsTab />;
        case 'shopify': return <ShopifyTab />;
        case 'semrush': return <SemrushTab />;
        case 'seoopportunities': return <SEOOpportunitiesTab />;
        case 'backlinkoutreach': return <BacklinkOutreachTab />;
        case 'backlinkchanges': return <BacklinkChangesTab />;
        case 'googleads': return <GoogleAdsTab />;
        case 'adsinsights': return <AdsInsightsTab />;
        case 'compoundqueries': return <CompoundQueriesTab />;
        case 'compoundnegativesaudit': return <CompoundNegativesAuditTab />;
        case 'internallinks': return <InternalLinksTab />;
        case 'webvitals': return <WebVitalsTab />;
        case 'royalmail': return <RoyalMailTab />;
        case 'webhooktest': return <WebhookTestTab />;
        case 'wallidpreview': return <WallidPreviewTab />;
        case 'wallidbadges': return <WallidBadgesTab />;
       case 'wallidbanks': return <WallidBanksTab />;
       case 'watchdog': return <WatchdogTab />;
       case 'blankwatchdog': return <BlankWatchdogTab />;
        case 'healthmonitor': return <HealthMonitorTab />;
        case 'infrahealth': return <InfraHealthTab />;
        case 'researchincidents': return <ResearchIncidentsTab />;
        case 'purgeincidents': return <PurgeIncidentsTab />;
        case 'swtelemetrydebug': return <SwTelemetryDebugTab />;
        case 'monitorlog': return <MonitorLogTab />;
        case 'staleassets': return <StaleAssetsTab />;
        case 'sentryissues': return <SentryIssuesTab />;
        case 'publishstatus': return <PublishStatusTab />;
        case 'auditreport': return <AuditReportTab />;
        case 'emergencypurge': return <EmergencyPurgeTab />;
        case 'cloudflarestatus': return <CloudflareStatusTab />;
        case 'taggateway': return <TagGatewayTab />;
        case 'newsletter': return <NewsletterTab />;
        case 'cloudflareanalytics': return <CloudflareAnalyticsTab />;
        case 'cfvsanalytics': return <CloudflareVsAnalyticsTab />;
        default: return <DashboardTab />;
      }
    })();
    return (
      <TabErrorBoundary key={activeTab} tabName={activeTab}>
        <Suspense
          fallback={
            <div className="flex items-center justify-center gap-2 py-16 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Loading tab…</span>
            </div>
          }
        >
          {tab}
        </Suspense>
      </TabErrorBoundary>
    );
  };

  const sidebarWidth = sidebarCollapsed ? 68 : 256;

  // Tab label lookup for header breadcrumb
  const TAB_LABELS: Record<string, string> = {
    dashboard: 'Dashboard', ai: 'AI Assistant', aigraphics: 'AI Graphics', inventory: 'Inventory', featured: 'Featured',
    qc: 'QC Dashboard', labtests: 'Lab Tests', orders: 'Orders', revenue: 'Revenue', customers: 'Customers',
    compliance: 'Compliance', auditlog: 'Audit Log', authevents: 'Auth Events', visitors: 'Visitors', liveactivity: 'Live Activity', toastaudit: 'Toast Audit', cartevents: 'Cart Events', mailhealth: 'Mail Health', invoices: 'Invoices', orderinvoices: 'Invoices / Faktury', banner: 'Promo Banner',
    adverts: 'Adverts', landing: 'Landing Pages', policies: 'Policies',
    marketing: 'Marketing', emailmarketing: 'Email Campaigns', emailbranding: 'Email Branding', emailpreview: 'Email Preview', emailqueue: 'Email Queue & Delivery',
    seo: 'SEO Settings', sitemap: 'Sitemap Manager', settings: 'Site Settings',
    tools: 'Tools', themes: 'Themes', database: 'Database', backup: 'Backup', firestorebackups: 'Firestore Backups', backupauditlog: 'Backup Audit Log',
    ipwhitelist: 'IP Whitelist', promocodes: 'Promo Codes', freegift: 'Free Gift Promo', diagnostics: 'Diagnostics',
    prerenderstatus: 'Prerender Status', cacherecache: 'Cache & Recache', gscmonitor: 'GSC Monitor', marketingcoverage: 'Marketing Coverage', urlmonitor: 'URL Monitor', merchantfeed: 'Merchant Feed', merchantfeededitor: 'Merchant Feed Editor', bingfeed: 'Bing Shopping', indexnow: 'IndexNow', reindexhook: 'Fast Reindex (Compound)',
    securityaudit: 'Security Audit', fena: 'Fena Payments', payments: 'Payment Gateways', brokkrpay: 'BrokkrPay (Cards)', shopify: 'Shopify', semrush: 'Semrush', seoopportunities: 'SEO Opportunities', backlinkoutreach: 'Backlink Outreach', backlinkchanges: 'Backlink Changes', googleads: 'Google Ads Campaigns', adsinsights: 'Ads Insights', compoundqueries: '/compound Queries', compoundnegativesaudit: 'Compound Negatives Audit', internallinks: 'Internal Links', webvitals: 'Web Vitals',
    royalmail: 'Royal Mail Labels', webhooktest: 'Webhook Test', wallidpreview: 'Wallid Preview', wallidbadges: 'Wallid Badges', wallidbanks: 'Wallid Banks', watchdog: 'Watchdog', blankwatchdog: 'Blank-Page Watchdog', healthmonitor: 'Health Monitor', infrahealth: 'Infrastructure Health', researchincidents: 'Research Incidents', purgeincidents: 'Purge Incidents', swtelemetrydebug: 'SW Telemetry Debug', monitorlog: 'Monitor Log (HEAD/GET)', staleassets: 'Stale Asset 404s', sentryissues: 'Sentry Issues', publishstatus: 'Publish Status', auditreport: 'Audit Report', emergencypurge: 'Emergency Purge', cloudflarestatus: 'Cloudflare Status', taggateway: 'Google Tag Gateway (Ads)', newsletter: 'Newsletter', cloudflareanalytics: 'CF Analytics (Human Traffic)', cfvsanalytics: 'CF vs GA4/Plausible',
  };
  const activeLabel = ordersOnly ? (activeTab === 'customers' ? 'Customers' : 'Orders') : (TAB_LABELS[activeTab] ?? activeTab);

  // Command palette items: every tab + quick actions
  const paletteItems: CommandItem[] = [
    ...Object.entries(TAB_LABELS).filter(([id]) => !ordersOnly || ORDERS_ONLY_TABS.includes(id)).map(([id, label]) => ({
      id: `tab:${id}`,
      label,
      group: 'Navigate',
      keywords: id,
      action: () => setActiveTab(id as Tab),
    })),
    {
      id: 'action:recache',
      label: 'Cache & Recache',
      group: 'Actions',
      icon: Cloud,
      keywords: 'purge cloudflare prerender',
      action: () => setActiveTab('cacherecache'),
    },
    {
      id: 'action:clear-pending',
      label: 'Clear pending-publish flag',
      group: 'Actions',
      icon: RefreshCw,
      keywords: 'amber dot pending',
      action: () => { try { localStorage.removeItem('php_recache_pending'); } catch { /* noop */ } setRecachePending(false); },
    },
    {
      id: 'action:open-site',
      label: 'Open phlabs.co.uk in new tab',
      group: 'Actions',
      icon: ExternalLink,
      action: () => window.open('https://phlabs.co.uk', '_blank', 'noreferrer'),
    },
    {
      id: 'action:logout',
      label: 'Log out',
      group: 'Actions',
      icon: LogOut,
      action: () => { logoutUser().finally(() => navigate('/login')); },
    },
  ];

  return (
    <QueryClientProvider client={adminQueryClient}>
    <div
      id="admin-panel"
      className="min-h-screen flex overflow-x-hidden"
      style={{ background: 'radial-gradient(ellipse at 20% 0%, rgba(12,28,52,0.9) 0%, #040d1a 55%, #030b17 100%)' }}
    >
      {/* ── Desktop sidebar (fixed) ── */}
      <div
        className="hidden lg:flex flex-col fixed top-0 left-0 h-screen z-40"
        style={{ width: sidebarWidth, transition: 'width 0.22s cubic-bezier(0.4,0,0.2,1)' }}
      >
        <AdminSidebar
          activeTab={activeTab}
          setActiveTab={(tab) => setActiveTab(tab as Tab)}
          allowedTabs={ordersOnly ? ORDERS_ONLY_TABS : undefined}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
          onPrefetchTab={prefetchTab}
        />
      </div>

      {/* ── Mobile: backdrop ── */}
      <AnimatePresence>
        {isMobileSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="lg:hidden fixed inset-0 z-40 bg-black/75"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* ── Mobile: slide-in drawer ── */}
      <AnimatePresence>
        {isMobileSidebarOpen && (
          <motion.div
            initial={{ x: -280 }}
            animate={{ x: 0 }}
            exit={{ x: -280 }}
            transition={{ duration: 0.24, ease: [0.4, 0, 0.2, 1] }}
            className="lg:hidden fixed top-0 left-0 h-screen z-50 w-64 flex flex-col"
            style={{ borderRight: '1px solid rgba(255,255,255,0.08)' }}
          >
            <AdminSidebar
              activeTab={activeTab}
              setActiveTab={(tab) => setActiveTab(tab as Tab)}
              allowedTabs={ordersOnly ? ORDERS_ONLY_TABS : undefined}
              collapsed={false}
              setCollapsed={() => {}}
              isMobileOpen={isMobileSidebarOpen}
              onMobileClose={() => setIsMobileSidebarOpen(false)}
              onPrefetchTab={prefetchTab}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Main content area ── */}
      <div
        className="flex-1 flex flex-col min-h-screen min-w-0"
        style={{ marginLeft: isLargeScreen ? sidebarWidth : 0, transition: 'margin-left 0.22s cubic-bezier(0.4,0,0.2,1)' }}
      >
        {/* ── Mobile top bar ── */}
        <header
          className="lg:hidden sticky top-0 z-30 flex items-center gap-3 px-4 h-14 border-b shrink-0"
          style={{
            background: 'rgba(4,12,24,0.97)',
            borderColor: 'rgba(59,130,246,0.1)',
          }}
        >
          <button
            onClick={() => setIsMobileSidebarOpen(true)}
            aria-label="Open admin menu"
            aria-expanded={isMobileSidebarOpen}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white transition-all touch-manipulation shrink-0"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-400 to-blue-700 flex items-center justify-center shadow-[0_0_12px_rgba(59,130,246,0.4)] shrink-0">
              <Shield className="w-3.5 h-3.5 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-white text-[13px] font-bold leading-none">{activeLabel}</p>
              <p className="text-blue-400/50 text-[9px] font-semibold tracking-widest uppercase mt-0.5">Admin Console</p>
            </div>
          </div>

          {/* Recache pending dot — only when a save has set the flag */}
          {recachePending && (
            <div className="shrink-0 w-2 h-2 rounded-full bg-amber-400/80 shadow-[0_0_6px_rgba(251,191,36,0.6)]" title="Changes pending publish" />
          )}
        </header>

        {/* ── Desktop header bar ── */}
        <header
          className="hidden lg:flex items-center justify-between px-6 h-12 shrink-0 border-b"
          style={{
            background: 'rgba(4,12,24,0.7)',
            borderColor: 'rgba(59,130,246,0.07)',
          }}
        >
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-widest uppercase" style={{ color: 'rgba(59,130,246,0.4)' }}>
              Admin Console
            </span>
            <span style={{ color: 'rgba(59,130,246,0.2)' }}>/</span>
            <span className="text-[13px] font-semibold text-white/80">{activeLabel}</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2 px-2.5 py-1 rounded-md text-[11px] text-[#9cb8d9] hover:text-white transition-colors border border-white/10 hover:border-blue-400/40 bg-white/[0.02]"
              title="Open command palette"
            >
              <CmdIcon className="w-3 h-3" />
              <span>Quick jump</span>
              <kbd className="font-mono text-[10px] text-[#3a5a82] border border-white/10 rounded px-1">⌘K</kbd>
            </button>
            {recachePending && (
              <span className="flex items-center gap-1.5 text-[10px] text-amber-300/90" title="Changes pending publish">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400/80 shadow-[0_0_6px_rgba(251,191,36,0.6)]" />
                pending
              </span>
            )}
            <a
              href="/"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-[11px] text-[#3a5a82] hover:text-[#9cb8d9] transition-colors"
            >
              <Shield className="w-3 h-3" />
              <span>phlabs.co.uk</span>
            </a>
          </div>
        </header>

        {/* ── Cloudflare Dev Mode warning (3h auto-expiry → blank page risk) ── */}
        <DevModeBanner />
        <AdminSpaFallbackBanner />


        {/* ── Tab content ── */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden" style={{ isolation: 'auto' }}>

          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.4, 0, 0.2, 1] }}
            className="min-h-full p-4 sm:p-6"
          >
            {renderTab()}
          </motion.div>
        </main>
      </div>
      {/* D: Idle warning modal */}
      {idleWarningSec > 0 && (
        <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center px-4">
          <div className="max-w-sm w-full bg-[#04101f] border border-amber-500/40 rounded-2xl p-6 text-center">
            <div className="w-14 h-14 rounded-full bg-amber-500/15 flex items-center justify-center mx-auto mb-4">
              <Clock className="w-7 h-7 text-amber-400" />
            </div>
            <h3 className="text-white font-bold text-lg mb-2">Still there?</h3>
            <p className="text-[#9cb8d9] text-sm mb-1">
              You'll be signed out for inactivity in
            </p>
            <p className="text-amber-300 text-3xl font-bold tabular-nums mb-5">{idleWarningSec}s</p>
            <button
              onClick={() => {
                // Any click resets the timer (event listener handles it)
                setIdleWarningSec(0);
              }}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-semibold transition-colors"
            >
              Stay signed in
            </button>
          </div>
        </div>
      )}

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} />
    </div>
    </QueryClientProvider>
  );
}
