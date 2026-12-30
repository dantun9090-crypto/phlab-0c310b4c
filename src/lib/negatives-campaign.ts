/**
 * The one Google Ads campaign the Compound Queries tool may change. The server
 * decides this: a campaign number sent by the browser is only accepted when the
 * ad account says it belongs to this campaign.
 */
export const NEGATIVES_CAMPAIGN_NAME = 'PHLABS — Compound Search';

export interface CampaignSearchRow {
  campaign?: { id?: string | number; name?: string; status?: string };
}

/** True when `rows` (a Google Ads search answer) prove `campaignId` is that campaign. */
export function isNegativesCampaign(rows: CampaignSearchRow[], campaignId: string): boolean {
  return rows.some(
    (r) =>
      !!campaignId &&
      String(r.campaign?.id ?? '') === campaignId &&
      r.campaign?.name === NEGATIVES_CAMPAIGN_NAME &&
      r.campaign?.status !== 'REMOVED',
  );
}
