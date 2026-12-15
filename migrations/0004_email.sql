-- Email notifications. Each user picks which roastery emails they get (all on by default).
ALTER TABLE users ADD COLUMN notify_weekly INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_low_stock INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_orders INTEGER NOT NULL DEFAULT 1;

-- Keys of alerts already sent, so each one goes out once:
--   low:<group id>          while that group stays under 7 days on hand
--   eta:<order id>:<date>   the reminder for one arrival date
--   weekly:<sunday>         the weekly report for that week
CREATE TABLE email_state (
  key TEXT PRIMARY KEY,
  at  TEXT NOT NULL DEFAULT (datetime('now'))
);
