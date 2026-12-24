
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { runDigest } from '../server/lib/digest.js';

test('daily digest includes leads submitted late at night in IST', async () => {
  const db = openDb(':memory:');
  migrate(db);

  const mailer = {
    async send() {},
  };

  // 9 AM IST on December 24, 2026.
  const now = new Date('2026-12-24T03:30:00.000Z');

  // 11:45 PM IST on December 23.
  db.prepare(`
    INSERT INTO leads (name, email, message, team, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    'Late Night Lead',
    'late@example.com',
    'Submitted late at night',
    'sales',
    '2026-12-23T18:15:00.000Z',
  );

  const result = await runDigest(db, mailer, now);

  assert.equal(result.date, '2026-12-23');
  assert.equal(result.count, 1);
  assert.equal(result.leads[0].name, 'Late Night Lead');

  db.close();
});


test('digest includes leads submitted shortly after midnight IST on the previous day boundary', async () => {
  const db = openDb(':memory:');
  migrate(db);

  const mailer = { async send() {} };

  const now = new Date('2026-12-24T03:30:00.000Z');

  db.prepare(`
    INSERT INTO leads (name, email, message, team, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    'Boundary Lead',
    'boundary@example.com',
    'Submitted near the IST day boundary',
    'sales',
    '2026-12-22T18:45:00.000Z'
  );

  const result = await runDigest(db, mailer, now);

  assert.equal(result.date, '2026-12-23');
  assert.equal(result.count, 1);

  db.close();
});