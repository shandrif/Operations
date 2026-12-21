-- Warehouse stock alert email: items near stockout and high-priority items, after each On Hand upload.
-- Sent to the Warehouse manager; existing admins start with it off and can turn it on under Account.
ALTER TABLE users ADD COLUMN notify_wh_alerts INTEGER NOT NULL DEFAULT 1;
UPDATE users SET notify_wh_alerts = 0 WHERE role = 'admin';
