'use strict';
// Rule-based categoriser that learns from the user's corrections.
// Order of trust: learned merchant rule > keyword rule > transaction-type fallback.

const CATEGORIES = [
  'Income', 'Groceries', 'Restaurants', 'Transport', 'Utilities', 'Airtime & Data',
  'Rent', 'Education', 'Health', 'Entertainment', 'Shopping', 'Travel & Stay',
  'Savings & Loans', 'Fees & Charges', 'Cash Withdrawal', 'Transfers', 'Reversal', 'Other',
];

// Money in/out of these is not "spending" (and only 'Income' counts as income).
const NON_SPENDING = new Set(['Income', 'Reversal', 'Savings & Loans']);

// Maps your recommendation-engine categories to statement categories.
const ENGINE_CATEGORY = {
  restaurants: 'Restaurants',
  groceries: 'Groceries',
  hotels: 'Travel & Stay',
  apartments: 'Rent',
  schools: 'Education',
};

// Checked in order; first match wins.
const KEYWORD_RULES = [
  ['Fees & Charges', /\bcharges?\b|\bexcise\b|\bfee\b|\btariff\b/i],
  ['Savings & Loans', /fuliza|overdraw|overdraft|\bod loan\b|m-?shwari|kcb m-?pesa|\bloan\b|lock savings|ziidi|\bmmf\b|sacco|unit trust|ncba loop|timiza|tala|branch/i],
  ['Groceries', /naivas|quickmart|carrefour|chandarana|tuskys|cleanshelf|eastmatt|magunas|supermarket|grocer|mama mboga|butchery|farm ?fresh|zucchini|karel/i],
  ['Restaurants', /\bkfc\b|\bjava\b|artcaff[eé]|glovo|uber ?eats|pizza|burger|chicken inn|galitos|restaurant|caf[eé]\b|kitchen|grill|nyama|bistro|coffee|bakery|dominos|big square|chicken|eatery|food|cj's|cjs/i],
  ['Transport', /\buber\b|\bbolt\b|little (cab|ride)|matatu|\bsgr\b|kenya railways|fuel|petrol|total ?energies|rubis|\bshell\b|vivo energies|parking|expressway|\bnaivas fuel\b|boda|kenha|ntsa/i],
  ['Utilities', /kplc|kenya power|nairobi (city )?water|\bwater\b|dstv|gotv|zuku|startimes|faiba|wananchi|\bwifi\b|internet|electricity|prepaid|token/i],
  ['Rent', /\brent\b|landlord|caretaker|house ?rent|property|apartments?\b|estate ?mgmt|service ?charge/i],
  ['Education', /school|university|college|kuccps|\bhelb\b|tuition|academy|nursery|\bkcse\b|strathmore|usiu|ku\b|jkuat|uon|daystar|bookshop|textbook/i],
  ['Health', /hospital|clinic|pharmacy|chemist|\bnhif\b|\bsha\b|dental|medical|\blab\b|aga khan|\bmater\b|goodlife|nairobi hospital|knh|mp ?shah|avenue/i],
  ['Entertainment', /netflix|showmax|spotify|cinema|imax|betika|sportpesa|odibets|betway|1xbet|mozzart|casino|youtube|playstation|\bclub\b|ticket|moono|mookh/i],
  ['Travel & Stay', /airbnb|booking\.com|lodge|resort|safari|\bhotel\b|kenya airways|jambojet|flight|hostel|sarova|serena|prideinn/i],
  ['Shopping', /jumia|kilimall|amazon|aliexpress|\bshop\b|boutique|fashion|electronics|hardware|\bmall\b|\bstores?\b|supplies|mr price|jiji|ikea|lc ?waikiki/i],
];

function detectType(details) {
  const d = details || '';
  if (/reversal/i.test(d)) return 'reversal';
  if (/funds received|received from|business payment from|salary|deposit of funds|promotion|withdraw from/i.test(d)) return 'received';
  if (/withdraw/i.test(d)) return 'withdrawal';
  if (/airtime/i.test(d)) return 'airtime';
  if (/customer transfer|send money|sent to/i.test(d)) return 'transfer';
  if (/pay ?bill/i.test(d)) return 'paybill';
  if (/merchant payment|buy goods|\btill\b/i.test(d)) return 'till';
  return 'other';
}

// Stable key for a merchant / person, used to learn corrections.
function merchantKey(details) {
  let m = String(details || '');
  const dash = m.indexOf(' - ');
  m = dash >= 0 ? m.slice(dash + 3) : m.replace(/^.*?\bto\b\s+/i, '');
  m = m.toUpperCase()
    .replace(/\b(ACC|ACCOUNT|A\/C|REF|REFERENCE)\b.*$/, '')
    .replace(/\+?\d[\d*]{3,}/g, ' ')
    .replace(/[^A-Z&' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return m.split(' ').slice(0, 3).join(' ');
}

function categorize(details, direction, learned = {}) {
  const merchant = merchantKey(details);
  const type = detectType(details);

  if (merchant && learned[merchant]) {
    return { category: learned[merchant], confidence: 'high', source: 'learned', merchant, type };
  }

  if (direction === 'in') {
    if (type === 'reversal') return { category: 'Reversal', confidence: 'high', source: 'rule', merchant, type };
    if (/fuliza|overdraft|m-?shwari|\bloan\b|ziidi|\bmmf\b|withdraw from/i.test(details)) {
      return { category: 'Savings & Loans', confidence: 'high', source: 'rule', merchant, type };
    }
    const sure = /salary|business payment from/i.test(details);
    return { category: 'Income', confidence: sure ? 'high' : 'medium', source: 'rule', merchant, type };
  }

  if (type === 'withdrawal') return { category: 'Cash Withdrawal', confidence: 'high', source: 'rule', merchant, type };
  if (type === 'airtime') return { category: 'Airtime & Data', confidence: 'high', source: 'rule', merchant, type };

  for (const [category, re] of KEYWORD_RULES) {
    if (re.test(details)) return { category, confidence: 'medium', source: 'keyword', merchant, type };
  }
  if (/safaricom data|bundles?/i.test(details)) {
    return { category: 'Airtime & Data', confidence: 'medium', source: 'keyword', merchant, type };
  }
  if (type === 'transfer') return { category: 'Transfers', confidence: 'medium', source: 'type', merchant, type };
  return { category: 'Other', confidence: 'low', source: 'none', merchant, type };
}

module.exports = { CATEGORIES, NON_SPENDING, ENGINE_CATEGORY, categorize, merchantKey, detectType };