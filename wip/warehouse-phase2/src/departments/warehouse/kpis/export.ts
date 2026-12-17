// KPIs sheet export: the scorecard Jan to the chosen month (like the sheet's "Jan to Nov"), then the summary panel.
import { api } from '@/api';
import type { ExportColumn, ExportSheet } from '@/excel';
import { DIRECTION_LABEL, MONTHS, excelFormat, scorecard, type KpiData } from './types';

export async function sheets(month: string): Promise<ExportSheet[]> {
  const year = month.slice(0, 4);
  const upTo = Number(month.slice(5, 7));
  const d = await api<KpiData>(`/warehouse/kpis?year=${year}`);
  const card = scorecard(d.kpis, d.values, year, upTo);
  type Row = (typeof card.rows)[number];
  const fmt = (r: Row) => excelFormat(r.kpi.unit);

  const kpiSheet: ExportSheet<Row> = {
    name: 'KPIs',
    rows: card.rows,
    columns: [
      { header: 'Category', value: (r) => r.kpi.category, width: 20 },
      { header: 'Goal', value: (r) => r.kpi.goal, width: 30 },
      { header: 'KPI', value: (r) => r.kpi.name + (r.kpi.active ? '' : ' (removed)'), width: 36 },
      { header: 'Target', value: (r) => r.kpi.target, format: fmt, width: 10 },
      { header: 'Direction', value: (r) => DIRECTION_LABEL[r.kpi.direction], width: 16 },
      { header: 'Weight', value: (r) => r.kpi.weight, format: '0%', width: 8 },
      ...MONTHS.slice(0, upTo).map<ExportColumn<Row>>((m, i) => ({ header: m, value: (r) => r.months[i], format: fmt, width: 9 })),
      { header: 'Average', value: (r) => r.average, format: fmt, width: 10 },
      { header: '% vs Target', value: (r) => r.pct, format: '0.0%', width: 11 },
      { header: 'Status', value: (r) => r.status ?? '', width: 9 },
      { header: 'Notes', value: (r) => r.kpi.notes, width: 60 },
    ],
  };

  const summary: [string, number | null, string][] = [
    ['Overall Achievement', card.overall, '0.0%'],
    ['Green KPIs', card.counts.Green, '0'],
    ['Yellow KPIs', card.counts.Yellow, '0'],
    ['Red KPIs', card.counts.Red, '0'],
    ['Total weight', card.weightTotal, '0%'],
  ];
  const summarySheet: ExportSheet<[string, number | null, string]> = {
    name: 'KPI summary',
    rows: summary,
    columns: [
      { header: `Summary (weighted avg vs target), Jan to ${MONTHS[upTo - 1]} ${year}`, value: (r) => r[0], width: 40 },
      { header: 'Value', value: (r) => r[1], format: (r) => r[2], width: 12 },
    ],
  };
  return [kpiSheet, summarySheet];
}
