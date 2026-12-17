import type { MonthInput } from '../../../../worker/wh/finance-calc';

export {
  DAYS_PER_MONTH,
  MONTH_FIELDS,
  VAT_RATE,
  emptyMonth,
  hasData,
  invoiceTotals,
  lineAmounts,
  monthStats,
  prevMonth,
  yearRows,
  yearSummary,
  type MonthField,
  type MonthInput,
  type MonthStats,
  type YearRow,
} from '../../../../worker/wh/finance-calc';

export interface FinanceMonth extends MonthInput { updated_at: string }
export interface LineMonth { month: string; lines: number }
export interface MonthsData { months: FinanceMonth[]; line_months: LineMonth[] }
export interface InvoiceLine {
  id: number;
  month: string;
  line_no: number;
  description: string;
  branches: number | null;
  trips: number;
  unit_price: number;
}

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m: string) => MONTH_NAMES[Number(m.slice(5, 7)) - 1];
