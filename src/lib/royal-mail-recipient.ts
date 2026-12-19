/**
 * Does a requested Royal Mail recipient match the delivery address stored on
 * the order? Used to stop packing staff sending a parcel anywhere other than
 * where the order says. Compares postcode and first address line, ignoring
 * case, spacing and punctuation.
 */
function norm(v: unknown): string {
  return String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function recipientMatchesOrder(
  order: Record<string, unknown>,
  recipient: { postcode: string; addressLine1: string },
): boolean {
  const c = (order.customer && typeof order.customer === 'object' ? order.customer : {}) as Record<string, unknown>;
  const orderPostcode = norm(c.postcode || order.postcode);
  const orderLine1 = norm(c.address || order.addressLine1);
  if (!orderPostcode || !orderLine1) return false;
  return orderPostcode === norm(recipient.postcode) && orderLine1 === norm(recipient.addressLine1);
}
