import { describe, expect, it } from 'vitest';
import { isNegativesCampaign, NEGATIVES_CAMPAIGN_NAME } from '../src/lib/negatives-campaign';

const row = (id: string, name: string, status = 'ENABLED') => ({ campaign: { id, name, status } });

describe('live negative keywords go only to the compound search campaign', () => {
  it('accepts the compound search campaign', () => {
    expect(isNegativesCampaign([row('111', NEGATIVES_CAMPAIGN_NAME)], '111')).toBe(true);
  });

  it('refuses another campaign in the same account, a removed one and an unknown id', () => {
    expect(isNegativesCampaign([row('222', 'Performance Max')], '222')).toBe(false);
    expect(isNegativesCampaign([row('111', NEGATIVES_CAMPAIGN_NAME, 'REMOVED')], '111')).toBe(false);
    expect(isNegativesCampaign([], '333')).toBe(false);
  });
});
