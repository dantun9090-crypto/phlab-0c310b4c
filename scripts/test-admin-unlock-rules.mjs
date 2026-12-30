// Read-only check of the admin second-unlock rules in firestore.rules.
// Runs the test cases through the Firebase Rules test API — nothing is deployed.
// Usage: node scripts/test-admin-unlock-rules.mjs  (needs FIREBASE_SERVICE_ACCOUNT_JSON)
import { cert } from 'firebase-admin/app';
import { readFileSync } from 'fs';
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
const { access_token } = await cert(sa).getAccessToken();
const rules = readFileSync('firestore.rules', 'utf8');
const db = '/databases/(default)/documents';
const NOW = '2026-12-18T20:00:00Z'; const nowMs = Date.parse(NOW);
const AT = 1797000000;
const mocks = (role, enforce) => [
  { function: 'exists', args: [{ exactValue: `${db}/customers/u1` }], result: { value: true } },
  { function: 'get', args: [{ exactValue: `${db}/customers/u1` }], result: { value: { data: role } } },
  { function: 'exists', args: [{ exactValue: `${db}/adminSecurity/gate` }], result: { value: enforce !== null } },
  { function: 'get', args: [{ exactValue: `${db}/adminSecurity/gate` }], result: { value: { data: { enforce: enforce === true } } } },
];
const tc = (name, expectation, path, token, role, enforce, resource = { userId: 'other' }) => ({
  name, expectation,
  request: { auth: { uid: 'u1', token: { auth_time: AT, ...token } }, path: `${db}/${path}`, method: 'get', time: NOW },
  resource: { data: resource },
  functionMocks: mocks(role, enforce),
});
const upd = (name, expectation, role, resource, token = { agu: { [String(AT)]: nowMs + 3600000 } }) => ({
  name, expectation,
  request: { auth: { uid: 'u1', token: { auth_time: AT, ...token } }, path: `${db}/orders/o1`, method: 'update', time: NOW,
    resource: { data: { ...resource, status: 'paid' } } },
  resource: { data: resource },
  functionMocks: mocks(role, true),
});
const wr = (name, expectation, path, method, token, role, enforce) => ({
  name, expectation,
  request: { auth: { uid: 'u1', token: { auth_time: AT, ...token } }, path: `${db}/${path}`, method, time: NOW,
    ...(method === 'delete' ? {} : { resource: { data: { name: 'x' } } }) },
  ...(method === 'create' ? {} : { resource: { data: { name: 'x' } } }),
  functionMocks: mocks(role, enforce),
});
const mk = (name, expectation, data) => ({
  name, expectation,
  request: { auth: { uid: 'u1', token: { auth_time: AT } }, path: `${db}/customers/u1`, method: 'create', time: NOW,
    resource: { data } },
  functionMocks: mocks({}, true),
});
const self = (name, expectation, before, after) => ({
  name, expectation,
  request: { auth: { uid: 'u1', token: { auth_time: AT } }, path: `${db}/customers/u1`, method: 'update', time: NOW,
    resource: { data: after } },
  resource: { data: before },
  functionMocks: mocks(before, true),
});
const chg = (name, expectation, role, path, before, after) => ({
  name, expectation,
  request: { auth: { uid: 'u1', token: { auth_time: AT, agu: { [String(AT)]: nowMs + 3600000 } } }, path: `${db}/${path}`, method: 'update', time: NOW,
    resource: { data: after } },
  resource: { data: before },
  functionMocks: mocks(role, true),
});
const visit = (name, expectation, createdAt) => ({
  name, expectation,
  request: { path: `${db}/visitor_events/e1`, method: 'create', time: NOW,
    resource: { data: { type: 'pageview', sessionId: 's1', createdAt } } },
});
const ADMIN = { isAdmin: true }, STAFF = { staffRole: 'orders' }, CUST = {};
const good = { agu: { [String(AT)]: nowMs + 3600000 } };
const cases = [
  tc('admin, enforcement off, no claim', 'ALLOW', 'orders/o1', {}, ADMIN, null),
  tc('admin, flag doc enforce=false', 'ALLOW', 'orders/o1', {}, ADMIN, false),
  tc('admin, enforced, no claim', 'DENY', 'orders/o1', {}, ADMIN, true),
  tc('admin, enforced, live grant for this session', 'ALLOW', 'orders/o1', good, ADMIN, true),
  tc('admin, enforced, expired grant', 'DENY', 'orders/o1', { agu: { [String(AT)]: nowMs - 1 } }, ADMIN, true),
  tc('admin, enforced, grant for another sign-in', 'DENY', 'orders/o1', { agu: { [String(AT - 500)]: nowMs + 3600000 } }, ADMIN, true),
  tc('admin, enforced, malformed claim', 'DENY', 'orders/o1', { agu: true }, ADMIN, true),
  tc('staff, enforced, no claim', 'DENY', 'orders/o1', {}, STAFF, true),
  tc('staff, enforced, live grant', 'ALLOW', 'orders/o1', good, STAFF, true),
  tc('owner reads own order, enforced, no claim', 'ALLOW', 'orders/o1', {}, CUST, true, { userId: 'u1' }),
  tc('admin reads own order as owner, enforced, no claim', 'ALLOW', 'orders/o1', {}, ADMIN, true, { userId: 'u1' }),
  tc('customer reads foreign order', 'DENY', 'orders/o1', good, CUST, true),
  tc('admin customers other, enforced, no claim', 'DENY', 'customers/u2', {}, ADMIN, true),
  tc('admin customers other, enforced, grant', 'ALLOW', 'customers/u2', good, ADMIN, true),
  tc('admin own customer doc, enforced, no claim', 'ALLOW', 'customers/u1', {}, ADMIN, true),
  tc('admin invoices, enforced, no claim', 'DENY', 'invoices/i1', {}, ADMIN, true),
  tc('admin invoices, enforced, grant', 'ALLOW', 'invoices/i1', good, ADMIN, true),
  tc('admin timeline, enforced, no claim', 'DENY', 'orders/o1/paymentTimeline/e1', {}, ADMIN, true),
  tc('admin timeline, enforced, grant', 'ALLOW', 'orders/o1/paymentTimeline/e1', good, ADMIN, true),
  tc('nobody reads the gate flag', 'DENY', 'adminSecurity/gate', good, ADMIN, true),
  // Deactivated customers and packing staff's own orders.
  tc('deactivated owner cannot read own order', 'DENY', 'orders/o1', {}, { isActive: false }, true, { userId: 'u1' }),
  tc('active owner (isActive true) reads own order', 'ALLOW', 'orders/o1', {}, { isActive: true }, true, { userId: 'u1' }),
  upd('staff cannot update an order they placed', 'DENY', STAFF, { userId: 'u1', status: 'pending' }),
  upd('staff can update a customer order', 'ALLOW', STAFF, { userId: 'other', status: 'pending' }),
  upd('staff can update a guest order (no userId)', 'ALLOW', STAFF, { status: 'pending' }),
  upd('admin can update any order', 'ALLOW', ADMIN, { userId: 'u1', status: 'pending' }),
  // Changes need the second unlock too, not only reads.
  upd('admin without unlock cannot update an order', 'DENY', ADMIN, { userId: 'other', status: 'pending' }, {}),
  upd('staff without unlock cannot update an order', 'DENY', STAFF, { userId: 'other', status: 'pending' }, {}),
  wr('admin without unlock cannot change a product', 'DENY', 'products/p1', 'update', {}, ADMIN, true),
  wr('admin with unlock can change a product', 'ALLOW', 'products/p1', 'update', good, ADMIN, true),
  wr('admin without unlock cannot create a coupon', 'DENY', 'coupons/c1', 'create', {}, ADMIN, true),
  wr('admin with unlock can create a coupon', 'ALLOW', 'coupons/c1', 'create', good, ADMIN, true),
  wr('admin without unlock cannot change settings', 'DENY', 'settings/s1', 'update', {}, ADMIN, true),
  wr('admin without unlock cannot delete stock', 'DENY', 'product_stock/s1', 'delete', {}, ADMIN, true),
  wr('admin without unlock cannot delete a customer', 'DENY', 'customers/u2', 'delete', {}, ADMIN, true),
  wr('admin with unlock can delete a customer', 'ALLOW', 'customers/u2', 'delete', good, ADMIN, true),
  wr('admin, enforcement off, can change a product', 'ALLOW', 'products/p1', 'update', {}, ADMIN, null),
  wr('customer with a forged-looking claim cannot change a product', 'DENY', 'products/p1', 'update', good, CUST, true),
  upd('customer cannot mark own order paid', 'DENY', CUST, { userId: 'u1', status: 'pending' }),
  // New profiles start with zero spend and zero referral totals.
  mk('customer creates own profile with zero totals', 'ALLOW', { email: 'a@b.co', totalSpend: 0, referralBalance: 0, referralCount: 0, referralRewardClaimed: false, referredBy: 'ABC123' }),
  mk('customer cannot sign up with spend already recorded', 'DENY', { email: 'a@b.co', totalSpend: 500, referredBy: 'ABC123' }),
  mk('customer cannot sign up with referral balance', 'DENY', { email: 'a@b.co', referralBalance: 50 }),
  // Coupons need the second unlock to be read, not only to be changed.
  tc('admin coupons, enforced, no claim', 'DENY', 'coupons/c1', {}, ADMIN, true),
  tc('admin coupons, enforced, grant', 'ALLOW', 'coupons/c1', good, ADMIN, true),
  tc('admin promo codes, enforced, no claim', 'DENY', 'promoCodes/c1', {}, ADMIN, true),
  // Deactivated packing staff lose the role at once.
  tc('deactivated staff cannot read customers', 'DENY', 'customers/u2', good, { staffRole: 'orders', isActive: false }, true),
  tc('deactivated staff cannot read orders', 'DENY', 'orders/o1', good, { staffRole: 'orders', isActive: false }, true),
  tc('active staff reads customers', 'ALLOW', 'customers/u2', good, { staffRole: 'orders', isActive: true }, true),
  upd('deactivated staff cannot update an order', 'DENY', { staffRole: 'orders', isActive: false }, { userId: 'other', status: 'pending' }),
  // A customer cannot switch their own account back on.
  self('deactivated customer cannot reactivate themselves', 'DENY', { email: 'a@b.co', isActive: false }, { email: 'a@b.co', isActive: true }),
  self('customer cannot add isActive to own profile', 'DENY', { email: 'a@b.co' }, { email: 'a@b.co', isActive: true }),
  self('deactivated customer cannot edit own name', 'DENY', { email: 'a@b.co', isActive: false }, { email: 'a@b.co', isActive: false, name: 'New' }),
  self('customer can still edit own name', 'ALLOW', { email: 'a@b.co', isActive: true }, { email: 'a@b.co', isActive: true, name: 'New' }),
  mk('customer cannot sign up already deactivated', 'DENY', { email: 'a@b.co', isActive: false }),
  mk('customer cannot sign up with the reward already claimed', 'DENY', { email: 'a@b.co', referralRewardClaimed: true }),
  // Packing staff change status and dispatch fields only, never who an order is for.
  chg('staff marks a customer order paid', 'ALLOW', STAFF, 'orders/o1', { userId: 'other', status: 'pending' }, { userId: 'other', status: 'processing', paymentStatus: 'paid', paidAt: NOW }),
  chg('staff dispatches a customer order', 'ALLOW', STAFF, 'orders/o1', { userId: 'other', status: 'processing' }, { userId: 'other', status: 'shipped', trackingNumber: 'AB1', courier: 'Royal Mail' }),
  chg('staff cannot claim a customer order', 'DENY', STAFF, 'orders/o1', { userId: 'other', status: 'pending' }, { userId: 'u1', status: 'paid' }),
  chg('staff cannot redirect an order', 'DENY', STAFF, 'orders/o1', { userId: 'other', addressLine1: '1 A St' }, { userId: 'other', addressLine1: '2 B St' }),
  chg('staff cannot change what an order costs', 'DENY', STAFF, 'orders/o1', { userId: 'other', totalAmount: 90 }, { userId: 'other', totalAmount: 1 }),
  // Deactivated accounts lose VIP products and lab reports at once.
  tc('active VIP reads a VIP product', 'ALLOW', 'product_stock_vip/p1', {}, { isVip: true }, true, {}),
  tc('deactivated VIP cannot read a VIP product', 'DENY', 'product_stock_vip/p1', {}, { isVip: true, isActive: false }, true, {}),
  tc('active customer reads own lab report', 'ALLOW', 'lab_reports/r1', {}, CUST, true, { uid: 'u1' }),
  tc('deactivated customer cannot read own lab report', 'DENY', 'lab_reports/r1', {}, { isActive: false }, true, { uid: 'u1' }),
  // Page views cannot be back-dated.
  visit('page view dated now is accepted', 'ALLOW', NOW),
  visit('page view back-dated a week is refused', 'DENY', '2026-12-11T20:00:00Z'),
];
const res = await fetch(`https://firebaserules.googleapis.com/v1/projects/${sa.project_id}:test`, {
  method: 'POST', headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: rules }] }, testSuite: { testCases: cases.map(({ name, ...c }) => c) } }),
});
const out = await res.json();
if (!res.ok) { console.log(JSON.stringify(out).slice(0, 2000)); process.exit(1); }
if (out.issues?.length) console.log('ISSUES', JSON.stringify(out.issues).slice(0, 1500));
let fail = 0;
(out.testResults || []).forEach((r, i) => { const ok = r.state === 'SUCCESS'; if (!ok) fail++; console.log(ok ? 'PASS' : 'FAIL', cases[i].name, ok ? '' : JSON.stringify(r).slice(0, 400)); });
console.log(`${cases.length - fail}/${cases.length} passed`); process.exit(fail ? 1 : 0);
