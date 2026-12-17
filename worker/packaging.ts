// Packaging: days the coffee rested between roasting and packing. Shared by the API, the screens and the Excel export.

const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

/** Days the coffee rested between roasting and packing. */
export const restDays = (roastDate: string, packDate: string) => dayNo(packDate) - dayNo(roastDate);
