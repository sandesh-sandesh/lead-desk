import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});



test('leads list includes owner name and notes count', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

    const lead = t.db.prepare(`
      INSERT INTO leads (name, email, message, team, owner_id)
      VALUES (?, ?, ?, ?, ?)
    `).run('Test Lead', 'lead@example.com', 'Hello', 'sales', 1);

    t.db.prepare(`
      INSERT INTO notes (lead_id, author_id, body, content)
      VALUES (?, ?, ?, ?)
    `).run(lead.lastInsertRowid, 1, 'First note', 'First note');

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].owner_name, 'User 1');
    assert.equal(res.body[0].notes_count, 1);
  } finally {
    await t.close();
  }
});



test('sales manager can only see sales leads', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'manager', team: 'sales' });

    t.db.prepare(`
      INSERT INTO leads (name, email, message, team)
      VALUES
        ('Sales Lead', 'sales@example.com', 'Sales enquiry', 'sales'),
        ('Accounts Lead', 'accounts@example.com', 'Accounts enquiry', 'accounts')
    `).run();

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].team, 'sales');
  } finally {
    await t.close();
  }
});



test('duplicate enquiry submissions create only one lead and send one email', async () => {
  const t = await startTestServer();

  try {
    const submission = {
      name: 'Test Customer',
      email: 'customer@example.com',
      message: 'Interested in your service',
      submission_id: 'unique-submission-123',
    };

    const first = await t.request('/api/leads', {
      method: 'POST',
      body: submission,
    });

    const second = await t.request('/api/leads', {
      method: 'POST',
      body: submission,
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);

    assert.equal(
      t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n,
      1,
    );

    assert.equal(
      t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n,
      1,
    );
  } finally {
    await t.close();
  }
});
