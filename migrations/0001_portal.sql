CREATE TABLE cases (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
  court TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL, password TEXT NOT NULL
);
CREATE TABLE updates (
  id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id),
  date TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL
);
CREATE INDEX updates_case_date ON updates(case_id, date DESC, id DESC);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, expires INTEGER NOT NULL, admin INTEGER NOT NULL,
  case_id INTEGER REFERENCES cases(id), credential TEXT NOT NULL
);
CREATE INDEX sessions_expires ON sessions(expires);
