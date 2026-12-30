import { FlaskConical, Beaker, Snowflake, ShieldCheck, FileText, Link2, Atom, Activity, BookOpen } from "lucide-react";
import { RESEARCH_CONTENT, type ResearchContent } from "@/lib/research-content";
import { filterLinkableProducts } from "@/lib/product-link-availability";

interface ResearchContentBlockProps {
  slug: string;
}

/**
 * Renders the 6-section research-only content block on product pages
 * when a matching slug exists in RESEARCH_CONTENT. Pure presentational —
 * no business logic, no API calls. Returns null for slugs without
 * authored content so the existing generic FAQ/specs render as fallback.
 */
export function ResearchContentBlock({ slug }: ResearchContentBlockProps) {
  const content: ResearchContent | undefined = RESEARCH_CONTENT[slug];
  if (!content) return null;

  // Never link to VIP-delisted or not-yet-stocked compounds (their product
  // URLs answer 404 to crawlers and anonymous visitors).
  const relatedLinks = filterLinkableProducts(content.related);

  const Section = ({
    icon: Icon,
    title,
    children,
  }: {
    icon: typeof FlaskConical;
    title: string;
    children: React.ReactNode;
  }) => (
    <div
      className="border border-white/[0.07] rounded-3xl overflow-hidden shadow-[0_4px_24px_rgba(0,0,0,0.3)]"
      style={{ background: "var(--sf-card, #0b1a30)" }}
    >
      <div className="flex items-center gap-3 px-6 py-4 border-b border-white/[0.06]">
        <div className="w-8 h-8 rounded-xl bg-emerald-500/15 flex items-center justify-center">
          <Icon className="w-4 h-4 text-emerald-400" />
        </div>
        <h2 className="font-bold text-[var(--sf-text,#f0f6ff)] text-sm tracking-wide">{title}</h2>
        <span className="ml-auto px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 text-[10px] font-bold tracking-[0.15em] uppercase">
          Research Use Only
        </span>
      </div>
      <div className="px-6 py-5 text-[var(--sf-text2,#9cb8d9)] text-sm leading-relaxed">{children}</div>
    </div>
  );

  return (
    <section aria-labelledby="research-content-heading" className="mt-12 space-y-5 max-w-4xl">
      <h2 id="research-content-heading" className="sr-only">
        Research-grade reference information
      </h2>

      <Section icon={FlaskConical} title="Research Overview">
        <p>{content.overview}</p>
      </Section>

      <Section icon={Beaker} title="Laboratory Applications">
        <p>{content.applications}</p>
      </Section>

      {content.structuralDetail && (
        <Section icon={Atom} title="Structural &amp; Synthetic Detail">
          <p>{content.structuralDetail}</p>
        </Section>
      )}

      {content.methodDetail && (
        <Section icon={FlaskConical} title="HPLC &amp; Mass-Spectrometry Method">
          <p>{content.methodDetail}</p>
        </Section>
      )}

      {content.receptorPharmacology && (
        <Section icon={Activity} title="Comparative Receptor Pharmacology">
          <p>{content.receptorPharmacology}</p>
        </Section>
      )}


      <Section icon={Snowflake} title="Preparation &amp; Storage">
        <p>{content.prepStorage}</p>
      </Section>

      {content.qualityVerification && (
        <Section icon={ShieldCheck} title="Quality Verification">
          <p>{content.qualityVerification}</p>
        </Section>
      )}

      <Section icon={FileText} title="Research FAQ">
        <dl className="space-y-4">
          {content.faqs.map((f, i) => (
            <div key={i}>
              <dt className="text-[var(--sf-text,#d0e4f8)] font-semibold text-sm mb-1">{f.q}</dt>
              <dd className="text-[var(--sf-text2,#9cb8d9)] text-sm leading-relaxed">{f.a}</dd>
            </div>
          ))}
        </dl>
      </Section>

      {content.references && content.references.length > 0 && (
        <Section icon={BookOpen} title="Cited References">
          <ol className="space-y-2.5 list-decimal list-inside marker:text-emerald-400/70">
            {content.references.map((r, i) => (
              <li key={i} className="text-[var(--sf-text2,#9cb8d9)] text-[13px] leading-relaxed">
                <span>{r.citation}</span>
                {r.doi && (
                  <>
                    {' '}
                    <a
                      href={`https://doi.org/${r.doi}`}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="text-emerald-300 hover:text-emerald-200 underline decoration-emerald-500/40 underline-offset-2"
                    >
                      doi:{r.doi}
                    </a>
                  </>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-4 text-[11px] text-[var(--sf-muted,#5a80a6)] italic">
            References cited for research-context only. PH Labs supplies analytical reference material for in-vitro laboratory use — not for human consumption.
          </p>
        </Section>
      )}



      {relatedLinks.length > 0 && (
      <Section icon={Link2} title="Related Research Compounds">
        <ul className="grid sm:grid-cols-2 gap-3">
          {relatedLinks.map((r) => (
            <li key={r.slug}>
              <a
                href={`/products/${r.slug}`}
                className="block w-full flex-col items-start! p-3.5 rounded-xl bg-blue-600/[0.06] border border-blue-500/15 hover:border-blue-500/40 hover:bg-blue-600/[0.1] transition-colors"
              >
                <span className="block text-[var(--sf-text,#d0e4f8)] font-semibold text-sm">{r.label}</span>
                <span className="block text-[var(--sf-muted,#7a99c0)] text-xs mt-1 leading-relaxed">{r.relationship}</span>
              </a>
            </li>
          ))}
        </ul>
      </Section>
      )}
    </section>
  );
}
