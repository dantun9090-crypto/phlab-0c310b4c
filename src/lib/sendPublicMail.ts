/**
 * Client helper to enqueue mail via the server endpoint.
 * Guests can call this safely — server validates input and writes to
 * Firestore using a service-account credential.
 */
export type SendMailInput =
  | {
      template: "contact";
      name: string;
      email: string;
      subject?: string;
      message: string;
    }
  | {
      template: "protocol-library";
      email: string;
      discountCode: string;
      pdfUrl: string;
      /** Id of the sign-up record this browser has just created (proof of the request). */
      subscriberId?: string;
    }
  | {
      template: "order-confirmation";
      email: string;
      orderId: string;
      /** Signed-in owner's Firebase ID token (proves the caller placed the order). */
      idToken?: string | null;
      /** Guest order's private one-time token (alternative proof). */
      paymentToken?: string | null;
      firstName: string;
      subtotal: number;
      shipping: number;
      discount: number;
      total: number;
      items: Array<{
        name: string;
        variantName?: string;
        quantity: number;
        priceNum: number;
      }>;
      address?: string;
      city?: string;
      postcode?: string;
      country?: string;
      paymentMethod?: "card" | "bank_transfer";
      bankTransferRef?: string;
      bankName?: string;
      bankSortCode?: string;
      bankAccountNumber?: string;
      bankIBAN?: string;
      bankInstructions?: string;
    };

export async function sendPublicMail(input: SendMailInput, timeoutMs = 10_000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch("/api/public/send-mail", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      let detail = "";
      try {
        detail = await res.text();
      } catch {
        /* ignore */
      }
      console.error(
        `[sendPublicMail] server responded ${res.status} ${res.statusText}`,
        detail,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error("[sendPublicMail] network/transport error", err);
    return false;
  } finally {
    clearTimeout(timer);
  }
}
