import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Mail, Phone, MapPin, Clock, Send, CheckCircle2, Loader2, Building2, ArrowRight, MessageSquare } from 'lucide-react';
import { db, doc, getDoc, addDoc, collection, Timestamp } from '@/lib/firebase';
import { useSEO } from '@/hooks/useSEO';
import { sendPublicMail } from '@/lib/sendPublicMail';
import {
  WhatsAppIcon, FacebookIcon, InstagramIcon, TwitterXIcon, YoutubeIcon, LinkedInIcon
} from '@/components/SocialIcons';

// Bounded await: resolves to `fallback` if `p` doesn't settle within `ms`.
// Firestore WebChannel can hang for tens of seconds on some networks/browsers —
// it must never block user-facing flows (see the submit handler below).
function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

const PERSIST_TIMEOUT_MS = 4_000;

interface SiteSettings {
  whatsappNumber?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  twitterUrl?: string;
  youtubeUrl?: string;
  linkedinUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactAddress?: string;
  contactHours?: string;
  contactHeading?: string;
  contactSubheading?: string;
  companyRegNumber?: string;
  companyAddress?: string;
}

/* ── Scroll fade ── */
function useScrollFade() {
  const ref = useRef<HTMLDivElement>(null);
  // Default visible: prevents content getting stuck at opacity:0 on mobile
  // when the IntersectionObserver doesn't fire (throttling, prerender, etc.).
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setVisible(true); obs.disconnect(); } },
      { threshold: 0, rootMargin: '0px 0px 120px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return { ref, visible };
}

function FadeIn({ children, delay = 0, direction = 'up', className = '' }: {
  children: React.ReactNode; delay?: number; direction?: 'up' | 'left' | 'right' | 'none'; className?: string;
}) {
  const { ref, visible } = useScrollFade();
  const t = { up: 'translateY(20px)', left: 'translateX(-16px)', right: 'translateX(16px)', none: 'none' };
  return (
    <div ref={ref} className={className} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? 'none' : t[direction],
      transition: `opacity 0.45s ease ${delay}ms, transform 0.45s cubic-bezier(0.22,1,0.36,1) ${delay}ms`,
    }}>{children}</div>
  );
}

