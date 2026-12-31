// app/format.ts: helpers the config lists under autoImports.helpers.
export const money = (cents: number): string => "$" + (cents / 100).toFixed(2);

export const shortDate = (date: Date): string => date.toISOString().slice(0, 10);
