// Switch server-side enforcement of the admin second unlock on or off.
//
// When ON, firestore.rules refuses admin/staff reads of orders, customers and
// invoices unless the signed-in session passed /admin-unlock (see
// src/lib/server/admin-unlock.server.ts). Only turn it ON after:
//   1. ADMIN_GATE_SECRET is set for the app, and
//   2. the app version containing /api/admin/unlock-session is published.
// Otherwise admins cannot open orders until it is switched OFF again.
//
// Usage: node scripts/admin-gate-enforce.mjs on|off|status
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const mode = process.argv[2];
if (!['on', 'off', 'status'].includes(mode)) {
  console.error('Usage: node scripts/admin-gate-enforce.mjs on|off|status');
  process.exit(1);
}
initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) });
const db = getFirestore();
const ref = db.doc('adminSecurity/gate');
if (mode !== 'status') {
  const enforce = mode === 'on';
  await ref.set({ enforce, updatedAt: new Date() }, { merge: true });
  await db.collection('auditLogs').add({
    adminUid: 'system',
    action: 'admin.unlock.enforcement',
    target: 'adminSecurity/gate',
    before: null,
    after: { enforce },
    timestamp: new Date(),
  });
}
const snap = await ref.get();
console.log('admin unlock enforcement:', snap.exists && snap.data().enforce === true ? 'ON' : 'OFF');
