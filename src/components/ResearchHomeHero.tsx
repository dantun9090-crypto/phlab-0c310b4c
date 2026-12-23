import { useEffect, useState } from 'react';
import { ArrowRight, Check, FileCheck, FlaskConical, Pause, Play, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

const VERIFICATION_POINTS = ['≥99% Purity', 'CoA per Batch', 'Independent Lab Tested', 'UK Stock'];

/** Homepage presentation only; analytical records remain on the verification page. */
export default function ResearchHomeHero() {
  const [playing, setPlaying] = useState(false);
  const [phrase, setPhrase] = useState(0);
  const [length, setLength] = useState(VERIFICATION_POINTS[0]!.length);
  const [erasing, setErasing] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPlaying(!preference.matches);
    const onChange = () => setPlaying(!preference.matches);
    preference.addEventListener('change', onChange);
    return () => preference.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const text = VERIFICATION_POINTS[phrase] ?? VERIFICATION_POINTS[0]!;
    const complete = length === text.length;
    const timer = window.setTimeout(() => {
      if (!erasing && complete) setErasing(true);
      else if (erasing && length === 0) {
        setPhrase(value => (value + 1) % VERIFICATION_POINTS.length);
        setErasing(false);
      } else setLength(value => value + (erasing ? -1 : 1));
    }, !erasing && complete ? 2600 : erasing ? 35 : 70);
    return () => window.clearTimeout(timer);
  }, [playing, phrase, length, erasing]);

  return (
    <section id="hero" className="phl-research-hero" aria-labelledby="research-home-heading" data-motion={playing ? 'playing' : 'paused'}>
      <div className="phl-hero-grid" aria-hidden="true" />
      <div className="phl-hero-inner">
        <div className="phl-hero-copy">
          <div className="phl-hero-eyebrow"><span /> UK LABORATORY REAGENT SUPPLIER</div>
          <h1 id="research-home-heading" className="font-display">Research-Grade<br />Peptides,<br /><span>HPLC-Verified</span></h1>
          <div className="phl-hero-typing">
            <ShieldCheck size={19} aria-hidden="true" />
            <span aria-hidden="true">{(VERIFICATION_POINTS[phrase] ?? '').slice(0, length)}<span className="phl-type-cursor">|</span></span>
            <span className="sr-only">≥99% Purity · CoA per Batch · Independent Lab Tested · UK Stock</span>
            <button type="button" onClick={() => setPlaying(value => !value)} aria-label={playing ? 'Pause hero animation' : 'Play hero animation'}>
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
          </div>
          <p className="phl-hero-subline">Free UK shipping over £50 · Dispatched from UK · For laboratory research use only</p>
          <div className="phl-hero-actions">
            <Link to="/products" className="phl-home-button phl-home-button-primary">Browse Peptides <ArrowRight size={18} /></Link>
            <Link to="/verify" className="phl-home-button phl-home-button-secondary"><FileCheck size={18} /> Verify a Batch</Link>
          </div>
          <div className="phl-hero-proof">{['Independent testing', 'Batch-level traceability', 'UK stock'].map(text => <span key={text}><Check size={13} />{text}</span>)}</div>
          <p className="phl-hero-compliance">Research Use Only — Not For Human Consumption.</p>
        </div>

        <div className="phl-hero-visual">
          <div className="phl-visual-label"><FlaskConical size={15} /> PRECISION. VERIFIED.</div>
          <div className="phl-molecule-scene" aria-hidden="true">
            <div className="phl-orbit phl-orbit-one" /><div className="phl-orbit phl-orbit-two" /><div className="phl-orbit phl-orbit-three" />
            <div className="phl-molecule">
              <i className="phl-bond phl-bond-one" /><i className="phl-bond phl-bond-two" /><i className="phl-bond phl-bond-three" /><i className="phl-bond phl-bond-four" /><i className="phl-bond phl-bond-five" /><i className="phl-bond phl-bond-six" />
              <i className="phl-atom phl-atom-core" /><i className="phl-atom phl-atom-one" /><i className="phl-atom phl-atom-two" /><i className="phl-atom phl-atom-three" /><i className="phl-atom phl-atom-four" /><i className="phl-atom phl-atom-five" /><i className="phl-atom phl-atom-six" />
            </div>
            <span className="phl-scene-coordinate">ANALYTICAL GRADE / RESEARCH ONLY</span>
          </div>
          <div className="phl-purity-card">
            <div className="phl-purity-icon"><ShieldCheck size={23} /></div>
            <div><span className="phl-purity-caption">HPLC-VERIFIED</span><strong>≥99% <span>Purity</span></strong></div>
            <Link to="/verify" aria-label="View batch purity reports"><ArrowRight size={20} /></Link>
          </div>
          <div className="phl-visual-footer"><span><FileCheck size={14} /> CoA per batch</span><span>Independent lab tested <Check size={14} /></span></div>
        </div>
      </div>
      <div className="phl-hero-bottom"><span>RESEARCH STARTS WITH CONFIDENCE.</span><a href="#featured">Explore the catalogue <ArrowRight size={14} /></a></div>
    </section>
  );
}