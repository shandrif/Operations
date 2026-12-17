// Roasting batches: day by day, machine by machine, and the KPIs built from them.
// Pure functions shared by the API, the screens and the Excel export.

export interface Machine { id: number; name: string; batch_capacity_kg: number | null; minutes_per_batch: number | null; staff: number | null }
export interface MachineDay { date: string; machine_id: number; planned_hours: number | null; running_hours: number | null; downtime_hours: number | null }
/** minutes and staff are what the batch was saved with; when missing, the machine's standard is used. */
export interface Batch { date: string; machine_id: number; bean: string; green_kg: number | null; roasted_kg: number | null; rejected: number; minutes?: number | null; staff?: number | null }

/** One batch's time and labour: the batch's own figures, else the machine's standard. Null where unknown. */
export function batchRates(b: Batch, m: Machine | undefined) {
  const minutes = b.minutes ?? m?.minutes_per_batch ?? null;
  const staff = b.staff ?? m?.staff ?? null;
  const hours = minutes ? minutes / 60 : null;
  const labour = hours && staff ? hours * staff : null;
  return {
    minutes,
    staff,
    kg_per_machine_hour: hours && b.roasted_kg != null ? b.roasted_kg / hours : null,
    kg_per_labour_hour: labour && b.roasted_kg != null ? b.roasted_kg / labour : null,
  };
}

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
  /** Machine time spent roasting: each batch's minutes added up, over batches with a time and a roasted weight. */
  batch_hours: number;
  /** Batch hours times the staff on each batch, over batches with staff too. */
  labour_hours: number;
  /** Roasted kg per hour of roasting time. */
  kg_per_machine_hour: number | null;
  /** Roasted kg per labour hour (hours of roasting time times staff). */
  kg_per_labour_hour: number | null;
  /** Batches roasted against the most the planned hours allow (planned hours over minutes a batch), over days with planned hours. */
  utilisation_pct: number | null;
  /** Average green kg per batch against the machine's batch capacity. */
  fill_pct: number | null;
}
export interface MachineKpis extends Kpis { machine_id: number; name: string }
export interface Summary {
  machines: MachineKpis[];
  total: Kpis;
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
  // Per-hour figures pair each batch's kg with its own time, so a batch without a time adds nothing to either side.
  let batchHours = 0;
  let kgWithHours = 0;
  let labourHours = 0;
  let kgWithLabour = 0;
  for (const b of batches) {
    const r = batchRates(b, byId.get(b.machine_id));
    if (r.kg_per_machine_hour == null) continue;
    batchHours += r.minutes! / 60;
    kgWithHours += b.roasted_kg!;
    if (r.kg_per_labour_hour == null) continue;
    labourHours += (r.minutes! / 60) * r.staff!;
    kgWithLabour += b.roasted_kg!;
  }
  // Capacity only counts where the inputs exist, so a missing figure leaves a KPI blank instead of wrong.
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
    const plannedDays = new Set(mDays.filter((d) => d.planned_hours).map((d) => d.date));
    if (m.minutes_per_batch && planned > 0) {
      possibleBatches += (planned * 60) / m.minutes_per_batch;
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
    batch_hours: batchHours,
    labour_hours: labourHours,
    kg_per_machine_hour: per(kgWithHours, batchHours),
    kg_per_labour_hour: per(kgWithLabour, labourHours),
    utilisation_pct: pct(batchesWithRate, possibleBatches),
    fill_pct: pct(greenWithCapacity, capacityKg),
  };
}

export function summarise(machines: Machine[], days: MachineDay[], batches: Batch[]): Summary {
  const perMachine = machines.map((m) => ({
    machine_id: m.id,
    name: m.name,
    ...kpis([m], days.filter((d) => d.machine_id === m.id), batches.filter((b) => b.machine_id === m.id)),
  }));
  const total = kpis(machines, days, batches);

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
    total,
    beans: [...beanMap.values()].sort((a, b) => b.roasted_kg - a.roasted_kg || a.bean.localeCompare(b.bean)),
    days: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
