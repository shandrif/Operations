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
  /** What the export holds, under its month field, where it is not the roastery's monthly set. */
  exportHint?: string;
}

export const modules: Record<string, DepartmentModule> = {
  roastery: {
    sections: [
      { key: '', label: 'Dashboard' },
      { key: 'production', label: 'Production' },
      { key: 'b2b', label: 'B2B' },
      { key: 'batches', label: 'Roasting batches' },
      { key: 'stock', label: 'Stock on hand' },
      { key: 'maturing', label: 'Matured stock' },
      { key: 'packaging', label: 'Packaging (Finished goods)' },
      { key: 'pack-stock', label: 'Packaging stock' },
      { key: 'orders', label: 'Green bean orders' },
      { key: 'samples', label: 'Green bean samples' },
      { key: 'maintenance', label: 'Maintenance' },
      { key: 'overtime', label: 'Overtime' },
      { key: 'gas', label: 'Gas' },
      { key: 'weekly', label: 'Weekly report' },
      { key: 'updates', label: 'Factory update' },
      { key: 'products', label: 'Products' },
    ],
    Home: defineAsyncComponent(() => import('./roastery/RoasteryHome.vue')),
    exportSheets: (_d, month) => import('./roastery/export').then((m) => m.roasterySheets(month)),
  },
  inventory: {
    sections: [
      { key: '', label: 'Home' },
      { key: 'items', label: 'Item status' },
      { key: 'stock', label: 'Stock' },
      { key: 'soh', label: 'Stock on hand' },
      { key: 'mugs', label: 'Mugs' },
      { key: 'decisions', label: 'Decisions & approvals' },
      { key: 'campaigns', label: 'Campaigns & seasons' },
      { key: 'action', label: 'Action plan' },
      { key: 'assistant', label: 'Warehouse assistant' },
      { key: 'pr', label: 'Purchase requests' },
      { key: 'plans', label: 'Delivery plans' },
      { key: 'dispatch', label: 'Pre-dispatch check' },
      { key: 'aging', label: 'Aging & expiry' },
      { key: 'finance', label: 'Financial impact' },
      { key: 'sales', label: 'B2B sales' },
      { key: 'upload', label: 'Uploads' },
      { key: 'settings', label: 'Settings' },
    ],
    Home: defineAsyncComponent(() => import('./inventory/InventoryHome.vue')),
    exportSheets: () => import('./inventory/export').then((m) => m.inventorySheets()),
  },
  procurement: {
    sections: [
      { key: '', label: 'Dashboard' },
      { key: 'prs', label: 'Pending PRs' },
      { key: 'pos', label: 'Pending POs' },
      { key: 'meetings', label: 'Supplier meetings' },
      { key: 'uploads', label: 'Uploads' },
    ],
    Home: defineAsyncComponent(() => import('./procurement/ProcurementHome.vue')),
    exportSheets: () => import('./procurement/export').then((m) => m.procurementSheets()),
    exportHint: 'The latest pending PRs and POs, the totals by buyer, supplier meetings and the activity log. The month only names the file',
  },
};
