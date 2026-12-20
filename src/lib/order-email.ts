/**
 * The customer's contact address stored on an order.
 *
 * Checkout saves it under `customer.email`; older and admin-made orders use
 * top-level fields. Returns undefined when the order holds no usable address.
 */
export function orderContactEmail(order: Record<string, unknown>): string | undefined {
  const customer = order["customer"];
  const nested =
    customer && typeof customer === "object" ? (customer as Record<string, unknown>)["email"] : undefined;
  return [nested, order["userEmail"], order["customerEmail"], order["email"]].find(
    (v): v is string => typeof v === "string" && v.includes("@"),
  );
}
