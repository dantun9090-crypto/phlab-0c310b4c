import { describe, it, expect } from 'vitest';
import { sanitizeLab } from './lab-sanitize';
import { validateContent } from './peptide-compliance';

describe('sanitizeLab', () => {
  const cases = [
    'BPC-157 treats wound healing in inflammatory bowel disease models.',
    'Tirzepatide weight loss efficacy: increases satiety by 85%.',
    'GHK-Cu accelerates healing and anti-aging in aged skin.',
    'How to inject this peptide for human use — safe to administer.',
    'Clinical trial showed therapy reduced TNF-α by 65%.',
    'Lipolysis and adipocyte lipid metabolism modulation in obesity.',
  ];

  for (const text of cases) {
    it(`sanitizes: ${text.slice(0, 40)}...`, () => {
      const out = sanitizeLab(text);
      const result = validateContent(out);
      if (!result.valid) {
        // eslint-disable-next-line no-console
        console.error('Remaining violations:', result.violations, '→', out);
      }
      expect(result.valid).toBe(true);
    });
  }

  it('keeps the mandatory statement word for word', () => {
    const text =
      'For Research Use Only. Not for Human Consumption.\n\nNot a medicinal product, not a dietary supplement, not a cosmetic. Not for diagnostic or therapeutic purposes.';
    expect(sanitizeLab(text)).toBe(text);
    expect(validateContent(text).valid).toBe(true);
  });

  it('still rewrites a positive claim next to the mandatory statement', () => {
    const out = sanitizeLab('Not for Human Consumption. This supplement treats gut health.');
    expect(out).toContain('Not for Human Consumption.');
    expect(out).not.toMatch(/supplement|treats|health/i);
  });

  it('blocks a claim that follows "not a" / "not for" in the same sentence', () => {
    expect(validateContent('Not a single problem and it heals tendon injuries').valid).toBe(false);
    expect(validateContent('Not for nothing this cures everything').valid).toBe(false);
    expect(validateContent('Not a medicine or drug but it treats cancer').valid).toBe(false);
    expect(validateContent('Not for human consumption and great for weight loss').valid).toBe(false);
  });

  it('rewrites a claim that follows a negated statement without punctuation', () => {
    const out = sanitizeLab('Not for Human Consumption and it heals wounds');
    expect(out).toContain('Not for Human Consumption');
    expect(out).not.toMatch(/heals/i);
  });

  it('still flags positive human-use wording', () => {
    expect(validateContent('Suitable for human consumption.').valid).toBe(false);
  });

  it('returns empty for null/empty', () => {
    expect(sanitizeLab(null)).toBe('');
    expect(sanitizeLab(undefined)).toBe('');
    expect(sanitizeLab('')).toBe('');
  });
});
