// Roasting batches: day by day, machine by machine, and the KPIs built from them.
// Pure functions shared by the API, the screens and the Excel export.

export interface Machine { id: number; name: string; batch_capacity_kg: number | null; batches_per_hour: number | null }
export interface MachineDay { date: string; machine_id: number; planned_hours: number | null; running_hours: number | null; downtime_hours: number | null }
export interface Batch { date: string; machine_id: number; bean: string; green_kg: number | null; roasted_kg: number | null; rejected: number }
export interface LabourDay { date: string; people: number | null; labour_hours: number | null }

export interface Kpis {
  batches: number;
  rejected: number;
  green_kg: number;
  roasted_kg: number;
  running_hours: number;
  planned_hours: number;
  downtime_hours: number;
  /** Weight lost in roasting, over batches with both weights. */
  loss_pct: number | null;
  /** Roasted kg per running hour, over days with running hours entered. */
  kg_per_machine_hour: number | null;
  /** Batches roasted against the most the planned hours allow (rated batches per hour x planned hours), over days with planned hours. */
  utilisation_pct: number | null;
  /** Average green kg per batch against the machine's batch capacity. */
  fill_pct: number | null;
}
export interface MachineKpis extends Kpis { machine_id: number; name: string }
export interface Summary {
  machines: MachineKpis[];
  total: Kpis & { labour_hours: number; people_days: number; kg_per_labour_hour: number | null };
  beans: { bean: string; batches: number; rejected: number; green_kg: number; roasted_kg: number }[];
  days: { date: string; batches: number; roasted_kg: number; by_machine: Record<number, { batches: number; roasted_kg: number }> }[];
}

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const per = (a: number, b: number) => (b > 0 ? a / b : null);
const add = (a: number, v: number | null | undefined) => a + (v ?? 0);

function kpis(machineList: Machine[], days: MachineDay[], batches: Batch[]): Kpis {
  const k = { batches: batches.length, rejected: 0, green_kg: 0, roasted_kg: 0, running_hours: 0, planned_hours: 0, downtime_hours: 0 };
  let lossGreen = 0;
  let lossRoasted = 0;
  for (const b of batches) {
    k.rejected += b.rejected ? 1 : 0;
    k.green_kg = add(k.green_kg, b.green_kg);
    k.roasted_kg = add(k.roasted_kg, b.roasted_kg);
    if (b.green_kg != null && b.roasted_kg != null) {
      lossGreen += b.green_kg;
      lossRoasted += b.roasted_kg;
    }
  }
  const byId = new Map(machineList.map((m) => [m.id, m]));
  // Machine hours and capacity only count where the inputs exist, so a missing figure leaves a KPI blank instead of wrong.
  let kgWithHours = 0;
  let possibleBatches = 0;
  let batchesWithRate = 0;
  let capacityKg = 0;
  let greenWithCapacity = 0;
  for (const m of machineList) {
    const mDays = days.filter((d) => d.machine_id === m.id);
    const mBatches = batches.filter((b) => b.machine_id === m.id);
    const running = mDays.reduce((s, d) => add(s, d.running_hours), 0);
    const planned = mDays.reduce((s, d) => add(s, d.planned_hours), 0);
    k.running_hours += running;
    k.planned_hours += planned;
    k.downtime_hours = mDays.reduce((s, d) => add(s, d.downtime_hours), k.downtime_hours);
    // Per-hour figures pair each day's batches with that day's hours, so a day without hours adds nothing to either side.
    const runningDays = new Set(mDays.filter((d) => d.running_hours).map((d) => d.date));
    const plannedDays = new Set(mDays.filter((d) => d.planned_hours).map((d) => d.date));
    kgWithHours += mBatches.filter((b) => runningDays.has(b.date)).reduce((s, b) => add(s, b.roasted_kg), 0);
    if (byId.get(m.id)?.batches_per_hour && planned > 0) {
      possibleBatches += m.batches_per_hour! * planned;
      batchesWithRate += mBatches.filter((b) => plannedDays.has(b.date)).length;
    }
    if (m.batch_capacity_kg) {
      const weighed = mBatches.filter((b) => b.green_kg != null);
      capacityKg += m.batch_capacity_kg * weighed.length;
      greenWithCapacity += weighed.reduce((s, b) => add(s, b.green_kg), 0);
    }
  }
  return {
    ...k,
    loss_pct: lossGreen > 0 ? ((lossGreen - lossRoasted) / lossGreen) * 100 : null,
    kg_per_machine_hour: per(kgWithHours, k.running_hours),
    utilisation_pct: pct(batchesWithRate, possibleBatches),
    fill_pct: pct(greenWithCapacity, capacityKg),
  };
}

export function summarise(machines: Machine[], days: MachineDay[], batches: Batch[], labour: LabourDay[]): Summary {
  const perMachine = machines.map((m) => ({
    machine_id: m.id,
    name: m.name,
    ...kpis([m], days.filter((d) => d.machine_id === m.id), batches.filter((b) => b.machine_id === m.id)),
  }));
  const total = kpis(machines, days, batches);
  const labourHours = labour.reduce((s, l) => add(s, l.labour_hours), 0);
  const labourDays = new Set(labour.filter((l) => l.labour_hours).map((l) => l.date));
  const kgOnLabourDays = batches.filter((b) => labourDays.has(b.date)).reduce((s, b) => add(s, b.roasted_kg), 0);

  const beanMap = new Map<string, Summary['beans'][number]>();
  for (const b of batches) {
    const key = b.bean.trim() || 'Not named';
    const r = beanMap.get(key) ?? { bean: key, batches: 0, rejected: 0, green_kg: 0, roasted_kg: 0 };
    r.batches += 1;
    r.rejected += b.rejected ? 1 : 0;
    r.green_kg = add(r.green_kg, b.green_kg);
    r.roasted_kg = add(r.roasted_kg, b.roasted_kg);
    beanMap.set(key, r);
  }

  const dayMap = new Map<string, Summary['days'][number]>();
  for (const b of batches) {
    const d = dayMap.get(b.date) ?? { date: b.date, batches: 0, roasted_kg: 0, by_machine: {} };
    d.batches += 1;
    d.roasted_kg = add(d.roasted_kg, b.roasted_kg);
    const m = (d.by_machine[b.machine_id] ??= { batches: 0, roasted_kg: 0 });
    m.batches += 1;
    m.roasted_kg = add(m.roasted_kg, b.roasted_kg);
    dayMap.set(b.date, d);
  }

  return {
    machines: perMachine,
    total: { ...total, labour_hours: labourHours, people_days: labour.reduce((s, l) => add(s, l.people), 0), kg_per_labour_hour: per(kgOnLabourDays, labourHours) },
    beans: [...beanMap.values()].sort((a, b) => b.roasted_kg - a.roasted_kg || a.bean.localeCompare(b.bean)),
    days: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
