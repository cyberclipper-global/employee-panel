// Employee Find businesses: who may take a business, phone masking, categories in step with the admin panel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const m = await import('../../lib/crm/finder.js');
const { phoneView } = await import('../../lib/crm/taskLeads.js');

test('claim state', () => {
  assert.equal(m.claimState(null, 'e1'), 'unknown');
  assert.equal(m.claimState({ assignedTo: 'e1' }, 'e1'), 'mine');
  assert.equal(m.claimState({ assignedTo: 'e2' }, 'e1'), 'taken');
  assert.equal(m.claimState({ leadId: 'L1' }, 'e1'), 'lead');
  assert.equal(m.claimState({ assignedTo: null, leadId: null }, 'e1'), 'free');
});

test('employees only see masked phones', () => {
  const v = phoneView('+91 98765 43210');
  assert.ok(!v.phoneMasked.includes('98765'));
  assert.ok(v.phoneMasked.endsWith('10'));
  assert.equal(phoneView('').phoneMasked, '');
});

test('searches are recorded as the employee', () => {
  assert.deepEqual(m.finderActor({ type: 'employee', id: 'e1', name: 'Asha' }), { id: 'e1', name: 'Asha', type: 'employee' });
  assert.equal(m.finderActor({}).type, 'admin');
});

test('business types match the admin panel', () => {
  const admin = '../cyberclipper-admin-panel/lib/crm/osm.js';
  if (!fs.existsSync(admin)) return;
  const values = [...fs.readFileSync(admin, 'utf8').matchAll(/\{ value: '([^']+)', label: '([^']+)'/g)].map((x) => `${x[1]}|${x[2]}`);
  assert.deepEqual(m.CATEGORIES.map((c) => `${c.value}|${c.label}`), values);
});

test('search input is validated like the admin panel', () => {
  assert.throws(() => m.sanitizeGoogleSearch({ city: 'P' }), /city or area/);
  const q = m.sanitizeGoogleSearch({ city: 'Baner, Pune', category: 'cafe' });
  assert.match(q.textQuery, /in Baner, Pune$/);
  assert.equal(m.placeOf('Baner, Pune').city, 'Pune');
});
