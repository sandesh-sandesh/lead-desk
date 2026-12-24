
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';

test('migration preserves existing note text in content', () => {
  const sourceDir = join(
    dirname(fileURLToPath(import.meta.url)),
    '../server/migrations'
  );
  const tempDir = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  const db = openDb(':memory:');

  try {
    // First apply migrations 001 and 002 only.
    for (const file of ['001_init.sql', '002_notes.sql']) {
      cpSync(join(sourceDir, file), join(tempDir, file));
    }
    migrate(db, tempDir);

    // Create a user, lead, and an old-style note.
    const user = db.prepare(`
      INSERT INTO users (name, email, role, team)
      VALUES ('Test User', 'test@example.com', 'admin', 'sales')
    `).run();

    const lead = db.prepare(`
      INSERT INTO leads (name, email, message, team)
      VALUES ('Test Lead', 'lead@example.com', 'Hello', 'sales')
    `).run();

    db.prepare(`
      INSERT INTO notes (lead_id, author_id, body)
      VALUES (?, ?, ?)
    `).run(lead.lastInsertRowid, user.lastInsertRowid, 'Important existing note');

    for (const file of ['003_notes_content.sql', '004_backfill_note_content.sql']) {
      cpSync(join(sourceDir, file), join(tempDir, file));
    }
    migrate(db, tempDir);

    const note = db.prepare('SELECT body, content FROM notes').get();

    assert.equal(note.content, 'Important existing note');
    assert.equal(note.body, 'Important existing note');
  } finally {
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  }
});
