/**
 * Server-only Firebase Storage uploader using the Google Cloud Storage JSON API.
 *
 * This bypasses client Storage rules only after a separate admin auth check has
 * passed in the calling server function. Never import this from client code.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const STORAGE_SCOPE = "https://www.googleapis.com/auth/devstorage.read_write";

interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id: string;
}

interface UploadStorageImageInput {
  base64: string;
  contentType: string;
  productId: string;
  variantIndex: number;
}

interface UploadNewsletterImageInput {
  base64: string;
  contentType: string;
}

interface UploadStorageImageResult {
  url: string;
  path: string;
  size: number;
}

let cachedAccount: ServiceAccount | null = null;
let cachedToken: { token: string; expiresAt: number } | null = null;

function getServiceAccount(): ServiceAccount {
  if (cachedAccount) return cachedAccount;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured");
  cachedAccount = JSON.parse(raw) as ServiceAccount;
  return cachedAccount;
}

function b64url(input: ArrayBuffer | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const bin = atob(body);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 60 > now) return cachedToken.token;

  const acct = getServiceAccount();
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: acct.client_email,
    scope: STORAGE_SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claim))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(acct.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  const jwt = `${signingInput}.${b64url(sig)}`;

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  if (!res.ok) throw new Error(`Storage token exchange failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { token: data.access_token, expiresAt: now + data.expires_in };
  return data.access_token;
}

function base64ToBytes(input: string): Uint8Array {
  const raw = input.includes(",") ? input.split(",").pop() || "" : input;
  const bin = atob(raw);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").slice(0, 120) || "product";
}

function extFromContentType(contentType: string): string {
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/png") return "png";
  if (contentType === "image/gif") return "gif";
  if (contentType === "image/avif") return "avif";
  return "webp";
}

function isAllowedImageType(contentType: string): boolean {
  return ["image/webp", "image/jpeg", "image/png", "image/gif", "image/avif"].includes(contentType);
}

interface UploadStoragePdfInput {
  base64: string;
  contentType: string;
  productId: string;
  filename?: string;
}

export async function uploadCoaPdfAdmin(input: UploadStoragePdfInput): Promise<UploadStorageImageResult> {
  const contentType = input.contentType || "application/pdf";
  if (contentType !== "application/pdf") throw new Error("invalid_pdf_type");

  const bytes = base64ToBytes(input.base64);
  if (bytes.byteLength === 0 || bytes.byteLength > 10 * 1024 * 1024) throw new Error("invalid_pdf_size");
  // PDF magic header
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    throw new Error("invalid_pdf_signature");
  }

  const acct = getServiceAccount();
  const token = await getAccessToken();
  const bucket = `${acct.project_id}.firebasestorage.app`;
  const downloadToken = crypto.randomUUID();
  const path = `products/${safeId(input.productId)}/coa/coa-${Date.now()}.pdf`;

  const boundary = `phlabs-${crypto.randomUUID()}`;
  const metadata = {
    name: path,
    contentType,
    cacheControl: "public, max-age=31536000, immutable",
    contentDisposition: `inline; filename="${(input.filename || "certificate-of-analysis.pdf").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100)}"`,
    metadata: { firebaseStorageDownloadTokens: downloadToken },
  };
  const fileBytes = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(fileBytes).set(bytes);
  const body = new Blob([
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\ncontent-type: ${contentType}\r\n\r\n`,
    fileBytes,
    `\r\n--${boundary}--`,
  ]);

  const res = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!res.ok) throw new Error(`COA upload failed: ${res.status} ${await res.text()}`);

  return {
    url: `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`,
    path,
    size: bytes.byteLength,
  };
}

export async function uploadHplcStorageImage(input: UploadStorageImageInput): Promise<UploadStorageImageResult> {
  const contentType = input.contentType || "image/webp";
  if (!isAllowedImageType(contentType)) throw new Error("invalid_image_type");

  const bytes = base64ToBytes(input.base64);
  if (bytes.byteLength === 0 || bytes.byteLength > 5 * 1024 * 1024) throw new Error("invalid_image_size");

  const acct = getServiceAccount();
  const token = await getAccessToken();
  const bucket = `${acct.project_id}.firebasestorage.app`;
  const downloadToken = crypto.randomUUID();
  const variant = Number.isFinite(input.variantIndex) ? Math.max(0, Math.min(99, Math.floor(input.variantIndex))) : 0;
  const path = `products/${safeId(input.productId)}/images/hplc-${variant}-${Date.now()}.${extFromContentType(contentType)}`;

  const boundary = `phlabs-${crypto.randomUUID()}`;
  const metadata = {
    name: path,
    contentType,
    cacheControl: "public, max-age=31536000, immutable",
    metadata: { firebaseStorageDownloadTokens: downloadToken },
  };
  const fileBytes = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(fileBytes).set(bytes);
  const body = new Blob([
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\ncontent-type: ${contentType}\r\n\r\n`,
    fileBytes,
    `\r\n--${boundary}--`,
  ]);

  const res = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!res.ok) throw new Error(`Storage upload failed: ${res.status} ${await res.text()}`);

  return {
    url: `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`,
    path,
    size: bytes.byteLength,
  };
}

export async function uploadNewsletterPopupImageAdmin(input: UploadNewsletterImageInput): Promise<UploadStorageImageResult> {
  const contentType = input.contentType || "image/webp";
  if (!isAllowedImageType(contentType)) throw new Error("invalid_image_type");

  const bytes = base64ToBytes(input.base64);
  if (bytes.byteLength === 0 || bytes.byteLength > 5 * 1024 * 1024) throw new Error("invalid_image_size");

  const acct = getServiceAccount();
  const token = await getAccessToken();
  const bucket = `${acct.project_id}.firebasestorage.app`;
  const downloadToken = crypto.randomUUID();
  const path = `newsletter/popup-image-${Date.now()}.${extFromContentType(contentType)}`;

  const boundary = `phlabs-${crypto.randomUUID()}`;
  const metadata = {
    name: path,
    contentType,
    cacheControl: "public, max-age=3600",
    metadata: { firebaseStorageDownloadTokens: downloadToken },
  };
  const fileBytes = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(fileBytes).set(bytes);
  const body = new Blob([
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\ncontent-type: ${contentType}\r\n\r\n`,
    fileBytes,
    `\r\n--${boundary}--`,
  ]);

  const res = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!res.ok) throw new Error(`Newsletter image upload failed: ${res.status} ${await res.text()}`);

  return {
    url: `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`,
    path,
    size: bytes.byteLength,
  };
}

const BANNER_ALLOWED_CONTENT_TYPES = ["image/webp", "image/jpeg", "image/png"] as const;
const BANNER_MAX_BYTES = 5 * 1024 * 1024;      // 5 MB
const BANNER_MIN_WIDTH = 600;
const BANNER_MIN_HEIGHT = 200;
const BANNER_MAX_WIDTH = 4000;
const BANNER_MAX_HEIGHT = 2000;
const BANNER_MAX_PIXELS = 4000 * 2000;

export async function uploadBannerImageAdmin(input: UploadNewsletterImageInput): Promise<UploadStorageImageResult & { width: number; height: number }> {
  const contentType = (input.contentType || "image/webp").toLowerCase();
  if (!BANNER_ALLOWED_CONTENT_TYPES.includes(contentType as (typeof BANNER_ALLOWED_CONTENT_TYPES)[number])) {
    throw new Error(`invalid_image_type: banner uploads must be one of ${BANNER_ALLOWED_CONTENT_TYPES.join(", ")}`);
  }

  const bytes = base64ToBytes(input.base64);
  if (bytes.byteLength === 0) throw new Error("invalid_image_size: file is empty");
  if (bytes.byteLength > BANNER_MAX_BYTES) {
    throw new Error(`invalid_image_size: ${bytes.byteLength} bytes exceeds ${BANNER_MAX_BYTES} byte limit (5 MB)`);
  }

  // Header-level dimension + magic-byte check. Rejects MIME spoofing and
  // absurdly large images before we spend a Storage write.
  const { assertImageDimensions } = await import("./image-dimensions");
  const dims = assertImageDimensions(bytes, contentType, {
    minWidth: BANNER_MIN_WIDTH,
    minHeight: BANNER_MIN_HEIGHT,
    maxWidth: BANNER_MAX_WIDTH,
    maxHeight: BANNER_MAX_HEIGHT,
    maxPixels: BANNER_MAX_PIXELS,
  });

  const acct = getServiceAccount();
  const token = await getAccessToken();
  const bucket = `${acct.project_id}.firebasestorage.app`;
  const downloadToken = crypto.randomUUID();
  const path = `banners/${Date.now()}.${extFromContentType(contentType)}`;


  const boundary = `phlabs-${crypto.randomUUID()}`;
  const metadata = {
    name: path,
    contentType,
    cacheControl: "public, max-age=3600",
    metadata: { firebaseStorageDownloadTokens: downloadToken },
  };
  const fileBytes = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(fileBytes).set(bytes);
  const body = new Blob([
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\ncontent-type: ${contentType}\r\n\r\n`,
    fileBytes,
    `\r\n--${boundary}--`,
  ]);

  const res = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!res.ok) throw new Error(`Banner image upload failed: ${res.status} ${await res.text()}`);

  return {
    url: `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`,
    path,
    size: bytes.byteLength,
    width: dims.width,
    height: dims.height,
  };
}

type EmailBrandingImageSlot = "body-bg" | "header-bg" | "hero-bg" | "logo";

interface UploadEmailBrandingImageInput {
  base64: string;
  contentType: string;
  slot: EmailBrandingImageSlot;
}

export async function uploadEmailBrandingImageAdmin(input: UploadEmailBrandingImageInput): Promise<UploadStorageImageResult> {
  const contentType = input.contentType || "image/webp";
  if (!isAllowedImageType(contentType)) throw new Error("invalid_image_type");
  const slot: EmailBrandingImageSlot = (["body-bg", "header-bg", "hero-bg", "logo"] as const).includes(input.slot)
    ? input.slot
    : "body-bg";

  const bytes = base64ToBytes(input.base64);
  if (bytes.byteLength === 0 || bytes.byteLength > 5 * 1024 * 1024) throw new Error("invalid_image_size");

  const acct = getServiceAccount();
  const token = await getAccessToken();
  const bucket = `${acct.project_id}.firebasestorage.app`;
  const downloadToken = crypto.randomUUID();
  const path = `email-branding/${slot}-${Date.now()}.${extFromContentType(contentType)}`;

  const boundary = `phlabs-${crypto.randomUUID()}`;
  const metadata = {
    name: path,
    contentType,
    cacheControl: "public, max-age=3600",
    metadata: { firebaseStorageDownloadTokens: downloadToken },
  };
  const fileBytes = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(fileBytes).set(bytes);
  const body = new Blob([
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\ncontent-type: ${contentType}\r\n\r\n`,
    fileBytes,
    `\r\n--${boundary}--`,
  ]);

  const res = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!res.ok) throw new Error(`Email branding upload failed: ${res.status} ${await res.text()}`);

  return {
    url: `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`,
    path,
    size: bytes.byteLength,
  };
}
/** Storage folder holding one customer's uploaded lab reports. */
export function labReportsPrefix(uid: string): string {
  if (!/^[A-Za-z0-9_-]{3,128}$/.test(uid)) throw new Error("invalid_uid");
  return `users/${uid}/lab_reports/`;
}