export default function Contact() {
  const [settings, setSettings] = useState<SiteSettings>({});
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [qualified, setQualified] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useSEO('contact', {
    title: 'Contact Us | PH Labs UK',
    metaDescription: 'Contact PH Labs for HPLC-verified research peptides. UK-based support for laboratory research orders, bulk queries, and technical questions.',
    canonical: 'https://phlabs.co.uk/contact',
  });

  useEffect(() => {
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      name: 'PH Labs',
      url: 'https://phlabs.co.uk',
      telephone: '+447826549934',
      email: 'info@phlabs.co.uk',
      address: { '@type': 'PostalAddress', addressCountry: 'GB', addressRegion: 'England' },
      areaServed: { '@type': 'Country', name: 'United Kingdom' },
      openingHoursSpecification: {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday','Tuesday','Wednesday','Thursday','Friday'],
        opens: '09:00', closes: '17:00'
      }
    };
    const el = document.createElement('script');
    el.type = 'application/ld+json';
    el.id = 'contact-schema';
    el.textContent = JSON.stringify(schema);
    document.getElementById('contact-schema')?.remove();
    document.head.appendChild(el);
    return () => {
      document.getElementById('contact-schema')?.remove();
      document.title = 'PH Labs UK | HPLC-Tested Research Peptides';
      const d2 = document.querySelector('meta[name="description"]');
      if (d2) d2.setAttribute('content', 'Premium research compounds with HPLC-verified purity. For laboratory research use only. Fast UK shipping.');
      const c2 = document.querySelector('link[rel="canonical"]');
      if (c2) c2.setAttribute('href', 'https://phlabs.co.uk/');
    };
  }, []);

  useEffect(() => {
    getDoc(doc(db, 'settings', 'siteSettings')).then(snap => {
      if (snap.exists()) setSettings(snap.data() as SiteSettings);
    }).catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Trim + length/format validation to prevent oversized payloads and
    // abuse of the Firebase Trigger Email extension.
    const name = form.name.trim();
    const email = form.email.trim();
    const subject = form.subject.trim();
    const message = form.message.trim();
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!name || !email || !message) {
      setError('Please fill in all required fields.');
      return;
    }
    if (!qualified) {
      setError('Please confirm you are enquiring for research use only.');
      return;
    }
    if (name.length > 100) { setError('Name must be 100 characters or fewer.'); return; }
    if (email.length > 254 || !emailRe.test(email)) { setError('Please enter a valid email address.'); return; }
    if (subject.length > 200) { setError('Subject must be 200 characters or fewer.'); return; }
    if (message.length > 4000) { setError('Message must be 4000 characters or fewer.'); return; }
    setSending(true);
    setError('');

    try {
      const toAddress = settings.contactEmail || 'info@phlabs.co.uk';

      // 1) Persist the enquiry to a contactMessages collection (durable record).
      const enquiryPayload = {
        name,
        email,
        subject: subject || 'Contact Form Enquiry',
        message,
        createdAt: Timestamp.now(),
        status: 'new' as const,
      };
      // 1b) Persist runs fire-and-forget with a hard bound — Firestore
      //     (WebChannel/long-polling) can hang in some browsers/networks and
      //     must never delay or block the admin notification below.
      const persisted = withTimeout(
        addDoc(collection(db, 'contactMessages'), enquiryPayload)
          .then(() => true)
          .catch((persistErr) => {
            console.error('[Contact] contactMessages write failed:', persistErr);
            return false;
          }),
        PERSIST_TIMEOUT_MS,
        false,
      );

      // 2) Send the admin notification via the secured server endpoint
      //    (replaces the previous direct Firestore `mail` write). This is the
      //    critical path and runs in parallel with the enquiry persist.
      const mailedOk = await sendPublicMail({
        template: 'contact',
        name,
        email,
        subject: subject || undefined,
        message,
      });
      const savedEnquiry = await persisted;

      if (mailedOk || savedEnquiry) {
        setSent(true);
      } else {
        setError(
          `We couldn't deliver your message right now. Please email us directly at ${toAddress}.`
        );
      }
    } catch (err) {
      console.error('[Contact] submit error:', err);
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(`Something went wrong: ${msg}. Please email us directly.`);
    } finally {
      setSending(false);
    }
  };

  const contactCards = [
    settings.contactEmail && {
      icon: <Mail className="w-5 h-5" />,
      label: 'Email Us',
      value: settings.contactEmail,
      href: `mailto:${settings.contactEmail}`,
      gradient: 'from-blue-600/20 to-blue-800/5',
      border: 'border-blue-500/25',
      iconBg: 'bg-blue-600/20',
      iconColor: 'text-blue-400',
      hoverGlow: 'hover:shadow-[0_8px_32px_rgba(37,99,235,0.2)]',
    },
    settings.contactPhone && {
      icon: <Phone className="w-5 h-5" />,
      label: 'Call Us',
      value: settings.contactPhone,
      href: `tel:${settings.contactPhone}`,
      gradient: 'from-violet-600/20 to-violet-800/5',
      border: 'border-violet-500/25',
      iconBg: 'bg-violet-600/20',
      iconColor: 'text-violet-400',
      hoverGlow: 'hover:shadow-[0_8px_32px_rgba(124,58,237,0.2)]',
    },
    settings.whatsappNumber && {
      icon: <WhatsAppIcon className="w-5 h-5" />,
      label: 'WhatsApp',
      value: `+${settings.whatsappNumber}`,
      href: `https://wa.me/${settings.whatsappNumber}`,
      gradient: 'from-green-600/20 to-green-800/5',
      border: 'border-green-500/25',
      iconBg: 'bg-green-600/20',
      iconColor: 'text-green-400',
      hoverGlow: 'hover:shadow-[0_8px_32px_rgba(34,197,94,0.2)]',
    },
    settings.contactAddress && {
      icon: <MapPin className="w-5 h-5" />,
      label: 'Location',
      value: settings.contactAddress,
      href: undefined,
      gradient: 'from-amber-600/20 to-amber-800/5',
      border: 'border-amber-500/25',
      iconBg: 'bg-amber-600/20',
      iconColor: 'text-amber-400',
      hoverGlow: 'hover:shadow-[0_8px_32px_rgba(245,158,11,0.2)]',
    },
    settings.contactHours && {
      icon: <Clock className="w-5 h-5" />,
      label: 'Hours',
      value: settings.contactHours,
      href: undefined,
      gradient: 'from-cyan-600/20 to-cyan-800/5',
      border: 'border-cyan-500/25',
      iconBg: 'bg-cyan-600/20',
      iconColor: 'text-cyan-400',
      hoverGlow: 'hover:shadow-[0_8px_32px_rgba(6,182,212,0.2)]',
    },
    (settings.companyRegNumber || settings.companyAddress) && {
      icon: <Building2 className="w-5 h-5" />,
      label: 'Registered Company',
      value: [settings.companyRegNumber ? `Reg. No. ${settings.companyRegNumber}` : '', settings.companyAddress || ''].filter(Boolean).join(' · '),
      href: undefined,
      gradient: 'from-slate-600/20 to-slate-800/5',
      border: 'border-slate-500/25',
      iconBg: 'bg-slate-600/20',
      iconColor: 'text-slate-400',
      hoverGlow: 'hover:shadow-[0_8px_32px_rgba(100,116,139,0.2)]',
    },
  ].filter(Boolean) as {
    icon: React.ReactNode; label: string; value: string;
    href?: string; gradient: string; border: string;
    iconBg: string; iconColor: string; hoverGlow: string;
  }[];

  const displayCards = contactCards.length === 0 ? [{
    icon: <Mail className="w-5 h-5" />, label: 'Email Us',
    value: 'info@phlabs.co.uk', href: 'mailto:info@phlabs.co.uk',
    gradient: 'from-blue-600/20 to-blue-800/5', border: 'border-blue-500/25',
    iconBg: 'bg-blue-600/20', iconColor: 'text-blue-400',
    hoverGlow: 'hover:shadow-[0_8px_32px_rgba(37,99,235,0.2)]',
  }] : contactCards;

  const socialLinks = [
    settings.facebookUrl    && { href: settings.facebookUrl,  icon: <FacebookIcon  className="w-4 h-4" />, label: 'Facebook',  color: 'bg-[#1877F2]/10 border-[#1877F2]/30 text-[var(--sf-info,#1877F2)] hover:bg-[#1877F2]/20' },
    settings.instagramUrl   && { href: settings.instagramUrl, icon: <InstagramIcon className="w-4 h-4" />, label: 'Instagram', color: 'bg-pink-600/10 border-pink-500/30 text-pink-400 hover:bg-pink-600/20' },
    settings.twitterUrl     && { href: settings.twitterUrl,   icon: <TwitterXIcon  className="w-4 h-4" />, label: 'X / Twitter', color: 'bg-white/5 border-white/20 text-white hover:bg-white/10' },
    settings.youtubeUrl     && { href: settings.youtubeUrl,   icon: <YoutubeIcon   className="w-4 h-4" />, label: 'YouTube',   color: 'bg-red-600/10 border-red-500/30 text-red-400 hover:bg-red-600/20' },
    settings.linkedinUrl    && { href: settings.linkedinUrl,  icon: <LinkedInIcon  className="w-4 h-4" />, label: 'LinkedIn',  color: 'bg-[#0A66C2]/10 border-[#0A66C2]/30 text-[var(--sf-info,#0A66C2)] hover:bg-[#0A66C2]/20' },
  ].filter(Boolean) as { href: string; icon: React.ReactNode; label: string; color: string }[];

  return (
    <div className="min-h-screen bg-[var(--sf-bg,#060f1e)] text-white overflow-x-hidden">

      {/* ── Ambient background ── */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden -z-0">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[900px] h-[500px] rounded-full"
          style={{ background: 'radial-gradient(ellipse, rgba(37,99,235,0.08) 0%, transparent 70%)', opacity: 0 }} />
        <div className="absolute top-1/3 -left-40 w-96 h-96 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(37,99,235,0.06) 0%, transparent 70%)', opacity: 0 }} />
        <div className="absolute bottom-1/4 -right-32 w-96 h-96 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(124,58,237,0.06) 0%, transparent 70%)', opacity: 0 }} />
      </div>

      {/* ── HERO ── */}
      <div className="page-hero relative overflow-hidden hero-scanline" style={{ background: 'var(--sf-bg, linear-gradient(180deg, #061020 0%, #060f1e 100%))' }}>
        <div className="absolute inset-0 pointer-events-none opacity-[0.025]"
          style={{ backgroundImage: 'var(--sf-primary-fill, linear-gradient(rgba(96,165,250,1) 1px, transparent 1px), linear-gradient(90deg, rgba(96,165,250,1) 1px, transparent 1px))', backgroundSize: '60px 60px' }} />
        <div className="hero-top-shimmer pointer-events-none" />

        <div className="max-w-6xl mx-auto px-6 lg:px-10 py-20 md:py-28 relative z-10">
          <motion.div
            initial={{ opacity: 1, y: 0 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="max-w-2xl"
          >
            {/* Eyebrow */}
            <div className="flex items-center gap-3 mb-5">
              <div className="h-px w-10 bg-blue-400/60" />
              <span className="text-blue-400 text-xs font-bold uppercase tracking-[0.25em]">Get in Touch</span>
            </div>

            <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.1] mb-5">
              <span className="text-[var(--sf-text,#f0f6ff)]">Premium Research</span>
              <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-cyan-300">Supplies — Talk to the Team</span>
            </h1>

            <p className="text-[var(--sf-text2,#8aabcf)] text-lg leading-relaxed">
              {settings.contactSubheading || 'Documentation and batch reports for qualified researchers and UK laboratories. Our team typically replies within one business day.'}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="https://wa.me/447826549934"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-emerald-200 text-xs uppercase tracking-[0.25em] hover:bg-emerald-500/20 transition-colors"
              >
                WhatsApp +44 7826 549934
              </a>
              <a
                href="https://t.me/+447826549934"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-sky-400/40 bg-sky-500/10 px-4 py-2 text-sky-200 text-xs uppercase tracking-[0.25em] hover:bg-sky-500/20 transition-colors"
              >
                Telegram +44 7826 549934
              </a>
            </div>
          </motion.div>
        </div>
      </div>

      {/* ── Main grid ── */}
      <div className="max-w-6xl mx-auto px-6 lg:px-10 py-16 md:py-24 relative z-10">
        <div className="grid lg:grid-cols-5 gap-10 xl:gap-16">

          {/* LEFT COLUMN — contact info */}
          <div className="lg:col-span-2 space-y-5">

            <FadeIn direction="left">
              <div>
                <h2 className="text-xl font-bold text-[var(--sf-text,#f0f6ff)] mb-1">Contact Information</h2>
                <p className="text-[var(--sf-text2,#9cb8d9)] text-sm">Find the best way to reach us below.</p>
              </div>
            </FadeIn>

            {/* Contact cards */}
            <div className="space-y-3">
              {displayCards.map((card, i) => (
                <FadeIn key={card.label} delay={i * 60} direction="left">
                  {card.href ? (
                    <a
                      href={card.href}
                      target={card.href.startsWith('http') ? '_blank' : undefined}
                      rel="noopener noreferrer"
                      className={`group flex items-center gap-4 p-4 rounded-2xl bg-gradient-to-br ${card.gradient} border ${card.border} ${card.hoverGlow} hover:-translate-y-0.5 transition-all duration-300 cursor-pointer`}
                    >
                      <div className={`w-11 h-11 rounded-xl ${card.iconBg} flex items-center justify-center shrink-0 ${card.iconColor}`}>
                        {card.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[var(--sf-text2,#9cb8d9)] text-xs font-semibold uppercase tracking-wider mb-0.5">{card.label}</p>
                        <p className="text-[var(--sf-text,#f0f6ff)] text-sm font-medium truncate group-hover:text-white transition-colors">{card.value}</p>
                      </div>
                      <ArrowRight className={`w-4 h-4 ${card.iconColor} opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all duration-200 shrink-0`} />
                    </a>
                  ) : (
                    <div className={`flex items-center gap-4 p-4 rounded-2xl bg-gradient-to-br ${card.gradient} border ${card.border}`}>
                      <div className={`w-11 h-11 rounded-xl ${card.iconBg} flex items-center justify-center shrink-0 ${card.iconColor}`}>
                        {card.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[var(--sf-text2,#9cb8d9)] text-xs font-semibold uppercase tracking-wider mb-0.5">{card.label}</p>
                        <p className="text-[var(--sf-text,#f0f6ff)] text-sm font-medium">{card.value}</p>
                      </div>
                    </div>
                  )}
                </FadeIn>
              ))}
            </div>

            {/* Social links */}
            {socialLinks.length > 0 && (
              <FadeIn delay={360}>
                <div className="pt-2">
                  <p className="text-[var(--sf-subtle,#3a5a82)] text-xs font-semibold uppercase tracking-widest mb-3">Follow Us</p>
                  <div className="flex flex-wrap gap-2">
                    {socialLinks.map(s => (
                      <a
                        key={s.label}
                        href={s.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={s.label}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium transition-all duration-200 hover:scale-105 ${s.color}`}
                      >
                        {s.icon}
                        <span>{s.label}</span>
                      </a>
                    ))}
                  </div>
                </div>
              </FadeIn>
            )}
          </div>

          {/* RIGHT COLUMN — contact form */}
          <FadeIn direction="right" className="lg:col-span-3">
            <div className="relative rounded-3xl overflow-hidden border border-white/[0.08] bg-[var(--sf-bg,#080f1e)]"
              style={{ boxShadow: 'var(--sf-shadow, 0 24px 80px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05))' }}>

              {/* Top gradient bar */}
              <div className="h-1 w-full bg-gradient-to-r from-blue-600 via-cyan-400 to-blue-600" />

              <div className="p-8 md:p-10">
                {sent ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex flex-col items-center justify-center py-12 text-center"
                  >
                    <div className="w-20 h-20 rounded-full bg-green-600/15 border border-green-500/30 flex items-center justify-center mb-5">
                      <CheckCircle2 className="w-10 h-10 text-green-400" />
                    </div>
                    <h3 className="text-2xl font-bold text-[var(--sf-text,#f0f6ff)] mb-2">Message Sent</h3>
                    <p className="text-[var(--sf-text2,#9cb8d9)] max-w-sm">
                      Thanks for reaching out. We'll get back to you as soon as possible — usually within one business day.
                    </p>
                    <button
                      onClick={() => { setSent(false); setForm({ name: '', email: '', subject: '', message: '' }); }}
                      className="mt-8 px-6 py-2.5 bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-[var(--sf-text,#e8f0fe)] font-semibold rounded-xl transition-all"
                    >
                      Send Another Message
                    </button>
                  </motion.div>
                ) : (
                  <>
                    <div className="flex items-center gap-3 mb-8">
                      <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center">
                        <MessageSquare className="w-5 h-5 text-blue-400" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold text-[var(--sf-text,#f0f6ff)]">Send a Message</h2>
                        <p className="text-[var(--sf-text2,#9cb8d9)] text-sm">We typically reply within one business day.</p>
                      </div>
                    </div>

                    {error && (
                      <div className="mb-5 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm">
                        {error}
                      </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-5">
                      <div className="grid sm:grid-cols-2 gap-5">
                        <div>
                          <label htmlFor="contact-name" className="block text-[var(--sf-text2,#9cb8d9)] text-xs font-semibold uppercase tracking-wider mb-2">
                            Full Name *
                          </label>
                          <input
                            id="contact-name"
                            name="name"
                            type="text"
                            autoComplete="name"
                            value={form.name}
                            onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                            placeholder="Your name"
                            required
                            maxLength={100}
                            className="w-full rounded-xl px-4 py-3 text-sm placeholder-[var(--sf-muted,#5a7a9a)] outline-none transition-all duration-200 focus:ring-2 focus:ring-emerald-500/50"
                            style={{ background: 'var(--sf-card, #0d1f38)', border: '1.5px solid var(--sf-line2, rgba(255,255,255,0.25))', color: 'var(--sf-text, #f0f6ff)' }}
                          />

                        </div>
                        <div>
                          <label htmlFor="contact-email" className="block text-[var(--sf-text2,#9cb8d9)] text-xs font-semibold uppercase tracking-wider mb-2">
                            Email Address *
                          </label>
                          <input
                            id="contact-email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            value={form.email}
                            onChange={e => setForm(p => ({ ...p, email: e.target.value }))}
                            placeholder="your@email.com"
                            required
                            maxLength={254}
                            className="w-full rounded-xl px-4 py-3 text-sm placeholder-[var(--sf-muted,#5a7a9a)] outline-none transition-all duration-200 focus:ring-2 focus:ring-emerald-500/50"
                            style={{ background: 'var(--sf-card, #0d1f38)', border: '1.5px solid var(--sf-line2, rgba(255,255,255,0.25))', color: 'var(--sf-text, #f0f6ff)' }}
                          />

                        </div>
                      </div>

                      <div>
                        <label htmlFor="contact-subject" className="block text-[var(--sf-text2,#9cb8d9)] text-xs font-semibold uppercase tracking-wider mb-2">
                          Subject
                        </label>
                        <input
                          id="contact-subject"
                          name="subject"
                          type="text"
                          autoComplete="off"
                          value={form.subject}
                          onChange={e => setForm(p => ({ ...p, subject: e.target.value }))}
                          placeholder="What can we help you with?"
                          maxLength={200}
                          className="w-full rounded-xl px-4 py-3 text-sm placeholder-[var(--sf-muted,#5a7a9a)] outline-none transition-all duration-200 focus:ring-2 focus:ring-emerald-500/50"
                          style={{ background: 'var(--sf-card, #0d1f38)', border: '1.5px solid var(--sf-line2, rgba(255,255,255,0.25))', color: 'var(--sf-text, #f0f6ff)' }}
                        />

                      </div>

                      <div>
                        <label htmlFor="contact-message" className="block text-[var(--sf-text2,#9cb8d9)] text-xs font-semibold uppercase tracking-wider mb-2">
                          Message *
                        </label>
                        <textarea
                          id="contact-message"
                          rows={6}
                          value={form.message}
                          onChange={e => setForm(p => ({ ...p, message: e.target.value }))}
                          placeholder="Tell us how we can help..."
                          required
                          maxLength={4000}
                          className="w-full rounded-xl px-4 py-3 text-sm placeholder-[var(--sf-muted,#5a7a9a)] outline-none transition-all duration-200 resize-none focus:ring-2 focus:ring-emerald-500/50"
                          style={{ background: 'var(--sf-card, #0d1f38)', border: '1.5px solid var(--sf-line2, rgba(255,255,255,0.25))', color: 'var(--sf-text, #f0f6ff)' }}
                        />

                      </div>

                      <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
                        <input
                          type="checkbox"
                          checked={qualified}
                          onChange={e => setQualified(e.target.checked)}
                          className="mt-1 h-4 w-4 accent-amber-400 flex-shrink-0"
                          required
                          aria-required="true"
                        />
                        <span className="text-xs sm:text-sm text-[var(--sf-text,#cde0ff)] leading-[1.65]">
                          I confirm I'm a qualified researcher or lab representative and that any
                          materials supplied are for <strong className="text-amber-300">research use only</strong>.
                        </span>
                      </label>


                      <button
                        type="submit"
                        disabled={sending || !qualified}
                        title={!qualified ? "Please confirm research use before sending" : undefined}
                        className="w-full group flex items-center justify-center gap-2.5 py-4 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-all duration-300 shadow-[0_4px_20px_rgba(16,185,129,0.3)] hover:shadow-[0_4px_28px_rgba(16,185,129,0.5)] hover:-translate-y-0.5 active:translate-y-0"
                      >

                        {sending ? (
                          <><Loader2 className="w-4 h-4 animate-spin" /> Sending...</>
                        ) : (
                          <><Send className="w-4 h-4" /> Send Message <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" /></>
                        )}
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          </FadeIn>

        </div>
      </div>

    </div>
  );
}
