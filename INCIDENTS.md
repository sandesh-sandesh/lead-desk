# Incident 5: Existing lead notes appear empty

**Symptom**

After the latest database migration, existing notes appeared empty because the application reads the new `content` column.

**Root cause**

Migration `003_notes_content.sql` added the `content` column but used:

```sql
UPDATE notes SET content = body WHERE content IS NOT NULL;
```

Newly added `content` values are `NULL`, so the condition prevented existing note text from being copied.

**Fix**

Added migration `004_backfill_note_content.sql`:

```sql
UPDATE notes
SET content = body
WHERE content IS NULL;
```

This preserves existing note text while keeping the original `body` column intact.

**Regression test**

Added `test/notes-migration.test.js`. The test creates an existing note using the old schema, applies migrations 003 and 004, and verifies that the original text is present in `content`.

Verified that the test fails without migration 004 and passes with it.

**Verification**

`npm test` — 6 tests passed, 0 failed.


# Incident 1: Late-night leads missing from daily digest

**Symptom**

Leads submitted near the IST calendar-day boundary could be excluded from the next morning's daily summary.

**Root cause**

In `server/lib/digest.js`, the start of the digest window was created using:

```js
new Date(`${ymd}T00:00:00`)
```

This interpreted midnight using the server's local timezone. When the server ran in UTC, the query used the wrong start time for the previous IST calendar day.

**Fix**

Changed `digestWindow()` to construct both the start and end timestamps explicitly with the `+05:30` IST offset.

**Regression tests**

Added boundary coverage in `test/digest.test.js` for a lead submitted shortly after midnight IST.

The boundary test failed under UTC before the fix and passed after the fix.

**Verification**

- UTC: 2 digest tests passed.
- Asia/Kolkata: 2 digest tests passed.
- `npm test`: 7 tests passed, 0 failed.


# Incident 2: Dashboard lead counter resets unexpectedly

**Symptom**

The Leads Today counter sometimes dropped to zero or displayed inconsistent values on the live site.

**Root cause**

The counter was stored in JavaScript memory using `leadsToday` and `counterDay` variables inside `createApp()`.

Production runs multiple AWS Lambda instances. Each instance has separate memory, and instances can be restarted or shut down. Therefore, each instance maintained a different counter.

**Fix**

Removed the in-memory counter and changed the `/api/stats` endpoint to calculate the number of leads directly from the shared database.

The query uses explicit IST calendar-day boundaries.

**Regression test**

Added `test/stats.test.js`, which starts two separate application instances sharing the same database.

The test creates a lead through the first instance and checks the count through the second instance.

The test failed before the fix (`0` instead of `1`) and passed after the fix.

**Verification**

`npm test` — 8 tests passed, 0 failed.


# Incident 3: Leads list takes several seconds to load

**Symptom**

The leads list became slow as the number of leads increased.

**Root cause**

The `GET /api/leads` endpoint used an N+1 query pattern. It first fetched all leads, then executed additional database queries for each lead to retrieve its owner name and note count.

With hundreds of leads, this resulted in hundreds of unnecessary database queries.

**Fix**

Replaced the repeated queries with a single SQL query using `LEFT JOIN`, `COUNT(notes.id)`, and `GROUP BY`.

The existing lead access conditions were preserved.

**Regression test**

Added a test in `test/leads.test.js` verifying that the endpoint returns the correct owner name and note count.

**Verification**

`npm test` — 9 tests passed, 0 failed.


# Incident 4: Sales managers can see Accounts leads

**Symptom**

A Sales manager could view leads belonging to the Accounts team.

**Root cause**

In `server/lib/access.js`, both admins and managers were assigned the unrestricted SQL condition `1 = 1`.

This allowed managers to see leads from every team.

**Fix**

Separated the admin and manager permission rules.

- Admins retain access to all leads.
- Managers can access leads belonging only to their own team.
- Members retain their existing team and ownership restrictions.

**Regression test**

Added a test in `test/leads.test.js` that creates a Sales lead and an Accounts lead, then verifies that a Sales manager can only see the Sales lead.

The test failed before the fix and passed after the fix.

**Verification**

`npm test` — 10 tests passed, 0 failed.


## Bug 6: Duplicate enquiry submissions

**Root cause:** The public enquiry endpoint did not use the existing `submission_id` field to identify repeated submissions. Each request created a new lead and sent another thank-you email, even when the same form submission was sent multiple times.

**Fix:** Added a partial unique index on `leads.submission_id` through migration `005_unique_submission_id.sql`. Updated the enquiry endpoint to insert the lead before sending the thank-you email. If the submission ID already exists, the endpoint returns the existing lead ID without creating another lead or sending another email. Requests without a submission ID remain supported.

**Test:** Added a duplicate-submission test that submits the same enquiry twice and verifies that only one lead and one outbox email are created.

**Verification:** `npm test` — all 11 tests passed.

**Production deployment note:** Migration `005_unique_submission_id.sql` creates a partial unique index on non-null submission IDs. The local database was checked and contained no duplicate non-null submission IDs. Production database access was not provided, so production duplicate verification and migration execution have not been performed. Before deployment, the production operator must check for existing duplicate submission IDs, resolve any conflicts, and then apply migration 005. Production deployment has not been independently verified.
