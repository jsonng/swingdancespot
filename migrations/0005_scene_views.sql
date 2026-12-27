-- 30-day state & city view tracking (display only on /stats; not used in scene ranking).
-- One row per visitor hash + target + hour bucket (reload dedupe via PRIMARY KEY + INSERT OR IGNORE).
-- visitor_hash is SHA-256(daily salt | IP | User-Agent); no raw IP or User-Agent is stored.
CREATE TABLE IF NOT EXISTS scene_view_hits (
  visitor_hash TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('state', 'city')),
  target_key TEXT NOT NULL,
  hour_bucket INTEGER NOT NULL,
  viewed_on TEXT NOT NULL,
  PRIMARY KEY (visitor_hash, target_type, target_key, hour_bucket)
);
CREATE INDEX IF NOT EXISTS idx_scene_view_hits_day ON scene_view_hits (viewed_on, target_type, target_key);
