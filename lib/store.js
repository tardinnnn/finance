import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const defaultDb = () => ({
  users: [],
  sessions: [],
  workspaces: [],
  pendencies: [],
  transactions: [],
  activities: [],
  records: [],
  notifications: [],
});

export class Store {
  constructor(dbPath, legacyJsonPath = '') {
    this.filePath = dbPath;
    this.legacyJsonPath = legacyJsonPath;
    this.db = defaultDb();
    if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.sqlite = new DatabaseSync(dbPath);
    this.sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.createSchema();
    this.prepareStatements();
    this.load();
  }

  createSchema() {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, user_id TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pendencies (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, status TEXT, due_at TEXT, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS transactions (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, pendency_id TEXT, kind TEXT, date TEXT, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activities (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, pendency_id TEXT, created_at TEXT, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT, created_at TEXT, updated_at TEXT, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, dedupe_key TEXT, read_at TEXT, created_at TEXT, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS idx_pendencies_workspace ON pendencies(workspace_id, due_at);
      CREATE INDEX IF NOT EXISTS idx_transactions_workspace ON transactions(workspace_id, date);
      CREATE INDEX IF NOT EXISTS idx_records_workspace_kind ON records(workspace_id, kind, updated_at);
      CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, workspace_id, read_at);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;
    `);
  }

  prepareStatements() {
    this.stmts = {
      users: this.sqlite.prepare(`INSERT INTO users(id,email,data) VALUES(?,?,?)
        ON CONFLICT(id) DO UPDATE SET email=excluded.email,data=excluded.data`),
      sessions: this.sqlite.prepare(`INSERT INTO sessions(id,token_hash,user_id,data) VALUES(?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,user_id=excluded.user_id,data=excluded.data`),
      workspaces: this.sqlite.prepare(`INSERT INTO workspaces(id,data) VALUES(?,?)
        ON CONFLICT(id) DO UPDATE SET data=excluded.data`),
      pendencies: this.sqlite.prepare(`INSERT INTO pendencies(id,workspace_id,status,due_at,data) VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET workspace_id=excluded.workspace_id,status=excluded.status,due_at=excluded.due_at,data=excluded.data`),
      transactions: this.sqlite.prepare(`INSERT INTO transactions(id,workspace_id,pendency_id,kind,date,data) VALUES(?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET workspace_id=excluded.workspace_id,pendency_id=excluded.pendency_id,kind=excluded.kind,date=excluded.date,data=excluded.data`),
      activities: this.sqlite.prepare(`INSERT INTO activities(id,workspace_id,pendency_id,created_at,data) VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET workspace_id=excluded.workspace_id,pendency_id=excluded.pendency_id,created_at=excluded.created_at,data=excluded.data`),
      records: this.sqlite.prepare(`INSERT INTO records(id,workspace_id,kind,title,created_at,updated_at,data) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET workspace_id=excluded.workspace_id,kind=excluded.kind,title=excluded.title,created_at=excluded.created_at,updated_at=excluded.updated_at,data=excluded.data`),
      notifications: this.sqlite.prepare(`INSERT INTO notifications(id,workspace_id,user_id,kind,dedupe_key,read_at,created_at,data) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET workspace_id=excluded.workspace_id,user_id=excluded.user_id,kind=excluded.kind,dedupe_key=excluded.dedupe_key,read_at=excluded.read_at,created_at=excluded.created_at,data=excluded.data`),
    };
  }

  loadCollection(table, orderBy = 'rowid ASC') {
    const rows = this.sqlite.prepare(`SELECT data FROM ${table} ORDER BY ${orderBy}`).all();
    return rows.map((row) => JSON.parse(row.data));
  }

  isEmpty() {
    const row = this.sqlite.prepare('SELECT COUNT(*) AS total FROM users').get();
    return !row?.total;
  }

  load() {
    if (!this.isEmpty()) {
      this.db = {
        users: this.loadCollection('users'),
        sessions: this.loadCollection('sessions'),
        workspaces: this.loadCollection('workspaces'),
        pendencies: this.loadCollection('pendencies', "json_extract(data, '$.createdAt') DESC"),
        transactions: this.loadCollection('transactions', "json_extract(data, '$.createdAt') DESC"),
        activities: this.loadCollection('activities', 'created_at DESC'),
        records: this.loadCollection('records', 'updated_at DESC'),
        notifications: this.loadCollection('notifications', 'created_at DESC'),
      };
      return;
    }

    this.db = defaultDb();
    if (this.legacyJsonPath && fs.existsSync(this.legacyJsonPath)) {
      const raw = fs.readFileSync(this.legacyJsonPath, 'utf8').trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        this.db = { ...defaultDb(), ...parsed };
        this.save();
        this.sqlite.prepare("INSERT INTO meta(key,value) VALUES('migrated_from_json',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
          .run(this.legacyJsonPath);
      }
    }
  }

  deleteStale(table, items) {
    const current = new Set(items.map((item) => item.id));
    const rows = this.sqlite.prepare(`SELECT id FROM ${table}`).all();
    const stmt = this.sqlite.prepare(`DELETE FROM ${table} WHERE id = ?`);
    for (const row of rows) if (!current.has(row.id)) stmt.run(row.id);
  }

  save() {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      this.deleteStale('users', this.db.users);
      for (const u of this.db.users) this.stmts.users.run(u.id, u.email, JSON.stringify(u));

      this.deleteStale('sessions', this.db.sessions);
      for (const s of this.db.sessions) this.stmts.sessions.run(s.id, s.tokenHash, s.userId, JSON.stringify(s));

      this.deleteStale('workspaces', this.db.workspaces);
      for (const w of this.db.workspaces) this.stmts.workspaces.run(w.id, JSON.stringify(w));

      this.deleteStale('pendencies', this.db.pendencies);
      for (const p of this.db.pendencies) {
        this.stmts.pendencies.run(p.id, p.workspaceId, p.status || '', p.dueAt || '', JSON.stringify(p));
      }

      this.deleteStale('transactions', this.db.transactions);
      for (const t of this.db.transactions) {
        this.stmts.transactions.run(t.id, t.workspaceId, t.pendencyId || null, t.kind || '', t.date || '', JSON.stringify(t));
      }

      this.deleteStale('activities', this.db.activities);
      for (const a of this.db.activities) {
        this.stmts.activities.run(a.id, a.workspaceId, a.pendencyId || null, a.createdAt || '', JSON.stringify(a));
      }

      this.deleteStale('records', this.db.records || []);
      for (const r of this.db.records || []) {
        this.stmts.records.run(r.id, r.workspaceId, r.kind, r.title || '', r.createdAt || '', r.updatedAt || '', JSON.stringify(r));
      }

      this.deleteStale('notifications', this.db.notifications || []);
      for (const n of this.db.notifications || []) {
        this.stmts.notifications.run(n.id, n.workspaceId, n.userId, n.kind, n.dedupeKey || null, n.readAt || null, n.createdAt || '', JSON.stringify(n));
      }

      this.sqlite.exec('COMMIT');
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  close() {
    this.sqlite.close();
  }

  id() {
    return crypto.randomUUID();
  }

  now() {
    return new Date().toISOString();
  }

  activity({ workspaceId, pendencyId = null, userId, userName, action, details = '' }) {
    const item = {
      id: this.id(),
      workspaceId,
      pendencyId,
      userId: userId || null,
      userName: userName || 'Usuário',
      action,
      details,
      createdAt: this.now(),
    };
    this.db.activities.unshift(item);
    return item;
  }
}
