const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Formats an amount; the API sends decimals as strings. */
export const formatMoney = (amount: number | string): string => money.format(Number(amount));
