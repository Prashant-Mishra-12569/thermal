-- Share to see: whoever opens the nearby map is counted there for the next 24 hours.
ALTER TABLE users ADD COLUMN map_pass_at BIGINT;
-- When the user turned sharing off while counted. The map stays closed to them for 24 hours.
ALTER TABLE users ADD COLUMN share_off_at BIGINT;
-- Ghost mode asked for, starting when the 24 hours end. Until then `ghost` stays FALSE, so they still count.
ALTER TABLE users ADD COLUMN ghost_at BIGINT;
