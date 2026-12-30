// Read-only check of the customer upload rules in storage.rules.
// Runs the test cases through the Firebase Rules test API — nothing is deployed.
// Usage: node scripts/test-storage-rules.mjs  (needs FIREBASE_SERVICE_ACCOUNT_JSON)
import { cert } from 'firebase-admin/app';
import { readFileSync } from 'fs';
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
const { access_token } = await cert(sa).getAccessToken();
const rules = readFileSync('storage.rules', 'utf8');
const doc = '/databases/(default)/documents/customers/u1';
const tc = (name, expectation, method, customer, owner = 'u1') => ({
  name, expectation,
  request: { auth: { uid: 'u1', token: {} }, path: `/b/bucket/o/users/${owner}/lab_reports/a.pdf`, method,
    ...(method === 'create' ? { resource: { size: 100 } } : {}) },
  functionMocks: [
    { function: 'firestore.exists', args: [{ exactValue: doc }], result: { value: true } },
    { function: 'firestore.get', args: [{ exactValue: doc }], result: { value: { data: customer } } },
  ],
});
const cases = ['get', 'create', 'delete'].flatMap((m) => [
  tc(`owner can ${m} own upload`, 'ALLOW', m, {}),
  tc(`deactivated owner cannot ${m} own upload`, 'DENY', m, { isActive: false }),
  tc(`customer cannot ${m} someone else's upload`, 'DENY', m, {}, 'u2'),
]);
const res = await fetch(`https://firebaserules.googleapis.com/v1/projects/${sa.project_id}:test`, {
  method: 'POST', headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ source: { files: [{ name: 'storage.rules', content: rules }] }, testSuite: { testCases: cases.map(({ name, ...c }) => c) } }),
});
const out = await res.json();
if (!res.ok || out.issues?.length) {
  console.error(JSON.stringify(out.issues ?? out.error));
  process.exit(1);
}
let failed = 0;
cases.forEach((c, i) => {
  const ok = out.testResults?.[i]?.state === 'SUCCESS';
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}`);
});
console.log(`${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
