-- Composite indexes for fast filtered reads on Cloudflare D1
CREATE INDEX IF NOT EXISTS idx_venues_moderation_state ON venues(moderation_status, state);
CREATE INDEX IF NOT EXISTS idx_venues_origin_moderation ON venues(origin, moderation_status);
CREATE INDEX IF NOT EXISTS idx_bands_state_sort ON bands(state, sort_order);
CREATE INDEX IF NOT EXISTS idx_band_gigs_band_id ON band_gigs(band_id);
CREATE INDEX IF NOT EXISTS idx_band_gigs_venue_id ON band_gigs(venue_id);
