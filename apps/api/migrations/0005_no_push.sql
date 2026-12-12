-- The phone looks for alerts by itself. The server never needs to know who wants them.
ALTER TABLE users
  DROP COLUMN push_token,
  DROP COLUMN notif_spikes,
  DROP COLUMN notif_rooms,
  DROP COLUMN pushes_today,
  DROP COLUMN pushes_day;

DROP TABLE spikes_sent;
