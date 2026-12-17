import { describe, expect, it } from 'vitest';
import { batchRates, summarise, type Batch, type Machine, type MachineDay } from './batches-calc';

const machines: Machine[] = [
  { id: 1, name: 'Loring S70', batch_capacity_kg: 70, minutes_per_batch: 20, staff: 2 },
  { id: 2, name: 'Probat', batch_capacity_kg: 120, minutes_per_batch: 30, staff: null },
];
// Each batch carries the minutes and staff it was saved with (here the machine's standard at the time).
const std: Record<number, { minutes: number; staff: number | null }> = { 1: { minutes: 20, staff: 2 }, 2: { minutes: 30, staff: null }, 3: { minutes: 0, staff: null } };
const b = (machine_id: number, bean: string, green_kg: number | null, roasted_kg: number | null, rejected = 0, date = '2026-12-13'): Batch => ({
  date, machine_id, bean, green_kg, roasted_kg, rejected, minutes: std[machine_id].minutes || null, staff: std[machine_id].staff,
});

describe('summarise', () => {
  const batches = [b(1, 'Guji', 70, 59.5), b(1, 'Guji', 70, 60.5), b(1, 'Lobo', 60, 51, 1), b(2, 'Lobo', 120, 102)];
  const days: MachineDay[] = [
    { date: '2026-12-13', machine_id: 1, planned_hours: 8, running_hours: 2, downtime_hours: 0 },
    { date: '2026-12-13', machine_id: 2, planned_hours: 8, running_hours: null, downtime_hours: 1 },
  ];
  const s = summarise(machines, days, batches);

  it('totals each machine', () => {
    const l = s.machines.find((m) => m.machine_id === 1)!;
    expect(l.batches).toBe(3);
    expect(l.rejected).toBe(1);
    expect(l.green_kg).toBe(200);
    expect(l.roasted_kg).toBe(171);
    expect(l.loss_pct).toBeCloseTo(14.5);
    expect(l.batch_hours).toBeCloseTo(1); // 3 batches x 20 minutes
    expect(l.kg_per_machine_hour).toBeCloseTo(171); // 171 kg / 1 hour of roasting
    expect(l.labour_hours).toBeCloseTo(2); // 1 hour x 2 staff
    expect(l.kg_per_labour_hour).toBeCloseTo(85.5);
    expect(l.utilisation_pct).toBeCloseTo(12.5); // 1 hour of roasting / 8 planned hours
    expect(l.fill_pct).toBeCloseTo((200 / 3 / 70) * 100);
  });
  it('leaves a KPI blank when its inputs are missing, never dividing by zero', () => {
    const p = s.machines.find((m) => m.machine_id === 2)!;
    expect(p.kg_per_machine_hour).toBeCloseTo(204); // 102 kg in 30 minutes
    expect(p.kg_per_labour_hour).toBeNull(); // no staff set on the Probat
    expect(p.utilisation_pct).toBeCloseTo(6.25); // 30 minutes / 8 planned hours
    const empty = summarise([{ id: 3, name: 'New', batch_capacity_kg: null, minutes_per_batch: null, staff: null }], [], [b(3, 'A', 70, 60)]);
    expect(empty.machines[0]).toMatchObject({ batches: 1, roasted_kg: 60, batch_hours: 0, kg_per_machine_hour: null, kg_per_labour_hour: null, utilisation_pct: null, fill_pct: null });
  });
  it('totals the whole roastery: total kg over total hours, each side only from batches that have the input', () => {
    expect(s.total.batches).toBe(4);
    expect(s.total.roasted_kg).toBe(273);
    expect(s.total.batch_hours).toBeCloseTo(1.5);
    expect(s.total.kg_per_machine_hour).toBeCloseTo(273 / 1.5);
    expect(s.total.labour_hours).toBeCloseTo(2); // the Probat batch has no staff, so neither its kg nor its time counts here
    expect(s.total.kg_per_labour_hour).toBeCloseTo(171 / 2);
    expect(s.total.utilisation_pct).toBeCloseTo((1.5 / 16) * 100);
  });
  it("uses each batch's own minutes and staff, never the machine's current standard", () => {
    const own = { ...b(1, 'A', 70, 60), minutes: 15, staff: 3 };
    expect(batchRates(own)).toEqual({ minutes: 15, staff: 3, kg_per_machine_hour: 240, kg_per_labour_hour: 80 });
    expect(batchRates(b(1, 'A', 70, 60))).toEqual({ minutes: 20, staff: 2, kg_per_machine_hour: 180, kg_per_labour_hour: 90 });
    expect(batchRates(b(1, 'A', 70, null)).kg_per_machine_hour).toBeNull(); // not weighed yet
    // saved without minutes or staff: blank, even though the machine now has a standard
    expect(batchRates({ ...b(1, 'A', 70, 60), minutes: null, staff: null })).toEqual({ minutes: null, staff: null, kg_per_machine_hour: null, kg_per_labour_hour: null });
    const changed = summarise([{ ...machines[0], minutes_per_batch: 10, staff: 5 }], [], [b(1, 'A', 70, 60)]);
    const t = summarise(machines, [], [own, b(1, 'A', 70, 60)]);
    expect(t.total.kg_per_machine_hour).toBeCloseTo(120 / (35 / 60));
    expect(t.total.kg_per_labour_hour).toBeCloseTo(120 / (0.75 + 2 / 3));
    expect(changed.total.kg_per_machine_hour).toBeCloseTo(180); // the batch's 20 minutes, not the new 10
  });
  it('capacity used: 0% for a planned day with no batches, and skips a day with a batch that has no time', () => {
    const planned = (date: string): MachineDay => ({ date, machine_id: 1, planned_hours: 8, running_hours: null, downtime_hours: null });
    const t = summarise(machines, [planned('2026-12-13'), planned('2026-12-14')], [{ ...b(1, 'A', 70, 60, 0, '2026-12-14'), minutes: null }]);
    expect(t.machines[0].utilisation_pct).toBe(0); // the 13th: planned, nothing roasted; the 14th is left out
  });
  it('loss uses only batches with both weights', () => {
    const t = summarise(machines, [], [b(1, 'A', 100, 85), b(1, 'A', null, 50), b(1, 'A', 70, null)]);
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
