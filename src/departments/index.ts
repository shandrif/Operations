// Department modules, registered by department slug once that department's workflow is built.
import { defineAsyncComponent, type Component } from 'vue';
import type { Department } from '@/api';
import type { ExportSheet } from '@/excel';

export interface DepartmentModule {
  /** Sections shown as tabs on the department page; the first is the dashboard. */
  sections: { key: string; label: string }[];
  Home: Component;
  /** Sheets for the department's Excel export (also part of the admin's full export). */
  exportSheets: (department: Department, month: string) => Promise<ExportSheet[]>;
  /** What the export holds, shown when choosing the month. */
  exportHint: string;
}

export const modules: Record<string, DepartmentModule> = {
  roastery: {
    sections: [
      { key: '', label: 'Dashboard' },
      { key: 'production', label: 'Production' },
      { key: 'stock', label: 'Stock on hand' },
      { key: 'orders', label: 'Green bean orders' },
      { key: 'weekly', label: 'Weekly report' },
      { key: 'products', label: 'Products' },
    ],
    Home: defineAsyncComponent(() => import('./roastery/RoasteryHome.vue')),
    exportSheets: (_d, month) => import('./roastery/export').then((m) => m.roasterySheets(month)),
    exportHint: 'Production for this month, plus current stock, orders, the weekly report and the activity log',
  },
  warehouse: {
    sections: [
      { key: '', label: 'Dashboard' },
      { key: 'mugs', label: 'Mug stock' },
      { key: 'shipments', label: 'Shipments' },
      { key: 'ordering', label: 'On time ordering' },
      { key: 'link', label: 'Count link' },
    ],
    Home: defineAsyncComponent(() => import('./warehouse/WarehouseHome.vue')),
    exportSheets: (_d, month) => import('./warehouse/export').then((m) => m.warehouseSheets(month)),
    exportHint: 'Current mug stock, every mug count and shipment of this month, the shipment reports, On Time Ordering and the activity log',
  },
};
