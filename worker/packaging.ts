// Packaging: days the coffee rested between roasting and packing, and days a material's stock lasts. Shared by the API, the screens and the Excel export.

const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

/** Days the coffee rested between roasting and packing. */
export const restDays = (roastDate: string, packDate: string) => dayNo(packDate) - dayNo(roastDate);

/** Days a packaging material's stock lasts at its average daily consumption. */
export const packDaysOnHand = (stock: number | null, dailyUse: number | null) => (stock == null || !((dailyUse ?? 0) > 0) ? null : stock / dailyUse!);
