CREATE TABLE IF NOT EXISTS special_events (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  date TEXT NOT NULL,
  end_date TEXT,
  state TEXT NOT NULL,
  venue_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_special_events_date ON special_events(date);
CREATE INDEX IF NOT EXISTS idx_special_events_state_date ON special_events(state, date);
CREATE INDEX IF NOT EXISTS idx_special_events_venue ON special_events(venue_id);
