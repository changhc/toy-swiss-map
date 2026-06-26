'use strict';
const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// ── Config ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'db', 'submissions.db');
const COOKIE_NAME = 'sid';
const COOKIE_MAX_AGE = 365 * 24 * 3600; // 1 year in seconds

// ── Postcode lookup ───────────────────────────────────────────────────────────
const POSTCODES = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'ch_postcodes.json'), 'utf8')
);
console.log(POSTCODES)

// ── Database ──────────────────────────────────────────────────────────────────
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS submissions (
    postcode    TEXT NOT NULL,
    session_id  TEXT NOT NULL,
    submitted_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    UNIQUE(postcode, session_id)
  );
  CREATE TABLE IF NOT EXISTS counts (
    postcode TEXT PRIMARY KEY,
    count    INTEGER NOT NULL DEFAULT 0
  );
`);

const stmtCountGet = db.prepare('SELECT count FROM counts WHERE postcode = ?');
const stmtCountUpsert = db.prepare(`
  INSERT INTO counts(postcode, count) VALUES(?, 1)
  ON CONFLICT(postcode) DO UPDATE SET count = count + 1
`);
const stmtInsertSub = db.prepare(`
  INSERT INTO submissions(postcode, session_id) VALUES(?, ?)
`);
const stmtCountAll = db.prepare('SELECT postcode, count FROM counts');

// ── Express ───────────────────────────────────────────────────────────────────
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// Middleware: ensure every visitor has a session cookie
app.use((req, res, next) => {
  if (!req.cookies[COOKIE_NAME]) {
    const sid = crypto.randomUUID();
    res.cookie(COOKIE_NAME, sid, {
      maxAge: COOKIE_MAX_AGE * 1000,
      httpOnly: true,
      sameSite: 'lax',
    });
    req.sessionId = sid;
  } else {
    req.sessionId = req.cookies[COOKIE_NAME];
  }
  next();
});

// POST /api/submit
app.post('/api/submit', (req, res) => {
  const { postcode } = req.body || {};
  if (!postcode || !/^\d{4}$/.test(postcode)) {
    return res.status(400).json({ error: 'Invalid postcode. Must be 4 digits.' });
  }
  const code = parseInt(postcode, 10);
  if (code < 1000 || code > 9999) {
    return res.status(400).json({ error: 'Postcode must be between 1000 and 9999.' });
  }

  const sid = req.sessionId;
  try {
    stmtInsertSub.run(postcode, sid);
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      const row = stmtCountGet.get(postcode);
      return res.status(409).json({ already: true, count: row ? row.count : 0 });
    }
    throw e;
  }

  stmtCountUpsert.run(postcode);
  const row = stmtCountGet.get(postcode);
  console.log(typeof (postcode))
  const meta = POSTCODES[postcode] || null;
  console.log(meta)
  return res.json({ success: true, postcode, count: row.count, meta });
});

// GET /api/me – has this session submitted anything?
app.get('/api/me', (req, res) => {
  const sid = req.sessionId;
  const row = db.prepare('SELECT 1 FROM submissions WHERE session_id = ? LIMIT 1').get(sid);
  res.json({ submitted: !!row });
});

// GET /api/submissions – all aggregated data for map
app.get('/api/submissions', (req, res) => {
  const rows = stmtCountAll.all();
  const result = rows
    .map(r => {
      const meta = POSTCODES[r.postcode];
      if (!meta) return null;
      return { postcode: r.postcode, count: r.count, ...meta };
    })
    .filter(Boolean);
  res.json(result);
});

app.listen(PORT, '0.0.0.0', () => console.log(`Swiss Postcode Map running on http://localhost:${PORT}`));
