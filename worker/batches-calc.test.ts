import { describe, expect, it } from 'vitest';
import { summarise, type Batch, type LabourDay, type Machine, type MachineDay } from './batches-calc';

const machines: Machine[] = [
  { id: 1, name: 'Loring S70', batch_capacity_kg: 70, batches_per_hour: 3 },
  { id: 2, name: 'Probat', batch_capacity_kg: 120, batches_per_hour: 2 },
];
const b = (machine_id: number, bean: string, green_kg: number | null, roasted_kg: number | null, rejected = 0, date = '2026-12-13'): Batch => ({ date, machine_id, bean, green_kg, roasted_kg, rejected });

describe('summarise', () => {
  const batches = [b(1, 'Guji', 70, 59.5), b(1, 'Guji', 70, 60.5), b(1, 'Lobo', 60, 51, 1), b(2, 'Lobo', 120, 102)];
  const days: MachineDay[] = [
    { date: '2026-12-13', machine_id: 1, planned_hours: 8, running_hours: 2, downtime_hours: 0 },
    { date: '2026-12-13', machine_id: 2, planned_hours: 8, running_hours: null, downtime_hours: 1 },
  ];
  const labour: LabourDay[] = [{ date: '2026-12-13', people: 3, labour_hours: 9 }];
  const s = summarise(machines, days, batches, labour);

  it('totals each machine', () => {
    const l = s.machines.find((m) => m.machine_id === 1)!;
    expect(l.batches).toBe(3);
    expect(l.rejected).toBe(1);
    expect(l.green_kg).toBe(200);
    expect(l.roasted_kg).toBe(171);
    expect(l.loss_pct).toBeCloseTo(14.5);
    expect(l.kg_per_machine_hour).toBeCloseTo(85.5); // 171 kg / 2 running hours
    expect(l.utilisation_pct).toBeCloseTo(12.5); // 3 batches / (3 per hour x 8 planned hours)
    expect(l.fill_pct).toBeCloseTo((200 / 3 / 70) * 100);
  });
  it('leaves a KPI blank when its inputs are missing, never dividing by zero', () => {
    const p = s.machines.find((m) => m.machine_id === 2)!;
    expect(p.kg_per_machine_hour).toBeNull(); // no running hours typed
    expect(p.utilisation_pct).toBeCloseTo(6.25);
    const empty = summarise([{ id: 3, name: 'New', batch_capacity_kg: null, batches_per_hour: null }], [], [], []);
    expect(empty.machines[0]).toMatchObject({ batches: 0, roasted_kg: 0, loss_pct: null, kg_per_machine_hour: null, utilisation_pct: null, fill_pct: null });
    expect(empty.total.kg_per_labour_hour).toBeNull();
  });
  it('totals the whole roastery, with kg per labour hour', () => {
    expect(s.total.batches).toBe(4);
    expect(s.total.roasted_kg).toBe(273);
    expect(s.total.kg_per_labour_hour).toBeCloseTo(273 / 9);
    expect(s.total.labour_hours).toBe(9);
    // whole-roastery kg per machine hour only counts machines with running hours typed
    expect(s.total.kg_per_machine_hour).toBeCloseTo(171 / 2);
    expect(s.total.utilisation_pct).toBeCloseTo((4 / (24 + 16)) * 100);
  });
  it('per-hour KPIs only count batches on days whose hours were entered', () => {
    const two = [b(1, 'A', 70, 60, 0, '2026-12-13'), b(1, 'A', 70, 60, 0, '2026-12-14')];
    const t = summarise(machines, [{ date: '2026-12-13', machine_id: 1, planned_hours: 1, running_hours: 2, downtime_hours: null }], two, [{ date: '2026-12-14', people: 2, labour_hours: 4 }]);
    expect(t.machines[0].kg_per_machine_hour).toBeCloseTo(30); // only the 13th's 60 kg over its 2 hours
    expect(t.machines[0].utilisation_pct).toBeCloseTo((1 / 3) * 100); // 1 batch on the 13th / (3 x 1 h)
    expect(t.total.kg_per_machine_hour).toBeCloseTo(30);
    expect(t.total.kg_per_labour_hour).toBeCloseTo(15); // only the 14th's 60 kg over its 4 labour hours
  });
  it('loss uses only batches with both weights', () => {
    const t = summarise(machines, [], [b(1, 'A', 100, 85), b(1, 'A', null, 50), b(1, 'A', 70, null)], []);
    expect(t.machines[0].loss_pct).toBeCloseTo(15);
  });
  it('totals each bean type, most roasted first, and each day', () => {
    expect(s.beans).toEqual([
      { bean: 'Lobo', batches: 2, rejected: 1, green_kg: 180, roasted_kg: 153 },
      { bean: 'Guji', batches: 2, rejected: 0, green_kg: 140, roasted_kg: 120 },
    ]);
    expect(s.days).toEqual([{ date: '2026-12-13', batches: 4, roasted_kg: 273, by_machine: { 1: { batches: 3, roasted_kg: 171 }, 2: { batches: 1, roasted_kg: 102 } } }]);
  });
});
