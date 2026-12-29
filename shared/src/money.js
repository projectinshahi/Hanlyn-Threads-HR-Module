/** Money is a JSON number of rupees with at most two decimals. Round every stored amount with r2(). */
export const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
export const inr = (x, dp = 2) => `${x < 0 ? '−' : ''}₹${Math.abs(+x || 0).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
export const inr0 = (x) => inr(Math.round(x || 0), 0);

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : ''));
const three = (n) => (n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' : ''}` : '') + (n % 100 ? two(n % 100) : '');
const words = (num) => {
  let n = num; if (!n) return 'Zero';
  let s = '';
  const cr = Math.floor(n / 1e7); n %= 1e7; const l = Math.floor(n / 1e5); n %= 1e5; const t = Math.floor(n / 1e3); n %= 1e3;
  if (cr) s += `${words(cr)} Crore `; if (l) s += `${two(l)} Lakh `; if (t) s += `${two(t)} Thousand `; if (n) s += three(n);
  return s.trim();
};
/** Indian-system amount in words, e.g. "Rupees One Lakh Two Only". */
export const inWords = (amount) => {
  const paise = Math.round(amount * 100); const rs = Math.floor(paise / 100); const ps = paise % 100;
  return `Rupees ${words(rs)}${ps ? ` and ${two(ps)} Paise` : ''} Only`;
};
