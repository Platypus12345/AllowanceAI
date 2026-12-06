// Rupee formatting for the v2 screens.
//
// Separate from `formatRupee` in formatters.js, which rounds to whole rupees and is
// used by the unported v1 screens. The v2 figures are reconciled against a bank
// statement by eye, so the paise matter: 2,476.50 displayed as "₹2,477" is a number
// that cannot be found in the data it came from.

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

export function money(value) {
  return inr.format(Number(value) || 0);
}

export default money;