/**
 * Cancels every download link issued for a customer's uploaded lab reports.
 * The files stay; links handed out earlier stop working at once. Returns how
 * many files were handled.
 */
export async function revokeLabReportLinksAdmin(uid: string): Promise<number> {
  const prefix = labReportsPrefix(uid);
  const acct = getServiceAccount();
  const token = await getAccessToken();
  const bucket = encodeURIComponent(`${acct.project_id}.firebasestorage.app`);
  const base = `https://storage.googleapis.com/storage/v1/b/${bucket}/o`;
  let revoked = 0;
  let pageToken = "";
  for (let page = 0; page < 10; page++) {
    const listUrl = `${base}?prefix=${encodeURIComponent(prefix)}&fields=items(name,contentType),nextPageToken&maxResults=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const listRes = await fetch(listUrl, { headers: { authorization: `Bearer ${token}` } });
    if (!listRes.ok) throw new Error(`lab report list failed: ${listRes.status}`);
    const data = (await listRes.json()) as { items?: Array<{ name?: string; contentType?: string }>; nextPageToken?: string };
    for (const item of data.items ?? []) {
      if (!item.name || !item.name.startsWith(prefix)) continue;
      // Rewriting the file onto itself replaces its metadata, which drops the
      // download token; the service account's storage scope allows a rewrite
      // but not a metadata-only patch.
      const objectPath = encodeURIComponent(item.name);
      const res = await fetch(`${base}/${objectPath}/rewriteTo/b/${bucket}/o/${objectPath}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ contentType: item.contentType || "application/pdf", metadata: { linkRevoked: "true" } }),
      });
      if (!res.ok) throw new Error(`lab report link revoke failed: ${res.status}`);
      revoked++;
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return revoked;
}
