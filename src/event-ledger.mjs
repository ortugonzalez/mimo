import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

// Local inbox groundwork, NOT a job queue or a claim of exactly-once replies.
// Only an ID digest is persisted. Never store numbers or message bodies here.
export class EventLedger {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('CREATE TABLE IF NOT EXISTS inbound_events (id TEXT PRIMARY KEY, received_at INTEGER NOT NULL)');
    this.insert = this.db.prepare('INSERT OR IGNORE INTO inbound_events VALUES (?, ?)');
  }
  acceptVerified(id) {
    if (typeof id !== 'string' || !id || id.length > 256) throw new Error('Invalid event ID.');
    const digest = createHash('sha256').update(id).digest('hex');
    return this.insert.run(digest, Date.now()).changes === 1;
  }
  close() { this.db.close(); }
}
