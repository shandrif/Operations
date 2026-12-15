-- HM weeks run Sunday to Saturday. Weeks were first stored by their ISO Monday;
-- each one moves back a day to its Sunday (same week number in 2024–2026).
UPDATE roastery_weeks SET week_start = date(week_start, '-1 day') WHERE strftime('%w', week_start) = '1';
