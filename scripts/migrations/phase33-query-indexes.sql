CREATE INDEX IF NOT EXISTS idx_attendance_player ON match_attendances(player_id);
CREATE INDEX IF NOT EXISTS idx_attendance_receipts ON match_attendances(match_id, paid, attended, amount) WHERE paid <> 0;
CREATE INDEX IF NOT EXISTS idx_club_posts_date ON club_posts(published_date);
CREATE INDEX IF NOT EXISTS idx_club_posts_slug ON club_posts(slug);
CREATE INDEX IF NOT EXISTS idx_sponsors_active_order ON sponsors(is_active, sort_order);
