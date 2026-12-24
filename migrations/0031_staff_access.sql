-- Staff accounts: like a department's manager, but limited to some tabs.
-- sections is a JSON list of tab keys (see worker/access.ts). NULL = the whole department.
ALTER TABLE users ADD COLUMN sections TEXT;

-- Still one active manager per department; staff do not count.
DROP INDEX users_one_manager_per_dept;
CREATE UNIQUE INDEX users_one_manager_per_dept
  ON users(department_id) WHERE role = 'manager' AND active = 1 AND sections IS NULL;
