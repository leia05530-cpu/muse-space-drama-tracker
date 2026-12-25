DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE shows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'drama',
  status TEXT NOT NULL DEFAULT 'watching',
  watched INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  next_date TEXT,
  update_note TEXT NOT NULL DEFAULT '',
  has_new INTEGER NOT NULL DEFAULT 0,
  rating INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'red',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
