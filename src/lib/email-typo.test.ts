import { describe, expect, it } from 'vitest';
import { suggestEmailTypo } from './email-typo';

describe('checkout email typo suggestions', () => {
  it('accepts mail.com without suggesting gmail.com', () => {
    expect(suggestEmailTypo('researcher@mail.com')).toBeNull();
    expect(suggestEmailTypo(' Researcher@MAIL.COM ')).toBeNull();
  });

  it('still catches an explicitly misspelled Gmail domain', () => {
    expect(suggestEmailTypo('researcher@gmial.com')).toBe('researcher@gmail.com');
  });

  it('still catches an unknown near-miss of Gmail', () => {
    expect(suggestEmailTypo('researcher@gmaill.com')).toBe('researcher@gmail.com');
  });
});