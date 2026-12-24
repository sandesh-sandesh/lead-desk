
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';

test('daily lead count is consistent across separate app instances', async () => {
  const db = openDb(':memory:');
  migrate(db);

  const fixedTime = '2026-12-24T03:30:00.000Z';
  const clock = () => new Date(fixedTime);
  const mailer = { async send() {} };

  const app1 = createApp({ db, mailer, clock });
  const app2 = createApp({ db, mailer, clock });

  const server1 = await new Promise((resolve) => {
    const server = app1.listen(0, () => resolve(server));
  });

  const server2 = await new Promise((resolve) => {
    const server = app2.listen(0, () => resolve(server));
  });

  const url1 = `http://127.0.0.1:${server1.address().port}`;
  const url2 = `http://127.0.0.1:${server2.address().port}`;

  try {
    const submission = await fetch(`${url1}/api/leads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Lead',
        email: 'test@example.com',
        message: 'Testing shared counter',
      }),
    });

    assert.equal(submission.status, 201);

    // Use the same fixed timestamp as the application clock.
    db.prepare(`
      UPDATE leads
      SET created_at = ?
      WHERE id = ?
    `).run(fixedTime, (await submission.json()).id);

    const response = await fetch(`${url2}/api/stats`);
    const stats = await response.json();

    assert.equal(stats.leadsToday, 1);
  } finally {
    await Promise.all([
      new Promise((resolve) => server1.close(resolve)),
      new Promise((resolve) => server2.close(resolve)),
    ]);
    db.close();
  }
});
