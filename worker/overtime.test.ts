import { describe, expect, it } from 'vitest';
import { overtimeByEmployee } from './overtime';

describe('overtimeByEmployee', () => {
  it('adds up hours and days per employee, most hours first, matching by employee id', () => {
    const rows = [
      { employee_id: 'E1', name: 'Ahmed', date: '2026-12-01', hours: 2 },
      { employee_id: 'E2', name: 'Bilal', date: '2026-12-01', hours: 3 },
      { employee_id: 'E1', name: 'Ahmed Ali', date: '2026-12-02', hours: 2.5 },
      { employee_id: 'e1 ', name: 'Ahmed', date: '2026-12-02', hours: 1 },
    ];
    expect(overtimeByEmployee(rows)).toEqual([
      { employee_id: 'E1', name: 'Ahmed', hours: 5.5, days: 2 },
      { employee_id: 'E2', name: 'Bilal', hours: 3, days: 1 },
    ]);
  });
});
