// Department modules. Each department's workflow (forms, lists, dashboard, export)
// is registered here by its slug once it has been built from that department's Excel files.
import type { ComponentType } from 'react';
import type { Department } from '../api';
import type { ExportSheet } from '../excel';

export interface DepartmentModule {
  /** The department's home screen: its dashboard and day-to-day work. */
  Home: ComponentType<{ department: Department }>;
  /** Sheets for the department's own Excel export (also included in the admin's full export). */
  exportSheets: (department: Department) => Promise<ExportSheet[]>;
}

export const modules: Record<string, DepartmentModule> = {
  // roastery: roasteryModule,  ← added once the Roastery Excel files are mapped
};
