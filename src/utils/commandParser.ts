import {
  CommandOutcome,
  ConversationContext,
  CreditEntry,
  Product,
  Transaction,
} from '../types/business';
import { buildBusinessIntelligence } from './businessAnalytics';
import { tryAnswerBusinessQuery } from './businessQueryEngine';
import { calculateFinancialSummary } from './financialSummary';
import { formatINR, isSameDay } from './formatters';
import { findDuplicateProductByName, roundStockQty } from './inventoryIntegrity';

const WORD_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  twentyfive: 25,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  thousand: 1000,
  lakh: 100000,
  lakhs: 100000,
  lac: 100000,
  // Devanagari Hindi
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  पाँच: 5,
  छह: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  ग्यारह: 11,
  बारह: 12,
  तेरह: 13,
  चौदह: 14,
  पंद्रह: 15,
  सोलह: 16,
  सत्रह: 17,
  अठारह: 18,
  उन्नीस: 19,
  बीस: 20,
  इक्कीस: 21,
  बाइस: 22,
  तेइस: 23,
  चौबीस: 24,
  पच्चीस: 25,
  छब्बीस: 26,
  सत्ताइस: 27,
  अट्ठाइस: 28,
  उनतीस: 29,
  तीस: 30,
  पैंतीस: 35,
  चालीस: 40,
  पैंतालीस: 45,
  पचास: 50,
  पचपन: 55,
  साठ: 60,
  पैंसठ: 65,
  सत्तर: 70,
  पचहत्तर: 75,
  अस्सी: 80,
  पचासी: 85,
  नब्बे: 90,
  पचानवे: 95,
  निन्यानवे: 99,
  सौ: 100,
  हजार: 1000,
  हज़ार: 1000,
  लाख: 100000,
  // Hinglish / Punjabi phonetic numbers
  ek: 1,
  ik: 1,
  do: 2,
  doo: 2,
  teen: 3,
  tin: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  panj: 5,
  chhe: 6,
  cheh: 6,
  chha: 6,
  saat: 7,
  sat: 7,
  aath: 8,
  ath: 8,
  nau: 9,
  das: 10,
  dus: 10,
  gyarah: 11,
  barah: 12,
  terah: 13,
  chaudah: 14,
  pandrah: 15,
  solah: 16,
  satrah: 17,
  atharah: 18,
  athara: 18,
  unnees: 19,
  unnis: 19,
  bees: 20,
  ikkis: 21,
  ikkees: 21,
  bais: 22,
  teis: 23,
  chaubis: 24,
  pachis: 25,
  pachees: 25,
  chhabbis: 26,
  sattais: 27,
  atthais: 28,
  untis: 29,
  untees: 29,
  tees: 30,
  paitis: 35,
  paintis: 35,
  chalis: 40,
  paitalis: 45,
  paintalis: 45,
  pachas: 50,
  pachaas: 50,
  panjah: 50,
  pachpan: 55,
  saath: 60,
  painsath: 65,
  sattar: 70,
  pachattar: 75,
  assi: 80,
  pachasi: 85,
  pachaasi: 85,
  nabbe: 90,
  pachanve: 95,
  ninyanve: 99,
  sau: 100,
  hazaar: 1000,
  hazar: 1000,
  // Common half/fractional quantities
  aadha: 0.5,
  adha: 0.5,
  half: 0.5,
  आधा: 0.5,
  dedh: 1.5,
  डेढ़: 1.5,
  dhai: 2.5,
  adhai: 2.5,
  ढाई: 2.5,
};

const UNIT_TOKEN_MAP: Record<string, string> = {
  kg: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  किलो: 'kg',
  किग्रा: 'kg',
  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  ग्राम: 'g',
  l: 'L',
  ltr: 'L',
  ltrs: 'L',
  litre: 'L',
  litres: 'L',
  liter: 'L',
  liters: 'L',
  लीटर: 'L',
  ml: 'ml',
  millilitre: 'ml',
  millilitres: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  मिली: 'ml',
  pcs: 'pcs',
  pc: 'pcs',
  piece: 'pcs',
  pieces: 'pcs',
  packet: 'pcs',
  packets: 'pcs',
  pack: 'pcs',
  packs: 'pcs',
  box: 'pcs',
  boxes: 'pcs',
  bottle: 'pcs',
  bottles: 'pcs',
  dabba: 'pcs',
  pudiya: 'pcs',
  पैकेट: 'pcs',
  पीस: 'pcs',
};

const CURRENCY_TOKENS = new Set([
  '₹',
  'rs',
  'inr',
  'rupee',
  'rupees',
  'rupaye',
  'rupaya',
  'रुपये',
  'रुपए',
  'रुपया',
  '/-',
]);

export interface NumberEntity {
  value: number;
  role: 'currency' | 'quantity' | 'unknown';
  unit?: string;
  prevToken?: string;
  nextToken?: string;
  followingTokens?: string[];
}

function normalizeDigits(text: string): string {
  const devanagari = '०१२३४५६७८९';
  return text.replace(/[०-९]/g, (ch) => String(devanagari.indexOf(ch)));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordBoundaryMatch(text: string, term: string): boolean {
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  const pattern = escapeRegExp(clean).replace(/\s+/g, '\\s+');
  const regex = new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}])${pattern}(?![\\p{L}\\p{M}\\p{N}])`,
    'iu'
  );
  return regex.test(text);
}

function tokenizeForNumbers(text: string): string[] {
  const normalized = normalizeDigits(text.toLowerCase())
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/₹/g, ' ₹ ')
    .replace(/\/-/g, ' /- ')
    .replace(/\b(rs|inr)\.?(?=\d)/g, '$1 ')
    .replace(
      /(\d(?:\.\d+)?)(kg|kilo|kilos|kilogram|kilograms|gm|gms|gram|grams|g|ml|ltr|ltrs|litre|litres|liter|liters|l|pcs|pc|piece|pieces|packet|packets|pack|packs)\b/g,
      '$1 $2'
    )
    .replace(/[।?!,;()]/g, ' ')
    .replace(/\.(?=\s|$)/g, ' ');

  return normalized.split(/\s+/).filter(Boolean);
}

function getWordNumberValue(token: string, prevWasMultiplier: boolean): number | undefined {
  if (token === 'so' && prevWasMultiplier) return 100;
  return WORD_NUMBERS[token];
}

interface InternalNumberEntity extends NumberEntity {
  startIdx: number;
  endIdx: number;
  lastScaleFactor?: number;
}

export function extractNumberEntities(text: string): NumberEntity[] {
  const tokens = tokenizeForNumbers(text);
  const entities: InternalNumberEntity[] = [];

  let i = 0;
  while (i < tokens.length) {
    const startIdx = i;
    const token = tokens[i];
    let parsedValue: number | null = null;
    let lastScaleFactor: number | undefined;

    if (/^\d+(?:\.\d+)?$/.test(token)) {
      let val = parseFloat(token);
      i += 1;
      // Handle digit + scale word (e.g. "2 sau", "1.5 lakh", "2 lakh 50 hazaar")
      let currentScale = Infinity;
      while (i < tokens.length) {
        const scaleVal = getWordNumberValue(tokens[i], true);
        if (
          (scaleVal === 100 || scaleVal === 1000 || scaleVal === 100000) &&
          scaleVal < currentScale
        ) {
          val *= scaleVal;
          currentScale = scaleVal;
          lastScaleFactor = scaleVal;
          i += 1;
          // Check for trailing smaller digits/words after lakh/thousand (e.g., "1 lakh 25 hazaar")
          if (i < tokens.length && /^\d+(?:\.\d+)?$/.test(tokens[i])) {
            const subNextWord = tokens[i + 1];
            const subScale = subNextWord ? getWordNumberValue(subNextWord, true) : undefined;
            if (
              (subScale === 100 || subScale === 1000 || subScale === 100000) &&
              subScale < currentScale
            ) {
              val += parseFloat(tokens[i]) * subScale;
              currentScale = subScale;
              lastScaleFactor = subScale;
              i += 2;
              continue;
            }
          }
          break;
        }
        break;
      }
      if (!Number.isNaN(val)) {
        parsedValue = val;
      }
    } else if (
      getWordNumberValue(token, false) !== undefined &&
      !(
        token === 'do' &&
        (['how', 'what', 'when', 'where', 'why', 'much', 'many', 'to', 'please', 'you', 'we', 'they', 'i'].includes(
          tokens[i - 1] ?? ''
        ) ||
          ['i', 'we', 'you', 'they', 'he', 'she', 'it', 'not'].includes(tokens[i + 1] ?? ''))
      )
    ) {
      let total = 0;
      let current = 0;
      while (i < tokens.length) {
        const wVal = getWordNumberValue(tokens[i], current > 0);
        if (wVal === undefined) break;
        if (wVal === 100 || wVal === 1000 || wVal === 100000) {
          current = (current === 0 ? 1 : current) * wVal;
          lastScaleFactor = wVal;
          if (wVal >= 1000) {
            total += current;
            current = 0;
          }
        } else {
          current += wVal;
        }
        i += 1;
      }
      parsedValue = total + current;
    } else {
      i += 1;
      continue;
    }

    if (parsedValue === null) continue;

    const endIdx = i;
    const prevToken = startIdx > 0 ? tokens[startIdx - 1] : '';
    const nextToken = i < tokens.length ? tokens[i] : '';
    const next2Token = i + 1 < tokens.length ? tokens[i + 1] : '';

    const unitMatch = UNIT_TOKEN_MAP[nextToken];
    const hasCurrencyAfter =
      CURRENCY_TOKENS.has(nextToken) ||
      (nextToken === 'worth' && CURRENCY_TOKENS.has(next2Token));
    const hasCurrencyBefore =
      CURRENCY_TOKENS.has(prevToken) ||
      (prevToken === 'worth' && startIdx >= 2 && CURRENCY_TOKENS.has(tokens[startIdx - 2]));

    let role: NumberEntity['role'] = 'unknown';
    let unit: string | undefined;

    if (unitMatch) {
      role = 'quantity';
      unit = unitMatch;
    } else if (hasCurrencyBefore || hasCurrencyAfter) {
      role = 'currency';
    }

    // Merge strictly adjacent compound scale phrases such as "2 hazaar 500 rupaye" or "1 lakh 25 hazaar 500"
    // without merging across intervening words or quantity units.
    const prev = entities.length > 0 ? entities[entities.length - 1] : undefined;
    if (
      prev &&
      prev.endIdx === startIdx &&
      prev.role === 'unknown' &&
      prev.lastScaleFactor !== undefined &&
      role !== 'quantity' &&
      parsedValue > 0 &&
      parsedValue < prev.lastScaleFactor
    ) {
      entities[entities.length - 1] = {
        ...prev,
        value: prev.value + parsedValue,
        role,
        nextToken,
        followingTokens: tokens.slice(i, i + 4),
        endIdx,
        lastScaleFactor,
      };
    } else {
      entities.push({
        value: parsedValue,
        role,
        unit,
        prevToken,
        nextToken,
        followingTokens: tokens.slice(i, i + 4),
        startIdx,
        endIdx,
        lastScaleFactor,
      });
    }
  }

  return entities.map(({ startIdx: _s, endIdx: _e, lastScaleFactor: _l, ...entity }) => entity);
}

export function extractNumbers(text: string): number[] {
  return extractNumberEntities(text).map((e) => e.value);
}

function extractUnit(text: string): string | undefined {
  const entities = extractNumberEntities(text);
  const entityUnit = entities.find((e) => e.unit)?.unit;
  if (entityUnit) return entityUnit;

  const lower = text.toLowerCase();
  for (const [token, unit] of Object.entries(UNIT_TOKEN_MAP)) {
    if (hasWordBoundaryMatch(lower, token)) {
      return unit;
    }
  }
  return undefined;
}

function convertQuantityToProductUnit(
  qty: number,
  spokenUnit: string | undefined,
  productUnit: string
): number {
  if (!spokenUnit || spokenUnit === productUnit) return roundStockQty(qty);
  if (spokenUnit === 'g' && productUnit === 'kg') {
    return roundStockQty(qty / 1000);
  }
  if (spokenUnit === 'kg' && productUnit === 'g') {
    return roundStockQty(qty * 1000);
  }
  if (spokenUnit === 'ml' && productUnit === 'L') {
    return roundStockQty(qty / 1000);
  }
  if (spokenUnit === 'L' && productUnit === 'ml') {
    return roundStockQty(qty * 1000);
  }
  return roundStockQty(qty);
}

export interface ProductMatchResult {
  product?: Product;
  ambiguousCandidates?: Product[];
}

export function matchProducts(text: string, products: Product[]): ProductMatchResult {
  const lower = text.toLowerCase();
  const perProductBest = new Map<
    string,
    { product: Product; term: string; wordCount: number; len: number }
  >();

  for (const product of products) {
    const allTerms = [
      product.name.toLowerCase(),
      ...(product.hindiName ? [product.hindiName.toLowerCase()] : []),
      ...product.aliases.map((a) => a.toLowerCase()),
    ];

    for (const rawTerm of allTerms) {
      const term = rawTerm.trim();
      if (term.length < 2) continue;
      if (hasWordBoundaryMatch(lower, term)) {
        const wordCount = term.split(/\s+/).length;
        const existing = perProductBest.get(product.id);
        if (
          !existing ||
          wordCount > existing.wordCount ||
          (wordCount === existing.wordCount && term.length > existing.len)
        ) {
          perProductBest.set(product.id, {
            product,
            term,
            wordCount,
            len: term.length,
          });
        }
      }
    }
  }

  const matches = Array.from(perProductBest.values()).sort((a, b) => {
    if (b.wordCount !== a.wordCount) return b.wordCount - a.wordCount;
    return b.len - a.len;
  });

  if (matches.length === 0) return {};
  if (matches.length === 1) return { product: matches[0].product };

  const best = matches[0];
  const second = matches[1];
  const bestStrictlySpecializesSecond =
    best.wordCount > second.wordCount && best.term.includes(second.term);

  if (bestStrictlySpecializesSecond) {
    return { product: best.product };
  }

  return {
    ambiguousCandidates: matches.map((m) => m.product),
  };
}

function inferUnknownProductName(text: string): string {
  const cleaned = text
    .replace(
      /\b(add|to|inventory|stock|purchase|purchased|bought|buy|sold|sell|reduce|remove|set|update|kg|kilo|kilos|litre|litres|liter|liters|pcs|packets?|of|worth|rupees?|rs|inr|for|in|my|shop|aaj|da|di|de|ne|se|ka|ki|ke|vechya|vech|ditta|khareedeya|samaan|maal|hor|aur|bache|kinne)\b/gi,
      ' '
    )
    .replace(
      /रुपये|रुपए|का|की|के|स्टॉक|इन्वेंटरी|में|जोड़ो|जोड़ें|डालो|खरीदा|बेचा|किलो|लीटर|पैकेट|आज|सामान|माल/g,
      ' '
    )
    .replace(/[₹\d.,?!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'General Item';
  return cleaned
    .split(' ')
    .slice(0, 3)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function inferExpenseCategory(text: string): string {
  const lower = text.toLowerCase();
  if (/refund|wapas|waapas|wapsi|रिफंड|वापस|वापसी/.test(lower)) return 'Customer Refunds';
  if (/rent|kiraya|किराया/.test(lower)) return 'Shop Rent';
  if (/electric|electricity|bijli|bill|बिजली|बिल/.test(lower)) return 'Electricity & Utilities';
  if (/auto|transport|delivery|fare|fuel|petrol|diesel|bhada|rickshaw|भाड़ा|रिक्शा/.test(lower)) {
    return 'Transport & Delivery';
  }
  if (/pack|packing|packaging|bags?|polythene|carry\s*bag|thaili|पैकिंग|थैली/.test(lower)) {
    return 'Packaging & Bags';
  }
  if (/\b(tea|chai|snack|snacks|lunch|staff|helper|salary)\b|मजदूरी/.test(lower)) {
    return 'Staff & Refreshments';
  }
  return 'Shop Expense';
}

const CURRENCY_CONNECTOR_AFTER = new Set([
  'ka',
  'ki',
  'ke',
  'da',
  'di',
  'de',
  'wala',
  'wali',
  'wale',
  'rupee',
  'rupees',
  'rupaye',
  'rupaya',
  'rs',
  'inr',
  'worth',
]);

const CURRENCY_PREP_BEFORE = new Set(['for', 'worth', 'at']);

const GENERIC_OR_NON_ITEM_AFTER_NUMBER = new Set([
  'goods',
  'samaan',
  'saman',
  'maal',
  'cheez',
  'item',
  'items',
  'product',
  'products',
  'stock',
  'inventory',
  'sale',
  'sales',
  'order',
  'orders',
  'entry',
  'entries',
  'amount',
  'sold',
  'sell',
  'becha',
  'bechi',
  'beche',
  'vech',
  'vechya',
  'veche',
  'bika',
  'bikri',
  'hua',
  'hoya',
  'hai',
  'hain',
  'kiya',
  'diye',
  'diya',
  'ditta',
  'liya',
  'liye',
  'ne',
  'ko',
  'se',
  'mein',
  'me',
  'par',
  'pe',
  'aaj',
  'today',
  'kal',
  'yesterday',
  'for',
  'worth',
  'at',
  'of',
  'to',
  'from',
  'only',
  'udhaar',
  'udhar',
  'udhari',
  'udhaari',
  'credit',
  'khata',
  'baaki',
  'baki',
]);

function doesNumberPrecedeMatchedProduct(entity: NumberEntity, product: Product | undefined): boolean {
  if (!product || entity.role !== 'unknown') return false;
  if (CURRENCY_CONNECTOR_AFTER.has(entity.nextToken || '')) return false;
  if (CURRENCY_PREP_BEFORE.has(entity.prevToken || '')) return false;
  const following = entity.followingTokens || [];
  if (following.length === 0) return false;

  const terms = new Set(
    [
      product.name.toLowerCase(),
      ...(product.hindiName ? [product.hindiName.toLowerCase()] : []),
      ...product.aliases.map((a) => a.toLowerCase()),
    ]
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
  );

  for (let len = 1; len <= Math.min(3, following.length); len++) {
    const candidate = following.slice(0, len).join(' ');
    if (terms.has(candidate)) return true;
  }
  return false;
}

function detectUnknownCountedItem(
  entities: NumberEntity[],
  matchedProduct: Product | undefined
): { count: number; word: string } | null {
  if (matchedProduct) return null;
  const currencyNums = entities.filter((e) => e.role === 'currency');
  const qtyNums = entities.filter((e) => e.role === 'quantity');
  const unknownNums = entities.filter((e) => e.role === 'unknown');
  if (currencyNums.length > 0 || qtyNums.length > 0 || unknownNums.length !== 1) return null;

  const num = unknownNums[0];
  const next = num.nextToken || '';
  if (!next) return null;
  if (CURRENCY_PREP_BEFORE.has(num.prevToken || '')) return null;
  if (CURRENCY_CONNECTOR_AFTER.has(next) || CURRENCY_TOKENS.has(next) || UNIT_TOKEN_MAP[next]) {
    return null;
  }
  if (GENERIC_OR_NON_ITEM_AFTER_NUMBER.has(next)) return null;
  // Require a word-like item noun (alphabetic Latin or Devanagari)
  if (!/^[\p{L}\p{M}]{2,}$/u.test(next)) return null;

  return { count: num.value, word: next };
}

function resolveAmountAndQuantity(
  entities: NumberEntity[],
  matchedProduct: Product | undefined,
  detectedUnit: string | undefined
): {
  amount?: number;
  qty?: number;
  qtyUnit?: string;
  estimatedFromPrice: boolean;
  ambiguousRoles: boolean;
  unitlessMatchedQty?: number;
} {
  const currencyNums = entities.filter((e) => e.role === 'currency');
  const qtyNums = entities.filter((e) => e.role === 'quantity');
  const unknownNums = entities.filter((e) => e.role === 'unknown');

  const unitlessQtyNums = unknownNums.filter((e) =>
    doesNumberPrecedeMatchedProduct(e, matchedProduct)
  );
  const nonProductUnknownNums = unknownNums.filter(
    (e) => !doesNumberPrecedeMatchedProduct(e, matchedProduct)
  );

  // Clear currency + clear unit quantity (works in ANY sentence order!)
  if (currencyNums.length === 1 && qtyNums.length === 1 && unknownNums.length === 0) {
    return {
      amount: Number(currencyNums[0].value.toFixed(2)),
      qty: qtyNums[0].value,
      qtyUnit: qtyNums[0].unit,
      estimatedFromPrice: false,
      ambiguousRoles: false,
    };
  }

  // Clear unit-less product quantity + explicit currency (e.g. "Sold 3 milk for 90 rupees")
  if (
    matchedProduct &&
    qtyNums.length === 0 &&
    unitlessQtyNums.length === 1 &&
    currencyNums.length === 1 &&
    nonProductUnknownNums.length === 0
  ) {
    return {
      amount: Number(currencyNums[0].value.toFixed(2)),
      qty: unitlessQtyNums[0].value,
      qtyUnit: matchedProduct.unit,
      estimatedFromPrice: false,
      ambiguousRoles: false,
      unitlessMatchedQty: unitlessQtyNums[0].value,
    };
  }

  // Clear unit-less product quantity + untagged price with currency preposition (e.g. "Sold 3 milk for 90")
  if (
    matchedProduct &&
    qtyNums.length === 0 &&
    unitlessQtyNums.length === 1 &&
    currencyNums.length === 0 &&
    nonProductUnknownNums.length === 1
  ) {
    return {
      amount: Number(nonProductUnknownNums[0].value.toFixed(2)),
      qty: unitlessQtyNums[0].value,
      qtyUnit: matchedProduct.unit,
      estimatedFromPrice: false,
      ambiguousRoles: true,
      unitlessMatchedQty: unitlessQtyNums[0].value,
    };
  }

  // Clear unit quantity + one untagged amount (e.g. "Sold 2 kg rice for 150")
  if (qtyNums.length === 1 && currencyNums.length === 0 && unknownNums.length === 1) {
    return {
      amount: Number(unknownNums[0].value.toFixed(2)),
      qty: qtyNums[0].value,
      qtyUnit: qtyNums[0].unit,
      estimatedFromPrice: false,
      ambiguousRoles: false,
    };
  }

  // Clear currency + zero quantity numbers (e.g. "I sold goods worth 500 rupees", "Sold milk for 100 rupees")
  if (currencyNums.length === 1 && qtyNums.length === 0 && unknownNums.length === 0) {
    return {
      amount: Number(currencyNums[0].value.toFixed(2)),
      estimatedFromPrice: false,
      ambiguousRoles: false,
    };
  }

  // Clear unit quantity only, no rupee number (e.g. "Do kilo chawal vech ditta", "Sold 10 g sugar")
  if (qtyNums.length === 1 && currencyNums.length === 0 && unknownNums.length === 0) {
    const qty = qtyNums[0].value;
    const unit = qtyNums[0].unit || detectedUnit;
    if (matchedProduct) {
      const converted = convertQuantityToProductUnit(qty, unit, matchedProduct.unit);
      const estimated = Number((converted * matchedProduct.pricePerUnit).toFixed(2));
      return {
        amount: estimated,
        qty,
        qtyUnit: unit,
        estimatedFromPrice: true,
        ambiguousRoles: false,
      };
    }
    return {
      qty,
      qtyUnit: unit,
      estimatedFromPrice: false,
      ambiguousRoles: true,
    };
  }

  // Unit-less quantity preceding matched product without currency markers (e.g. "Sold 3 milk", "Do biscuit beche")
  if (
    matchedProduct &&
    qtyNums.length === 0 &&
    currencyNums.length === 0 &&
    unitlessQtyNums.length === 1 &&
    nonProductUnknownNums.length === 0
  ) {
    const qty = unitlessQtyNums[0].value;
    const estimated = Number((roundStockQty(qty) * matchedProduct.pricePerUnit).toFixed(2));
    return {
      amount: estimated,
      qty,
      qtyUnit: matchedProduct.unit,
      estimatedFromPrice: true,
      ambiguousRoles: false,
      unitlessMatchedQty: qty,
    };
  }

  // Single untagged number without currency marker OR unit (e.g. "Aaj 500 ka sale hua", "Sold rice 200")
  if (qtyNums.length === 0 && currencyNums.length === 0 && unknownNums.length === 1) {
    return {
      amount: Number(unknownNums[0].value.toFixed(2)),
      estimatedFromPrice: false,
      ambiguousRoles: true,
    };
  }

  // Multiple currency or multiple ambiguous numbers -> ask confirmation rather than guessing
  if (currencyNums.length >= 1) {
    return {
      amount: Number(currencyNums[currencyNums.length - 1].value.toFixed(2)),
      qty: qtyNums[0]?.value,
      qtyUnit: qtyNums[0]?.unit,
      estimatedFromPrice: false,
      ambiguousRoles: true,
    };
  }

  return {
    amount: entities.length > 0 ? Number(entities[entities.length - 1].value.toFixed(2)) : undefined,
    qty: qtyNums[0]?.value,
    qtyUnit: qtyNums[0]?.unit,
    estimatedFromPrice: false,
    ambiguousRoles: true,
  };
}

function buildAmbiguousProductOutcome(candidates: Product[]): CommandOutcome {
  const names = candidates.slice(0, 4).map((p) => p.name).join(', ');
  return {
    ok: false,
    intent: 'unknown',
    title: 'Multiple products matched — please clarify',
    detail: `Matched ${names}. Please specify one product clearly before recording.`,
    spokenReply: `Multiple items matched: ${names}. Please tell me which specific item you mean.`,
    hindiReply: `Ek se zyada samaan match hue: ${names}. Kripya ek item ka naam saaf bolein.`,
  };
}

function extractUdhaarPartyName(text: string): string {
  const stopParties = new Set([
    'aaj',
    'today',
    'kal',
    'abhi',
    'ek',
    'ye',
    'yeh',
    'woh',
    'vo',
    'unhe',
    'unko',
    'isko',
    'uska',
    'maine',
    'humne',
    'hamne',
    'mujhe',
    'shop',
    'dukaan',
    'dukan',
    'rupees',
    'rupaye',
    'rs',
    'total',
    'kitna',
    'kitne',
    'credit',
    'udhaar',
    'udhar',
    'udhari',
    'khata',
    'baaki',
    'baki',
  ]);

  const toTitle = (raw: string) =>
    raw
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');

  // Match "<Name> ko/ka/ki/ke/ne/se ..." in Hinglish/Latin
  const hinglishMatch = text.match(
    /(?:^|\b)([A-Za-z][A-Za-z.']*(?:\s+[A-Za-z][A-Za-z.']*)?)\s+(?:ko|ka|ki|ke|ne|se)\b/i
  );
  if (hinglishMatch) {
    const candidate = hinglishMatch[1].trim();
    const firstWord = candidate.split(/\s+/)[0].toLowerCase();
    if (!stopParties.has(candidate.toLowerCase()) && !stopParties.has(firstWord)) {
      return toTitle(candidate);
    }
  }

  // Match "<Name> को/का/की/के/ने/से ..." in Devanagari
  const hindiMatch = text.match(
    /([\u0900-\u097F]+(?:\s+[\u0900-\u097F]+)?)\s+(?:को|का|की|के|ने|से)(?=\s|$)/
  );
  if (hindiMatch) {
    const candidate = hindiMatch[1].trim();
    if (!stopParties.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  // Match English "to <Name>" / "from <Name>"
  const engMatch = text.match(/\b(?:to|from|for)\s+([A-Za-z][A-Za-z.']*(?:\s+[A-Za-z][A-Za-z.']*)?)\b/i);
  if (engMatch) {
    const candidate = engMatch[1].trim();
    const firstWord = candidate.split(/\s+/)[0].toLowerCase();
    if (!stopParties.has(candidate.toLowerCase()) && !stopParties.has(firstWord)) {
      return toTitle(candidate);
    }
  }

  const lower = text.toLowerCase();
  if (/\b(customer|grahak)\b|ग्राहक/.test(lower)) return 'Customer';
  if (/\b(supplier|wholesaler|wholesale|vendor|distributor|dealer)\b/.test(lower)) return 'Supplier';
  return '';
}

function parseUdhaarIntent(
  text: string,
  lower: string,
  matchedProduct: Product | undefined,
  numberEntities: NumberEntity[],
  numbers: number[],
  detectedUnit: string | undefined
): CommandOutcome | null {
  const hasExplicitCreditKeyword =
    /(?<![\p{L}\p{M}\p{N}])(udhaar|udhar|udhaari|udhari|credit|khata|khate|bakaya|उधार|उधारी|क्रेडिट|खाता|खाते|बकाया)(?![\p{L}\p{M}\p{N}])/iu.test(
      lower
    );

  const hasDeferredPaymentPhrase =
    /(baad\s+mei?n?\s+(?:dega|degi|denge|dene|dunga|de\s+denge|pay)|pay\s+later|will\s+pay\s+later|on\s+credit|kal\s+(?:dega|denge|dene)|बाद\s+में\s+(?:देगा|देंगे|देने|दूंगा)|कल\s+(?:देगा|देंगे))/iu.test(
      lower
    );

  const hasBaakiKeyword =
    /(?<![\p{L}\p{M}\p{N}])(baaki|baki|बाकी)(?![\p{L}\p{M}\p{N}])/iu.test(lower);

  const hasStockNounForBaaki =
    /(?<![\p{L}\p{M}\p{N}])(stock|inventory|godown|samaan|saman|maal|item|items|product|products|packet|packets|bori|quantity|qty|स्टॉक|इन्वेंटरी|सामान|माल|पैकेट)(?![\p{L}\p{M}\p{N}])/iu.test(
      lower
    );

  const hasCreditPartyOrMoneyCue =
    /(?<![\p{L}\p{M}\p{N}])(customer|grahak|supplier|vendor|wholesaler|dealer|distributor|party|paise|paisa|rupee|rupees|rupaye|rupaya|rs|inr|₹|payment|bill|amount|rakam|dena|dene|lena|lene|chuka|chukana|pay|owe|owed|ग्राहक|व्यापारी|पैसे|पैसा|रुपये|रकम|देना|लेना)(?![\p{L}\p{M}\p{N}])/iu.test(
      lower
    );

  const hasBaakiStockQuestionCue =
    /(kitna|kitni|kitne|kinna|kinni|kinne|how much|how many|bacha|bache|left|remaining|कितना|कितनी|कितने|बचा|बचे)/iu.test(
      lower
    );

  const isStockRemainingQuestion =
    !hasExplicitCreditKeyword &&
    !hasDeferredPaymentPhrase &&
    hasBaakiKeyword &&
    numbers.length === 0 &&
    !hasCreditPartyOrMoneyCue &&
    (hasStockNounForBaaki || (matchedProduct !== undefined && hasBaakiStockQuestionCue));

  const isUdhaar =
    hasExplicitCreditKeyword ||
    hasDeferredPaymentPhrase ||
    (hasBaakiKeyword && !isStockRemainingQuestion);

  if (!isUdhaar) return null;

  if (numbers.length > 0 && numbers.every((n) => n <= 0)) {
    return {
      ok: false,
      intent: 'unknown',
      title: 'Udhaar amount must be greater than ₹0',
      detail: 'Please specify a positive rupee amount for this Udhaar entry.',
      spokenReply: 'Udhaar amount must be greater than zero.',
      hindiReply: 'Udhaar ke liye shunya (₹0) se zyada rakam bolein.',
    };
  }

  const isPayableToSupplier =
    /(udhaar|udhar|udhari|credit|उधार).{0,20}(liya|liye|li|लिया|लिए)|(liya|liye|लिया).{0,20}(udhaar|udhar|credit|उधार)|(?<![\p{L}])(supplier|wholesaler|wholesale|distributor|vendor|dealer|traders)(?![\p{L}])|(mujhe|humne|hamne|maine|shop|dukaan).*(dene\s+hain|dena\s+hai|देना\s+है|देने\s+हैं)|we\s+owe|owed\s+by\s+shop/iu.test(
      lower
    );

  const direction = isPayableToSupplier ? 'owed_by_shop' : 'owed_to_shop';
  const partyName = extractUdhaarPartyName(text);

  let amount: number | undefined;
  let qty: number | undefined;
  let unit: string | undefined;
  let estimatedAmount = false;

  if (numbers.length > 0) {
    const resolved = resolveAmountAndQuantity(numberEntities, matchedProduct, detectedUnit);
    if (resolved.amount && resolved.amount > 0) {
      amount = resolved.amount;
      estimatedAmount = resolved.estimatedFromPrice;
    } else if (resolved.qty === undefined) {
      const nonQtyPos = numberEntities.find((e) => e.role !== 'quantity' && e.value > 0);
      amount = nonQtyPos ? Number(nonQtyPos.value.toFixed(2)) : undefined;
    }

    if (resolved.qty !== undefined && resolved.qty > 0) {
      if (matchedProduct) {
        const converted = convertQuantityToProductUnit(
          resolved.qty,
          resolved.qtyUnit,
          matchedProduct.unit
        );
        if (converted > 0) {
          qty = converted;
          unit = matchedProduct.unit;
        }
      } else {
        qty = roundStockQty(resolved.qty);
        unit = resolved.qtyUnit || detectedUnit;
      }
    }
  }

  const displayParty = partyName || (direction === 'owed_by_shop' ? 'Supplier' : 'Customer');
  const amountText = amount !== undefined ? formatINR(amount) : 'amount missing';
  const dirLabel =
    direction === 'owed_to_shop'
      ? `${displayParty} owes shop (Lena hai)`
      : `Shop owes ${displayParty} (Dena hai)`;

  const itemSummaryText =
    matchedProduct && qty !== undefined
      ? ` Detected item: ${qty} ${unit} ${matchedProduct.name}.`
      : qty !== undefined
      ? ` Detected quantity: ${qty} ${unit || 'units'}.`
      : '';
  const stockNoticeText =
    matchedProduct && qty !== undefined
      ? ' Inventory stock will NOT change automatically unless you choose to deduct stock below.'
      : qty !== undefined
      ? ' Inventory will NOT automatically change.'
      : '';

  const ambiguityReason =
    amount === undefined
      ? `Udhaar / pay-later command detected ("${text}").${itemSummaryText} It was NOT recorded as an expense or cash sale.${stockNoticeText} Enter the rupee amount and customer name below to save to Udhaar Khata, or cancel.`
      : `Udhaar entry detected (${amountText} · ${dirLabel}).${itemSummaryText} Kept separate from Today's Sales and Shop Expenses until settled.${stockNoticeText} Confirm details before saving to Udhaar Khata.`;

  return {
    ok: true,
    requiresConfirmation: true,
    ambiguityReason,
    intent: 'udhaar',
    title:
      amount !== undefined
        ? `Confirm Udhaar: ${formatINR(amount)}${partyName ? ` (${partyName})` : ''}`
        : `Clarify Udhaar Entry${partyName ? ` (${partyName})` : ''}`,
    detail: ambiguityReason,
    spokenReply:
      amount !== undefined
        ? `Udhaar of ${amount} rupees detected${partyName ? ` for ${partyName}` : ''}.${itemSummaryText} Inventory will not change automatically. Please confirm to save in Udhaar Khata.`
        : `Udhaar or pay-later request detected.${itemSummaryText} Please enter the rupee amount and confirm before saving.`,
    hindiReply:
      amount !== undefined
        ? `${amount} rupaye ka udhaar mila hai${partyName ? ` (${partyName})` : ''}.${
            matchedProduct && qty !== undefined ? ` (${qty} ${unit} ${matchedProduct.hindiName || matchedProduct.name})` : ''
          } Stock apne aap nahi badlega. Udhaar Khata mein save karne ke liye confirm karein.`
        : `Udhaar ya baad mein dene ki entry mili hai. Kripya rupaye ki rakam aur naam confirm karein.`,
    udhaarDraft: {
      partyName,
      amount,
      direction,
      note: text.length > 80 ? `${text.slice(0, 80)}…` : text,
      rawCommand: text,
      productId: matchedProduct?.id,
      productName: matchedProduct?.name,
      quantity: qty,
      unit,
      availableStock: matchedProduct?.quantity,
      estimatedAmount,
    },
    updatedContext: {
      lastIntent: 'udhaar',
      lastAmount: amount,
      lastProductId: matchedProduct?.id,
      lastTimestamp: Date.now(),
    },
  };
}

export function parseBusinessCommand(
  rawInput: string,
  products: Product[],
  transactions: Transaction[],
  source: 'voice' | 'manual' = 'voice',
  context?: ConversationContext,
  creditEntries: CreditEntry[] = [],
  referenceDate: Date = new Date()
): CommandOutcome {
  const text = normalizeDigits(rawInput).trim();
  const lower = text.toLowerCase();

  if (!text) {
    return {
      ok: false,
      intent: 'unknown',
      title: 'No command received',
      detail: 'Please speak or type a command such as "Aaj 500 rupaye da samaan vechya".',
      spokenReply: 'I did not hear a command. Please try again.',
      hindiReply: 'कोई कमांड नहीं मिला। कृपया दोबारा बोलें या लिखें।',
    };
  }

  // Compute today's honest financial summary up front for queries
  const todayTx = transactions.filter((t) => isSameDay(t.timestamp));
  const todaySummary = calculateFinancialSummary(todayTx);

  const productMatch = matchProducts(text, products);
  const matchedProduct = productMatch.product;
  const ambiguousProducts = productMatch.ambiguousCandidates;

  const numberEntities = extractNumberEntities(text);
  const numbers = numberEntities.map((e) => e.value);
  const detectedUnit = extractUnit(text);

  // 0A. ADAPTIVE READ-ONLY BUSINESS QA (Phase 6C — strictly non-mutating)
  const queryOutcome = tryAnswerBusinessQuery({
    text,
    lower,
    products,
    transactions,
    creditEntries,
    matchedProduct,
    ambiguousProducts,
    numbers,
    context,
    referenceDate,
  });
  if (queryOutcome) {
    return queryOutcome;
  }

  // 0. UDHAAR / CREDIT SAFETY (checked BEFORE stock, refund, sale, and expense!)
  const udhaarOutcome = parseUdhaarIntent(
    text,
    lower,
    matchedProduct,
    numberEntities,
    numbers,
    detectedUnit
  );
  if (udhaarOutcome) {
    return udhaarOutcome;
  }

  const getAnalyticsReport = () => buildBusinessIntelligence(transactions, products);

  const hasStockActionVerb =
    /(sold|sell|sale|vech|bech|purchase|purchased|bought|buy|khareed|kharid|add|restock|set|make|update|reduce|remove|deduct|jodo|badhao|kam karo|खरीदा|बेचा|जोड़ो|कम)/.test(
      lower
    );

  // 1A. LOW-STOCK / OUT-OF-STOCK QUERY: "Kitne products low stock mein hain?" / "Out of stock items?"
  const isLowStockQuery =
    numbers.length === 0 &&
    /(low stock|out of stock|kam stock|stock kam|khatam|running low|reorder|needs restock|कम स्टॉक|स्टॉक खत्म)/.test(
      lower
    ) &&
    !/(add|restock|badhao|jodo|khareed|kharid|purchase|buy|set|make)/.test(lower);

  if (isLowStockQuery) {
    const report = getAnalyticsReport();
    const { outOfStockItems, lowStockItems, attentionItems, totalProducts } =
      report.inventoryHealth;

    if (matchedProduct) {
      const isOut = matchedProduct.quantity <= 0;
      const isLow = matchedProduct.quantity <= matchedProduct.lowStockThreshold;
      return {
        ok: true,
        intent: 'query_stock',
        title: `${matchedProduct.name}: ${matchedProduct.quantity} ${matchedProduct.unit} (${
          isOut ? 'Out of stock' : isLow ? 'Low stock' : 'In stock'
        })`,
        detail: `${matchedProduct.name} has ${matchedProduct.quantity} ${matchedProduct.unit} left (minimum threshold: ${matchedProduct.lowStockThreshold} ${matchedProduct.unit}). Overall shop alerts: ${attentionItems.length} of ${totalProducts} items.`,
        spokenReply: `${matchedProduct.name} has ${matchedProduct.quantity} ${matchedProduct.unit} left. Overall, ${attentionItems.length} products need restocking.`,
        hindiReply: `${matchedProduct.hindiName || matchedProduct.name} abhi ${matchedProduct.quantity} ${matchedProduct.unit} bacha hai. Kul ${attentionItems.length} products kam ya khatam hain.`,
        updatedContext: {
          lastIntent: 'query_stock',
          lastProductId: matchedProduct.id,
          lastTimestamp: Date.now(),
        },
      };
    }

    if (attentionItems.length === 0) {
      return {
        ok: true,
        intent: 'query_stock',
        title: `0 low-stock products (${totalProducts} healthy)`,
        detail: `All ${totalProducts} tracked products are currently above their minimum stock thresholds.`,
        spokenReply: `Zero products are low or out of stock. All ${totalProducts} items have healthy stock.`,
        hindiReply: `Koi bhi product low stock mein nahi hai. Sabhi ${totalProducts} items ka stock minimum se upar hai.`,
        updatedContext: {
          lastIntent: 'query_stock',
          lastTimestamp: Date.now(),
        },
      };
    }

    const listText = attentionItems
      .slice(0, 5)
      .map((p) => `${p.name} (${p.quantity} ${p.unit})`)
      .join(', ');
    const moreText = attentionItems.length > 5 ? ` and ${attentionItems.length - 5} more` : '';

    return {
      ok: true,
      intent: 'query_stock',
      title: `${attentionItems.length} ${
        attentionItems.length === 1 ? 'product needs' : 'products need'
      } restocking`,
      detail: `${outOfStockItems.length} out of stock and ${lowStockItems.length} low stock out of ${totalProducts} total items: ${listText}${moreText}.`,
      spokenReply: `${attentionItems.length} products need restocking (${outOfStockItems.length} out of stock, ${lowStockItems.length} low stock): ${attentionItems
        .slice(0, 4)
        .map((p) => `${p.name} with ${p.quantity} ${p.unit}`)
        .join(', ')}.`,
      hindiReply: `Dukaan mein kul ${attentionItems.length} products restock karne hain (${outOfStockItems.length} khatam, ${lowStockItems.length} low stock): ${attentionItems
        .slice(0, 4)
        .map((p) => `${p.hindiName || p.name} (${p.quantity} ${p.unit})`)
        .join(', ')}.`,
      updatedContext: {
        lastIntent: 'query_stock',
        lastTimestamp: Date.now(),
      },
    };
  }

  // 1B. TOP-SELLING PRODUCT QUERY: "Sabse zyada kya bika?" / "Kaunsa product sabse zyada sell hua?"
  const isTopSellingQuery =
    numbers.length === 0 &&
    /(sabse zyada|sabse jyada|top selling|best selling|most sold|top product|zyada bika|jyada bika|zyada sell|jyada sell|sabse zyada bika|सबसे ज्यादा.*बिका|सबसे ज्यादा.*बिक्री)/.test(
      lower
    ) &&
    !/(kharch|kharcha|expense|spent|खर्च)/.test(lower) &&
    (/(bika|becha|sell|sold|bikri|product|item|samaan|revenue|बिका|बिक्री|समान)/.test(lower) ||
      /(top selling|best selling|most sold|top product)/.test(lower));

  if (isTopSellingQuery) {
    const report = getAnalyticsReport();
    const { topProductsByRevenue, topProductsByQuantity, productAnalyticsCoverage } = report;

    if (topProductsByRevenue.length === 0) {
      const unlinkedNote =
        productAnalyticsCoverage.unlinkedSaleCount > 0
          ? ` ${formatINR(productAnalyticsCoverage.unlinkedSalesRevenue)} was recorded across ${productAnalyticsCoverage.unlinkedSaleCount} general counter sales without specific product links.`
          : '';
      return {
        ok: true,
        intent: 'query_earnings',
        title: 'No product-linked sales in the last 7 days',
        detail: `No item-linked sales were found in the past 7 days to rank top-selling products.${unlinkedNote}`,
        spokenReply:
          productAnalyticsCoverage.unlinkedSaleCount > 0
            ? `No item-linked sales are recorded in the last 7 days, though ${productAnalyticsCoverage.unlinkedSalesRevenue} rupees were logged as general counter sales.`
            : 'No product sales are recorded in the last 7 days yet.',
        hindiReply:
          productAnalyticsCoverage.unlinkedSaleCount > 0
            ? `Pichhle 7 din mein kisi specific product se judi bikri darj nahi hai (${productAnalyticsCoverage.unlinkedSalesRevenue} rupaye general counter bikri ke hain).`
            : 'Pichhle 7 din mein koi product bikri darj nahi hui hai.',
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    const topRev = topProductsByRevenue[0];
    const topQty = topProductsByQuantity[0];
    const coverageCaveatEn = productAnalyticsCoverage.isIncomplete
      ? ` Note: excludes ${formatINR(productAnalyticsCoverage.unlinkedSalesRevenue)} in unlinked counter sales.`
      : '';
    const coverageCaveatHi = productAnalyticsCoverage.isIncomplete
      ? ` Dhyan dein: ${productAnalyticsCoverage.unlinkedSalesRevenue} rupaye ki general bina-product bikri ismein shamil nahi hai.`
      : '';
    const qtySuffix =
      topQty && topQty.key !== topRev.key
        ? ` Most units sold: ${topQty.name} (${topQty.totalQuantity} ${topQty.unit ?? ''}).`
        : '';

    return {
      ok: true,
      intent: 'query_earnings',
      title: `Top product (7 days): ${topRev.name} (${formatINR(topRev.totalRevenue)})`,
      detail: `Over the last 7 days, ${topRev.name} led revenue with ${formatINR(topRev.totalRevenue)} (${topRev.totalQuantity} ${topRev.unit ?? ''} across ${topRev.saleCount} ${topRev.saleCount === 1 ? 'sale' : 'sales'}).${qtySuffix}${coverageCaveatEn}`,
      spokenReply: `In the last 7 days, your top-selling product by revenue is ${topRev.name} with ${topRev.totalRevenue} rupees from ${topRev.totalQuantity} ${topRev.unit ?? ''}.${qtySuffix}${coverageCaveatEn}`,
      hindiReply: `Pichhle 7 din mein sabse zyada ${topRev.hindiName || topRev.name} bika hai: kul ${topRev.totalRevenue} rupaye (${topRev.totalQuantity} ${topRev.unit ?? ''}).${
        topQty && topQty.key !== topRev.key
          ? ` Matra ke hisaab se ${topQty.hindiName || topQty.name} (${topQty.totalQuantity} ${topQty.unit ?? ''}) sabse aage hai.`
          : ''
      }${coverageCaveatHi}`,
      updatedContext: {
        lastIntent: 'query_earnings',
        lastProductId: topRev.productId,
        lastTimestamp: Date.now(),
      },
    };
  }

  // 1C. HIGHEST EXPENSE CATEGORY QUERY: "Mera kharcha kis cheez mein zyada hua?"
  const isTopExpenseQuery =
    numbers.length === 0 &&
    /(kis cheez|kis chiz|kahan|where|which|what|sabse zyada|sabse jyada|highest|top|most|biggest|largest|किस चीज़|किस चीज|कहाँ|कहां|सबसे ज्यादा)/.test(
      lower
    ) &&
    /(kharch|kharcha|expense|expenses|spent|spend|spending|खर्च|खर्चा)/.test(lower);

  if (isTopExpenseQuery) {
    const report = getAnalyticsReport();
    const { expenseAnalysis, current7DaysSummary } = report;

    if (expenseAnalysis.current7DaysTotal <= 0 || !expenseAnalysis.topCategory7d) {
      const stockNoteEn =
        current7DaysSummary.inventoryPurchases > 0
          ? ` Stock purchases of ${formatINR(current7DaysSummary.inventoryPurchases)} are tracked separately from shop operating expenses.`
          : '';
      const stockNoteHi =
        current7DaysSummary.inventoryPurchases > 0
          ? ` Stock khareed (${current7DaysSummary.inventoryPurchases} rupaye) ko dukaan kharch se alag rakha gaya hai.`
          : '';
      return {
        ok: true,
        intent: 'query_earnings',
        title: 'No operating expenses in the last 7 days',
        detail: `No shop operating expenses were recorded over the past 7 days.${stockNoteEn}`,
        spokenReply: `You have no shop operating expenses recorded in the last 7 days.${stockNoteEn}`,
        hindiReply: `Pichhle 7 din mein koi dukaan kharch darj nahi hua hai.${stockNoteHi}`,
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    const top = expenseAnalysis.topCategory7d;
    const second = expenseAnalysis.current7DaysCategories[1];
    const secondNoteEn = second
      ? ` Next: ${second.category} (${formatINR(second.amount)}, ${second.sharePercent}%).`
      : '';
    const refundNoteEn = expenseAnalysis.hasRefundExpenses7d
      ? ' Note: Customer Refunds are included in operating expenses.'
      : '';

    return {
      ok: true,
      intent: 'query_earnings',
      title: `Top expense (7 days): ${top.category} (${formatINR(top.amount)})`,
      detail: `Over the last 7 days, ${top.category} was your highest operating expense at ${formatINR(top.amount)} (${top.sharePercent}% of ${formatINR(expenseAnalysis.current7DaysTotal)} total shop expenses).${secondNoteEn} Stock purchases (${formatINR(current7DaysSummary.inventoryPurchases)}) are excluded.${refundNoteEn}`,
      spokenReply: `In the last 7 days, your highest shop expense was ${top.category} at ${top.amount} rupees, which is ${top.sharePercent} percent of your ${expenseAnalysis.current7DaysTotal} rupees in operating expenses. Stock purchases are tracked separately.`,
      hindiReply: `Pichhle 7 din mein sabse zyada kharch ${top.category} par hua: ${top.amount} rupaye (kul ${expenseAnalysis.current7DaysTotal} rupaye dukaan kharch ka ${top.sharePercent}%). Stock khareed (${current7DaysSummary.inventoryPurchases} rupaye) isse alag hai.`,
      updatedContext: {
        lastIntent: 'query_earnings',
        lastCategory: top.category,
        lastTimestamp: Date.now(),
      },
    };
  }

  // 1D. PERIOD COMPARISON QUERY: "Pichhle hafte se sales kitni badhi?" / "Compare sales to last week"
  const isPeriodComparisonQuery =
    numbers.length === 0 &&
    /(pichhle hafte|pichle hafte|last week|previous week|week over week|pichhle 7 din|kal se|yesterday|compared to|compare|mukable|vs)/.test(
      lower
    ) &&
    /(sale|sales|bikri|revenue|income|earn|kamai|badhi|badha|ghati|ghata|grew|growth|up|down|compare|comparison|kaisi|बिक्री|बढ़ी|घटी)/.test(
      lower
    );

  if (isPeriodComparisonQuery) {
    const report = getAnalyticsReport();
    const asksYesterday = /\b(kal|yesterday)\b/.test(lower) && !/(hafta|hafte|week|7)/.test(lower);
    const cmp = asksYesterday
      ? report.comparisons.todayVsYesterday
      : report.comparisons.thisWeekVsLastWeek;
    const periodEn = asksYesterday ? 'today vs yesterday' : 'this week vs the prior 7 days';
    const currentLabelEn = asksYesterday ? 'Today' : 'Last 7 days';
    const prevLabelEn = asksYesterday ? 'yesterday' : 'the prior 7 days';

    if (!cmp.hasPreviousData) {
      const missingTitleLabel = asksYesterday ? 'yesterday' : 'prior 7-day';
      return {
        ok: true,
        intent: 'query_earnings',
        title: `No ${missingTitleLabel} data to compare (${currentLabelEn}: ${formatINR(cmp.currentSales)})`,
        detail: `${currentLabelEn} sales are ${formatINR(cmp.currentSales)}, but no transactions are recorded for ${prevLabelEn}, so growth percentage cannot be calculated honestly.`,
        spokenReply: `${currentLabelEn} sales are ${cmp.currentSales} rupees, but there are no transactions recorded for ${prevLabelEn} to compare against.`,
        hindiReply: `${asksYesterday ? 'Aaj' : 'Is 7-din mein'} bikri ${cmp.currentSales} rupaye hai, lekin ${asksYesterday ? 'kal' : 'pichhle 7 din'} ka koi data nahi hai, isliye badhotri calculate nahi ki ja sakti.`,
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    if (cmp.previousSales === 0 || cmp.percentChange === null) {
      return {
        ok: true,
        intent: 'query_earnings',
        title: `${currentLabelEn}: ${formatINR(cmp.currentSales)} vs ${formatINR(0)} ${prevLabelEn}`,
        detail: `${currentLabelEn} sales are ${formatINR(cmp.currentSales)} compared to ₹0 sales in ${prevLabelEn} (+${formatINR(cmp.deltaSales)}). Percentage change is omitted because the baseline was ₹0.`,
        spokenReply: `${currentLabelEn} sales are ${cmp.currentSales} rupees compared to zero rupees in ${prevLabelEn}, an increase of ${cmp.deltaSales} rupees.`,
        hindiReply: `${asksYesterday ? 'Aaj' : 'Is hafte'} bikri ${cmp.currentSales} rupaye rahi, jabki ${asksYesterday ? 'kal' : 'pichhle hafte'} bikri 0 rupaye thi (kul ${cmp.deltaSales} rupaye zyada).`,
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    const changeWordEn =
      cmp.percentChange > 0
        ? `up ${cmp.percentChange}% (+${formatINR(cmp.deltaSales)})`
        : cmp.percentChange < 0
        ? `down ${Math.abs(cmp.percentChange)}% (${formatINR(cmp.deltaSales)})`
        : 'unchanged (0%)';
    const progressNoteEn = asksYesterday ? ' Note: today is still in progress.' : '';

    return {
      ok: true,
      intent: 'query_earnings',
      title: `Sales ${changeWordEn} (${periodEn})`,
      detail: `${currentLabelEn} sales: ${formatINR(cmp.currentSales)} vs ${prevLabelEn}: ${formatINR(cmp.previousSales)}.${progressNoteEn}`,
      spokenReply: `Sales for ${periodEn} are ${changeWordEn}: ${cmp.currentSales} rupees compared to ${cmp.previousSales} rupees.${progressNoteEn}`,
      hindiReply: `${asksYesterday ? 'Kal ke mukable aaj' : 'Pichhle hafte ke mukable is hafte'} bikri ${
        cmp.percentChange >= 0
          ? `${cmp.percentChange}% badhi hai`
          : `${Math.abs(cmp.percentChange)}% kam hai`
      }: ${cmp.currentSales} rupaye vs ${cmp.previousSales} rupaye.`,
      updatedContext: {
        lastIntent: 'query_earnings',
        lastTimestamp: Date.now(),
      },
    };
  }

  // 1E. WEEKLY / 7-DAY SUMMARY QUERY: "Is hafte kitni bikri hui?" / "How much did I sell this week?"
  const hasExplicitCurrencyAmount =
    /(\b\d+(?:\.\d+)?\s*(rs|inr|rupee|rupees|rupaye|rupaya|₹)\b|₹\s*\d+)/i.test(lower);
  const isWeeklyQuery =
    !hasExplicitCurrencyAmount &&
    /(this week|past 7 days|last 7 days|7 days|7 din|is hafte|iss hafte|ish hafte|hafte ki|hafte ka|weekly|इस हफ्ते|पिछले 7 दिन|7 दिन)/.test(
      lower
    ) &&
    /(how much|what|show|tell|batao|kitna|kitni|hui|hua|summary|report|\?)/.test(lower) &&
    /(sell|sold|sale|sales|bikri|becha|earn|earned|profit|munafa|kamai|expense|expenses|kharch|kharcha|purchase|purchases|cash|hisaab|summary|report|बिक्री|बेचा|मुनाफा|कमाई|खर्च)/.test(
      lower
    );

  if (isWeeklyQuery) {
    const report = getAnalyticsReport();
    const w = report.current7DaysSummary;
    const profitClauseEn =
      w.coverageStatus === 'full' && w.grossProfit !== null && w.netOperatingProfit !== null
        ? ` 100% profit coverage: Gross Profit ${formatINR(w.grossProfit)}, Net Operating Profit ${formatINR(w.netOperatingProfit)}.`
        : w.coverageStatus === 'partial' && w.grossProfit !== null && w.netOperatingProfit !== null
        ? ` Partial profit (${w.coveragePercent}% cost coverage): Gross Profit ${formatINR(w.grossProfit)}, Net Profit ${formatINR(w.netOperatingProfit)}.`
        : ' Profit unavailable (add item Buying Prices in Inventory).';

    return {
      ok: true,
      intent: 'query_earnings',
      title: `7-Day Sales: ${formatINR(w.salesRevenue)} · Net Cash Flow ${formatINR(w.netCashFlow)}`,
      detail: `Last 7 days (${w.saleCount} sales, ${w.transactionCount} total entries): Sold ${formatINR(w.salesRevenue)}, stock purchases ${formatINR(w.inventoryPurchases)} (separate), shop expenses ${formatINR(w.operatingExpenses)}.${profitClauseEn}`,
      spokenReply: `In the last 7 days, your sales were ${w.salesRevenue} rupees across ${w.saleCount} sales, with ${w.inventoryPurchases} rupees spent on stock and ${w.operatingExpenses} rupees on other expenses. Net cash flow is ${w.netCashFlow} rupees.${
        w.canCalculateProfit && w.netOperatingProfit !== null
          ? ` ${w.isPartialProfit ? 'Partial net' : 'Net'} profit is ${w.netOperatingProfit} rupees.`
          : ''
      }`,
      hindiReply: `Is 7-din mein kul bikri ${w.salesRevenue} rupaye (${w.saleCount} sales) rahi. Stock khareed ${w.inventoryPurchases} rupaye aur dukaan kharch ${w.operatingExpenses} rupaye alag-alag darj hain; cash hisaab ${w.netCashFlow} rupaye hai.${
        w.canCalculateProfit && w.netOperatingProfit !== null
          ? ` ${w.isPartialProfit ? 'Adhoora Net Profit' : 'Net Profit'} ${w.netOperatingProfit} rupaye hai.`
          : ''
      }`,
      updatedContext: {
        lastIntent: 'query_earnings',
        lastTimestamp: Date.now(),
      },
    };
  }

  // 1F. SINGLE-PRODUCT STOCK QUERY: "How much rice is left?" / "Chawal kinne bache ne?" / "चावल कितना बचा है?"
  const hasStockNoun =
    /(stock|inventory|item|items|product|products|samaan|maal|store|shop|dukaan|स्टॉक|सामान|माल)/.test(
      lower
    );
  const isStockQuery =
    !hasStockActionVerb &&
    /(how much|how many|check|left|remaining|available|kitna|kitni|kitne|kinna|kinni|kinne|bacha|bache|baki|baaki|bacche|कितना|कितनी|कितने|बचा|बचे|स्टॉक में)/.test(
      lower
    ) &&
    !/(earn|earned|profit|income|kamaya|kamai|munafa|sale|sales|bikri|kharcha|expense|कमाया|कमाई|मुनाफा|बिक्री|खर्च|sold today|sales today)/.test(
      lower
    ) &&
    (Boolean(matchedProduct) || Boolean(ambiguousProducts && ambiguousProducts.length > 1) || hasStockNoun);

  if (isStockQuery && ambiguousProducts && ambiguousProducts.length > 1) {
    return buildAmbiguousProductOutcome(ambiguousProducts);
  }

  if (isStockQuery && matchedProduct) {
    const isLow = matchedProduct.quantity <= matchedProduct.lowStockThreshold;
    const statusText = isLow
      ? 'Low stock — consider reordering soon.'
      : 'Stock level is healthy.';
    return {
      ok: true,
      intent: 'query_stock',
      title: `${matchedProduct.name}: ${matchedProduct.quantity} ${matchedProduct.unit} left`,
      detail: `${statusText} Rate: ${formatINR(matchedProduct.pricePerUnit)}/${matchedProduct.unit}.`,
      spokenReply: `You have ${matchedProduct.quantity} ${matchedProduct.unit} of ${matchedProduct.name} left in stock.${isLow ? ' Stock is running low.' : ''}`,
      hindiReply: `${matchedProduct.hindiName || matchedProduct.name} abhi ${matchedProduct.quantity} ${matchedProduct.unit} bacha hai.${isLow ? ' Stock kam ho raha hai.' : ''}`,
      updatedContext: {
        lastIntent: 'query_stock',
        lastProductId: matchedProduct.id,
        lastTimestamp: Date.now(),
      },
    };
  }

  // 2. EARNINGS / EXPENSES / PURCHASES / DAILY SALES & PROFIT QUERY
  const hasMetricQueryCue =
    /(how much|what is|what's|whats|show|tell|check|batao|kitna|kitni|kinna|kinni|kya|total|today'?s|today|aaj|is|this|क्या|कितना|कितनी|आज|कुल)/.test(
      lower
    );
  const hasFinancialMetricNoun =
    /(earn|earned|profit|gross|net|sale|sales|expense|expenses|spending|spent|income|made today|kamaya|kamai|munafa|nafa|bikri|kharch|kharcha|kharche|stock kharida|stock purchase|stock purchases|inventory purchase|inventory purchases|kharida|kharidi|khareeda|कमाया|कमाई|मुनाफा|बिक्री|खर्च|खर्चा|खरीदा)/.test(
      lower
    );
  const isEarningsQuery =
    (numbers.length === 0 && hasMetricQueryCue && hasFinancialMetricNoun) ||
    /(how much|what is|show|tell|kitna|kitni|kinna|kinni|kya|क्या|कितना|कितनी).*(earn|earned|profit|gross|net|sale|sales|expense|expenses|income|made today|kamaya|kamai|munafa|nafa|bikri|kharcha|कमाया|कमाई|मुनाफा|बिक्री|खर्च)/.test(
      lower
    ) ||
    /(earn|profit|gross profit|net profit|income|munafa|kamai|today's sales|today sales|today's profit|today's expenses|today's expense|today expenses|today expense|aaj ki kamai|aaj ki bikri|aaj ka kharch|aaj ka kharcha|kinni kamai|kitna munafa|मुनाफा)/.test(
      lower
    );

  if (isEarningsQuery) {
    const asksGross = /\bgross\b/.test(lower);
    const asksNet = /\bnet\b/.test(lower);
    const asksExpenseFocus =
      /(expense|expenses|kharch|kharcha|kharche|spending|spent|खर्च|खर्चा)/.test(lower) &&
      !/(profit|munafa|nafa|earn|earned|kamai|gross|net profit|मुनाफा|कमाई)/.test(lower);
    const asksPurchaseFocus =
      /(stock kharida|stock kharid|stock purchase|stock purchases|inventory purchase|inventory purchases|kharida|kharidi|khareeda|bought stock|स्टॉक खरीदा|खरीदा)/.test(
        lower
      ) &&
      !/(profit|munafa|nafa|earn|earned|kamai|expense|expenses|kharch|kharcha|मुनाफा|कमाई|खर्च)/.test(
        lower
      );
    const asksSalesFocus =
      /(sale|sales|bikri|sold|बिक्री)/.test(lower) &&
      !asksExpenseFocus &&
      !asksPurchaseFocus &&
      !/(profit|munafa|nafa|earn|earned|kamai|gross|net|मुनाफा|कमाई)/.test(lower);

    const profitSummaryEn =
      todaySummary.coverageStatus === 'full' && todaySummary.netOperatingProfit !== null
        ? `Profit: ${formatINR(todaySummary.netOperatingProfit)} Net (${formatINR(todaySummary.grossProfit ?? 0)} Gross)`
        : todaySummary.coverageStatus === 'partial' && todaySummary.netOperatingProfit !== null
        ? `Profit (Partial, ${todaySummary.coveragePercent}% coverage): ${formatINR(todaySummary.netOperatingProfit)} Net`
        : 'Profit: Unavailable (add item buying costs in Inventory)';

    if (asksExpenseFocus) {
      return {
        ok: true,
        intent: 'query_earnings',
        title: `Today's Operating Expenses: ${formatINR(todaySummary.operatingExpenses)}`,
        detail: `Operating Expenses: ${formatINR(todaySummary.operatingExpenses)} (${todaySummary.expenseCount} ${todaySummary.expenseCount === 1 ? 'entry' : 'entries'}) · Inventory Purchases: ${formatINR(todaySummary.inventoryPurchases)} (separate) · Sales Revenue: ${formatINR(todaySummary.salesRevenue)} · Net Cash Flow: ${formatINR(todaySummary.netCashFlow)} · ${profitSummaryEn}`,
        spokenReply: `Today's operating expenses are ${todaySummary.operatingExpenses} rupees across ${todaySummary.expenseCount} ${todaySummary.expenseCount === 1 ? 'entry' : 'entries'}. Inventory purchases of ${todaySummary.inventoryPurchases} rupees are kept separate. Sales revenue is ${todaySummary.salesRevenue} rupees and net cash flow is ${todaySummary.netCashFlow} rupees.`,
        hindiReply: `Aaj dukaan ke Operating Expenses (baaki kharch) ${todaySummary.operatingExpenses} rupaye hain (${todaySummary.expenseCount} entries). Stock khareed (${todaySummary.inventoryPurchases} rupaye) isse alag hai. Sales revenue ${todaySummary.salesRevenue} rupaye aur Net Cash Flow ${todaySummary.netCashFlow} rupaye hai.`,
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    if (asksPurchaseFocus) {
      return {
        ok: true,
        intent: 'query_earnings',
        title: `Today's Stock Purchases: ${formatINR(todaySummary.inventoryPurchases)}`,
        detail: `Inventory Purchases: ${formatINR(todaySummary.inventoryPurchases)} (${todaySummary.purchaseCount} ${todaySummary.purchaseCount === 1 ? 'purchase' : 'purchases'}) · Operating Expenses: ${formatINR(todaySummary.operatingExpenses)} (separate) · Sales Revenue: ${formatINR(todaySummary.salesRevenue)} · Net Cash Flow: ${formatINR(todaySummary.netCashFlow)} · ${profitSummaryEn}`,
        spokenReply: `Today's inventory purchases total ${todaySummary.inventoryPurchases} rupees across ${todaySummary.purchaseCount} ${todaySummary.purchaseCount === 1 ? 'purchase' : 'purchases'}. Operating expenses of ${todaySummary.operatingExpenses} rupees are tracked separately. Sales revenue is ${todaySummary.salesRevenue} rupees and net cash flow is ${todaySummary.netCashFlow} rupees.`,
        hindiReply: `Aaj kul Stock Khareed (Inventory Purchases) ${todaySummary.inventoryPurchases} rupaye rahi (${todaySummary.purchaseCount} entries). Baaki Operating Expenses (${todaySummary.operatingExpenses} rupaye) isse alag hain. Sales revenue ${todaySummary.salesRevenue} rupaye aur Net Cash Flow ${todaySummary.netCashFlow} rupaye hai.`,
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    if (
      todaySummary.coverageStatus === 'full' &&
      todaySummary.grossProfit !== null &&
      todaySummary.netOperatingProfit !== null
    ) {
      const gp = todaySummary.grossProfit;
      const np = todaySummary.netOperatingProfit;
      const title = asksSalesFocus
        ? `Today's Sales: ${formatINR(todaySummary.salesRevenue)} · Net Profit ${formatINR(np)}`
        : asksGross && !asksNet
        ? `Gross Profit ${formatINR(gp)} · Net Profit ${formatINR(np)}`
        : `Net Profit ${formatINR(np)} · Gross Profit ${formatINR(gp)}`;
      const detail = `Today (100% cost coverage across ${todaySummary.saleCount} sales): Sales Revenue ${formatINR(todaySummary.salesRevenue)}, Item Cost (COGS) ${formatINR(todaySummary.eligibleCogs)}, Gross Profit ${formatINR(gp)}, Operating Expenses ${formatINR(todaySummary.operatingExpenses)} → Net Operating Profit ${formatINR(np)}. Inventory Purchases (${formatINR(todaySummary.inventoryPurchases)}) are kept separate; Net Cash Flow is ${formatINR(todaySummary.netCashFlow)}.`;
      const spokenReply = asksSalesFocus
        ? `Today's sales revenue totals ${todaySummary.salesRevenue} rupees across ${todaySummary.saleCount} sales. Operating expenses are ${todaySummary.operatingExpenses} rupees, stock purchases are ${todaySummary.inventoryPurchases} rupees, net cash flow is ${todaySummary.netCashFlow} rupees, and net operating profit is ${np} rupees.`
        : asksGross && !asksNet
        ? `Today's gross profit is ${gp} rupees on ${todaySummary.salesRevenue} rupees of sales, after ${todaySummary.eligibleCogs} rupees in item cost. After ${todaySummary.operatingExpenses} rupees of shop expenses, net operating profit is ${np} rupees.`
        : `Today's net operating profit is ${np} rupees, with ${gp} rupees gross profit on ${todaySummary.salesRevenue} rupees of sales, ${todaySummary.eligibleCogs} rupees in item cost, and ${todaySummary.operatingExpenses} rupees in shop expenses. Stock purchases of ${todaySummary.inventoryPurchases} rupees are tracked separately.`;
      const hindiReply = asksSalesFocus
        ? `Aaj kul Sales Revenue ${todaySummary.salesRevenue} rupaye (${todaySummary.saleCount} sales) hai. Baaki kharch ${todaySummary.operatingExpenses} rupaye aur stock khareed ${todaySummary.inventoryPurchases} rupaye alag hain; Net Cash Flow ${todaySummary.netCashFlow} rupaye aur Net Profit ${np} rupaye hai.`
        : asksGross && !asksNet
        ? `Aaj 100% hisaab ke saath Gross Profit ${gp} rupaye hai (${todaySummary.salesRevenue} rupaye bikri par ${todaySummary.eligibleCogs} rupaye samaan ki laagat). ${todaySummary.operatingExpenses} rupaye dukaan kharch ke baad Net Profit ${np} rupaye hai.`
        : `Aaj 100% hisaab ke saath Net Profit ${np} rupaye aur Gross Profit ${gp} rupaye hai. Kul bikri ${todaySummary.salesRevenue} rupaye, samaan ki laagat ${todaySummary.eligibleCogs} rupaye, baaki kharch ${todaySummary.operatingExpenses} rupaye aur stock khareed ${todaySummary.inventoryPurchases} rupaye alag raha.`;

      return {
        ok: true,
        intent: 'query_earnings',
        title,
        detail,
        spokenReply,
        hindiReply,
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    if (
      todaySummary.coverageStatus === 'partial' &&
      todaySummary.grossProfit !== null &&
      todaySummary.netOperatingProfit !== null
    ) {
      const gp = todaySummary.grossProfit;
      const np = todaySummary.netOperatingProfit;
      const title = asksSalesFocus
        ? `Today's Sales: ${formatINR(todaySummary.salesRevenue)} · Partial Profit ${formatINR(np)}`
        : asksGross && !asksNet
        ? `Partial Gross Profit ${formatINR(gp)} (${todaySummary.coveragePercent}% cost coverage)`
        : `Partial Net Profit ${formatINR(np)} (${todaySummary.coveragePercent}% cost coverage)`;
      const detail = `Partial profit only: Sales Revenue ${formatINR(todaySummary.salesRevenue)} (${formatINR(todaySummary.coveredSalesRevenue)} across ${todaySummary.coveredSaleCount}/${todaySummary.saleCount} sales have buying costs). Eligible COGS: ${formatINR(todaySummary.eligibleCogs)}, Partial Gross Profit: ${formatINR(gp)}, Operating Expenses: ${formatINR(todaySummary.operatingExpenses)}, Partial Net Profit: ${formatINR(np)}. Remaining ${formatINR(todaySummary.uncoveredSalesRevenue)} sales lack buying costs. Inventory Purchases: ${formatINR(todaySummary.inventoryPurchases)} (separate) · Net Cash Flow: ${formatINR(todaySummary.netCashFlow)}.`;
      const spokenReply = asksSalesFocus
        ? `Today's sales revenue is ${todaySummary.salesRevenue} rupees across ${todaySummary.saleCount} sales. Operating expenses are ${todaySummary.operatingExpenses} rupees, inventory purchases are ${todaySummary.inventoryPurchases} rupees, and net cash flow is ${todaySummary.netCashFlow} rupees. Partial net profit is ${np} rupees on the ${todaySummary.coveragePercent} percent of sales with buying costs.`
        : asksGross && !asksNet
        ? `Partial gross profit is ${gp} rupees on ${todaySummary.coveredSalesRevenue} rupees of sales with buying costs, which is ${todaySummary.coveragePercent} percent of today's ${todaySummary.salesRevenue} rupees sales. ${todaySummary.uncoveredSalesRevenue} rupees of sales still lack buying costs.`
        : `Partial profit only, covering ${todaySummary.coveragePercent} percent of today's sales. On ${todaySummary.coveredSalesRevenue} rupees of sales with buying costs, partial gross profit is ${gp} rupees and partial net profit after ${todaySummary.operatingExpenses} rupees expenses is ${np} rupees. ${todaySummary.uncoveredSalesRevenue} rupees of sales lack buying costs.`;
      const hindiReply = asksSalesFocus
        ? `Aaj kul Sales Revenue ${todaySummary.salesRevenue} rupaye (${todaySummary.saleCount} sales) hai. Operating expenses ${todaySummary.operatingExpenses} rupaye, stock khareed ${todaySummary.inventoryPurchases} rupaye aur Net Cash Flow ${todaySummary.netCashFlow} rupaye hai. ${todaySummary.coveragePercent}% cost hisaab par Partial Net Profit ${np} rupaye hai.`
        : `Adhoora munafa (${todaySummary.coveragePercent}% hisaab): aaj ${todaySummary.salesRevenue} rupaye ki bikri mein se ${todaySummary.coveredSalesRevenue} rupaye par khareed keemat darj hai. Is par Partial Gross Profit ${gp} rupaye aur ${todaySummary.operatingExpenses} rupaye kharch ghatakar Partial Net Profit ${np} rupaye hai. Baaki ${todaySummary.uncoveredSalesRevenue} rupaye ki bikri par buying cost nahi hai.`;

      return {
        ok: true,
        intent: 'query_earnings',
        title,
        detail,
        spokenReply,
        hindiReply,
        updatedContext: {
          lastIntent: 'query_earnings',
          lastTimestamp: Date.now(),
        },
      };
    }

    return {
      ok: true,
      intent: 'query_earnings',
      title: `Today's Sales: ${formatINR(todaySummary.salesRevenue)} · Cash Flow ${formatINR(todaySummary.netCashFlow)}`,
      detail: `Sales Revenue: ${formatINR(todaySummary.salesRevenue)}, Inventory Purchases: ${formatINR(todaySummary.inventoryPurchases)} (separate), Operating Expenses: ${formatINR(todaySummary.operatingExpenses)} across ${todaySummary.transactionCount} entries. Net Cash Flow: ${formatINR(todaySummary.netCashFlow)}. Profit is unavailable because none of today's sales have item buying costs recorded.`,
      spokenReply: `Today you sold ${todaySummary.salesRevenue} rupees, spent ${todaySummary.inventoryPurchases} rupees on stock, and ${todaySummary.operatingExpenses} rupees on operating expenses. Net cash flow is ${todaySummary.netCashFlow} rupees. Profit cannot be calculated without item buying costs in inventory.`,
      hindiReply: `Aaj kul Sales Revenue ${todaySummary.salesRevenue} rupaye, stock khareed ${todaySummary.inventoryPurchases} rupaye aur Operating Expenses ${todaySummary.operatingExpenses} rupaye raha. Net Cash Flow ${todaySummary.netCashFlow} rupaye hai. Sahi munafa batane ke liye Inventory mein samaan ki khareed keemat jodein.`,
      updatedContext: {
        lastIntent: 'query_earnings',
        lastTimestamp: Date.now(),
      },
    };
  }

  if (isStockQuery && !matchedProduct) {
    const lowItems = products.filter((p) => p.quantity <= p.lowStockThreshold);
    const lowNames = lowItems.map((p) => `${p.name} (${p.quantity} ${p.unit})`).join(', ');
    return {
      ok: true,
      intent: 'query_stock',
      title: `${products.length} products tracked in inventory`,
      detail:
        lowItems.length > 0
          ? `Low stock alert (${lowItems.length}): ${lowNames}`
          : 'All inventory items are currently above minimum stock levels.',
      spokenReply:
        lowItems.length > 0
          ? `You have ${products.length} products in stock, and ${lowItems.length} items are running low: ${lowItems.map((i) => i.name).join(', ')}.`
          : `All ${products.length} products in your shop have healthy stock levels.`,
      hindiReply:
        lowItems.length > 0
          ? `Dukaan mein ${products.length} items hain, jismein ${lowItems.length} items kam ho rahe hain.`
          : `Dukaan mein sabhi ${products.length} items ka stock theek hai.`,
      updatedContext: {
        lastIntent: 'query_stock',
        lastTimestamp: Date.now(),
      },
    };
  }

  // 2B. AMBIGUOUS BUSINESS METRIC QUERY CLARIFICATION
  const isAmbiguousMetricQuery =
    numbers.length === 0 &&
    !matchedProduct &&
    /(hisaab|hisab|summary|report|analytics|kitna hua|kitni hui|kaisa chal|business status|हिसाब|रिपोर्ट|कितना हुआ)/.test(
      lower
    );

  if (isAmbiguousMetricQuery) {
    return {
      ok: false,
      ambiguityReason: 'ambiguous_query',
      intent: 'unknown',
      title: 'Please specify what business metric you want',
      detail:
        'Try asking: "Aaj kitni sales hui?", "Is hafte kitni bikri hui?", "Sabse zyada kya bika?", "Mera kharcha kis cheez mein zyada hua?", or "Kitne products low stock mein hain?"',
      spokenReply:
        'Please specify which figure you want — today’s sales, this week’s sales, top selling products, or top expenses.',
      hindiReply:
        'Kripya saaf puchein — kya aap aaj ki bikri, is hafte ki bikri, sabse zyada bikne wala samaan, ya kharch jaanna chahte hain?',
    };
  }

  // Reject zero or non-positive numbers explicitly
  if (numbers.length > 0 && numbers.every((n) => n <= 0)) {
    return {
      ok: false,
      intent: 'unknown',
      title: 'Amount or quantity must be greater than 0',
      detail: 'Please specify a positive rupee amount or quantity (e.g. "Sold goods worth 500 rupees").',
      spokenReply: 'Amount or quantity must be greater than zero.',
      hindiReply: 'Kripya shunya (0) se zyada rakam ya matra bolein.',
    };
  }

  // 3. FOLLOW-UP / CONTEXTUAL AMBIGUOUS COMMANDS: e.g. "Hor 200." / "Hor 2 kilo" / bare "500"
  const hasFollowUpCue =
    /\b(hor|aur|more|another|same|phir|bhi|extra|plus)\b|और|होर/.test(lower);
  const hasExplicitAction =
    /(sold|sell|sale|vech|vechya|vech ditta|bech|becha|bechi|bikri|hoi|purchase|purchased|bought|buy|khareed|kharid|khareedeya|kharidya|खरीदा|बेचा|बेची|बिक्री|expense|spent|spend|paid|pay|bill|rent|fare|transport|bhada|kharch|kharcha|kharchya|diya|ditta|refund|refunded|return|returned|wapas|waapas|wapsi|खर्च|खर्चा|दिया|बिल|किराया|भाड़ा|वापस|रिफंड|add|restock|reduce|remove|deduct|set|update|kam karo|ghatao|hatao|badhao|जोड़ो|कम)/.test(
      lower
    );

  const isFreshContext =
    context?.lastTimestamp && Date.now() - context.lastTimestamp < 10 * 60 * 1000;
  const contextProduct =
    isFreshContext && context?.lastProductId
      ? products.find((p) => p.id === context.lastProductId)
      : undefined;

  if (
    hasFollowUpCue &&
    !hasExplicitAction &&
    !matchedProduct &&
    !ambiguousProducts &&
    contextProduct &&
    detectedUnit &&
    numbers.length > 0
  ) {
    const rawQty = numberEntities.find((e) => e.role === 'quantity')?.value ?? numbers[0];
    const qtyInProductUnit = convertQuantityToProductUnit(rawQty, detectedUnit, contextProduct.unit);
    if (qtyInProductUnit <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Quantity must be greater than 0',
        detail: `Please specify a valid quantity in ${contextProduct.unit} for ${contextProduct.name}.`,
        spokenReply: 'Please specify a valid quantity above zero.',
        hindiReply: 'Kripya shunya se zyada sahi matra bolein.',
      };
    }
    const estAmount = Number((qtyInProductUnit * contextProduct.pricePerUnit).toFixed(2));
    if (estAmount <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Calculated amount is too small (₹0)',
        detail: `Please specify the rupee amount directly for ${qtyInProductUnit} ${contextProduct.unit} of ${contextProduct.name}.`,
        spokenReply: 'Calculated amount was zero rupees. Please specify the amount clearly.',
        hindiReply: 'Rakam ₹0 ban rahi hai. Kripya sahi rupaye bolein.',
      };
    }

    const followType = context?.lastIntent === 'purchase' ? 'purchase' : 'sale';
    const insufficient = followType === 'sale' && qtyInProductUnit > contextProduct.quantity;
    const snapshotUnitCost =
      followType === 'sale' &&
      typeof contextProduct.costPrice === 'number' &&
      Number.isFinite(contextProduct.costPrice) &&
      contextProduct.costPrice >= 0
        ? Number(contextProduct.costPrice.toFixed(2))
        : undefined;

    const tx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: followType,
      amount: estAmount,
      category: followType === 'sale' ? contextProduct.category : 'Stock Purchase',
      description: `${followType === 'sale' ? 'Sold' : 'Purchased'} ${qtyInProductUnit} ${contextProduct.unit} ${contextProduct.name}`,
      productId: contextProduct.id,
      itemName: contextProduct.name,
      quantity: qtyInProductUnit,
      unit: contextProduct.unit,
      unitCost: snapshotUnitCost,
      timestamp: new Date().toISOString(),
      source,
    };

    return {
      ok: true,
      requiresConfirmation: true,
      ambiguityReason: insufficient
        ? `Insufficient stock: only ${contextProduct.quantity} ${contextProduct.unit} of ${contextProduct.name} left.`
        : `Follow-up for ${contextProduct.name}: ${qtyInProductUnit} ${contextProduct.unit} (${formatINR(estAmount)}). Confirm before saving.`,
      insufficientStock: insufficient
        ? {
            productId: contextProduct.id,
            productName: contextProduct.name,
            requestedQty: qtyInProductUnit,
            availableQty: contextProduct.quantity,
            unit: contextProduct.unit,
            pricePerUnit: contextProduct.pricePerUnit,
          }
        : undefined,
      intent: followType,
      title: `Confirm ${followType === 'sale' ? 'Sale' : 'Stock Purchase'}: ${formatINR(estAmount)}`,
      detail: `${tx.description} · Confirm details before saving.`,
      spokenReply: `Did you mean ${qtyInProductUnit} ${contextProduct.unit} more of ${contextProduct.name} for ${estAmount} rupees? Please confirm.`,
      hindiReply: `Kya aap ${qtyInProductUnit} ${contextProduct.unit} aur ${contextProduct.hindiName || contextProduct.name} (${estAmount} rupaye) darj karna chahte hain? Confirm karein.`,
      newTransaction: tx,
      inventoryDelta: {
        productId: contextProduct.id,
        quantityChange: followType === 'sale' ? -qtyInProductUnit : qtyInProductUnit,
        productName: contextProduct.name,
        unit: contextProduct.unit,
      },
      updatedContext: {
        lastIntent: followType,
        lastAmount: estAmount,
        lastProductId: contextProduct.id,
        lastCategory: tx.category,
        lastTimestamp: Date.now(),
      },
    };
  }

  // Bare number or "Hor 200" without clear verb -> ALWAYS confirm before saving!
  if (
    (hasFollowUpCue || (!hasExplicitAction && !matchedProduct && !ambiguousProducts)) &&
    numbers.length > 0
  ) {
    const amount = Number(numbers[numbers.length - 1].toFixed(2));
    if (amount <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Amount must be greater than ₹0',
        detail: 'Please enter a valid positive rupee amount.',
        spokenReply: 'Amount must be greater than zero.',
        hindiReply: 'Kripya shunya se zyada rakam bolein.',
      };
    }

    const inferredType =
      isFreshContext &&
      (context?.lastIntent === 'expense' || context?.lastIntent === 'purchase')
        ? context.lastIntent
        : 'sale';

    const typeLabel =
      inferredType === 'sale'
        ? 'Sale'
        : inferredType === 'purchase'
        ? 'Stock Purchase'
        : 'Expense';
    const category =
      inferredType === 'sale'
        ? context?.lastCategory || 'Daily Counter Sale'
        : inferredType === 'purchase'
        ? 'Stock Purchase'
        : 'Shop Expense';

    const tx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: inferredType,
      amount,
      category,
      description:
        inferredType === 'sale'
          ? `Additional counter sale (${formatINR(amount)})`
          : inferredType === 'purchase'
          ? `Additional stock purchase (${formatINR(amount)})`
          : `Additional shop expense (${formatINR(amount)})`,
      timestamp: new Date().toISOString(),
      source,
    };

    const ambiguityReason =
      hasFollowUpCue && isFreshContext
        ? `Follow-up amount detected. Confirm if this is another ${formatINR(amount)} ${typeLabel}, or switch type below.`
        : `Unclear whether ${formatINR(amount)} is a Sale, Expense, or Stock Purchase. Please confirm before saving.`;

    return {
      ok: true,
      requiresConfirmation: true,
      ambiguityReason,
      intent: inferredType,
      title: `Confirm ${typeLabel}: ${formatINR(amount)}`,
      detail: ambiguityReason,
      spokenReply: `Did you mean another ${amount} rupees ${typeLabel}? Please tap confirm to record it.`,
      hindiReply: `Kya aap ${amount} rupaye ki ${typeLabel === 'Sale' ? 'bikri' : typeLabel === 'Expense' ? 'kharcha' : 'stock khareed'} darj karna chahte hain? Kripya confirm karein.`,
      newTransaction: tx,
      updatedContext: {
        lastIntent: inferredType,
        lastAmount: amount,
        lastCategory: category,
        lastTimestamp: Date.now(),
      },
    };
  }

  // If multiple products matched on an action command, ask user to clarify instead of guessing
  if (ambiguousProducts && ambiguousProducts.length > 1) {
    return buildAmbiguousProductOutcome(ambiguousProducts);
  }

  // 4. REFUND CLASSIFICATION (checked BEFORE Sale so "Paid customer 50 rupees refund" never becomes a sale!)
  const hasRefundCue =
    hasWordBoundaryMatch(lower, 'refund') ||
    hasWordBoundaryMatch(lower, 'refunded') ||
    hasWordBoundaryMatch(lower, 'wapas') ||
    hasWordBoundaryMatch(lower, 'waapas') ||
    hasWordBoundaryMatch(lower, 'wapsi') ||
    hasWordBoundaryMatch(lower, 'रिफंड') ||
    hasWordBoundaryMatch(lower, 'वापसी') ||
    hasWordBoundaryMatch(lower, 'वापस') ||
    /(customer\s+returned|returned\s+by\s+customer|return\s+(?:rupees|rs|₹|\d))/.test(lower);

  if (hasRefundCue && numbers.length > 0) {
    const resolved = resolveAmountAndQuantity(numberEntities, matchedProduct, detectedUnit);
    const amount = resolved.amount;

    if (!amount || amount <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Refund amount must be greater than ₹0',
        detail: 'Please specify the rupee amount refunded (e.g. "Paid customer 50 rupees refund").',
        spokenReply: 'Please specify a valid rupee amount for the refund.',
        hindiReply: 'Kripya refund ke liye sahi rupaye bolein.',
      };
    }

    const hasOutgoingCue =
      /(paid|pay|gave|give|diya|ditta|diye|to customer|customer ko|दिया|दिए)/.test(lower);
    const hasIncomingSupplierCue =
      /(supplier|vendor|distributor|wholesaler).*(received|got|mila)/.test(lower);
    const isAmbiguousDirection = !hasOutgoingCue && !hasIncomingSupplierCue;

    const tx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'expense',
      amount,
      category: 'Customer Refunds',
      description: text.length > 52 ? `${text.slice(0, 52)}…` : text,
      productId: matchedProduct?.id,
      itemName: matchedProduct?.name,
      timestamp: new Date().toISOString(),
      source,
    };

    if (isAmbiguousDirection || resolved.ambiguousRoles) {
      return {
        ok: true,
        requiresConfirmation: true,
        ambiguityReason: `Refund detected (${formatINR(amount)}). Confirm if this was paid out as an Expense or switch transaction type below.`,
        intent: 'expense',
        title: `Confirm Refund Expense: ${formatINR(amount)}`,
        detail: `Category: Customer Refunds · Confirm before saving.`,
        spokenReply: `Refund of ${amount} rupees detected. Please confirm to record it as an expense.`,
        hindiReply: `${amount} rupaye ka refund mila hai. Kharch ke roop mein darj karne ke liye confirm karein.`,
        newTransaction: tx,
        updatedContext: {
          lastIntent: 'expense',
          lastAmount: amount,
          lastCategory: 'Customer Refunds',
          lastTimestamp: Date.now(),
        },
      };
    }

    return {
      ok: true,
      intent: 'expense',
      title: `Customer refund ${formatINR(amount)} recorded`,
      detail: `Category: Customer Refunds · Recorded as outgoing expense (not counted in sales)`,
      spokenReply: `Recorded a customer refund expense of ${amount} rupees.`,
      hindiReply: `${amount} rupaye ka customer refund kharch mein record kar diya gaya.`,
      newTransaction: tx,
      updatedContext: {
        lastIntent: 'expense',
        lastAmount: amount,
        lastCategory: 'Customer Refunds',
        lastTimestamp: Date.now(),
      },
    };
  }

  // 5. VOICE STOCK ADJUSTMENTS (Set / Reduce / Add)
  const isSetStockIntent =
    /(set|make|update).*(stock|inventory|quantity)|(stock|inventory).*(to|set)/.test(lower) &&
    matchedProduct !== undefined &&
    numbers.length > 0;

  if (isSetStockIntent && matchedProduct) {
    const qtyEntity = numberEntities.find((e) => e.role === 'quantity');
    const rawTarget = qtyEntity ? qtyEntity.value : numbers[numbers.length - 1];
    const targetQty = roundStockQty(
      convertQuantityToProductUnit(rawTarget, qtyEntity?.unit ?? detectedUnit, matchedProduct.unit)
    );
    const diff = Number((targetQty - matchedProduct.quantity).toFixed(3));
    return {
      ok: true,
      requiresConfirmation: true,
      ambiguityReason: `Confirm setting ${matchedProduct.name} stock from ${matchedProduct.quantity} ${matchedProduct.unit} to ${targetQty} ${matchedProduct.unit}.`,
      intent: 'inventory_adjust',
      title: `Set ${matchedProduct.name} to ${targetQty} ${matchedProduct.unit}`,
      detail: `Current stock: ${matchedProduct.quantity} ${matchedProduct.unit} → New stock: ${targetQty} ${matchedProduct.unit}`,
      spokenReply: `Confirm updating ${matchedProduct.name} stock to ${targetQty} ${matchedProduct.unit}.`,
      hindiReply: `${matchedProduct.hindiName || matchedProduct.name} ka stock ${targetQty} ${matchedProduct.unit} set karne ke liye confirm karein.`,
      inventoryDelta: {
        productId: matchedProduct.id,
        quantityChange: diff,
        productName: matchedProduct.name,
        unit: matchedProduct.unit,
      },
      updatedContext: {
        lastIntent: 'inventory_add',
        lastProductId: matchedProduct.id,
        lastTimestamp: Date.now(),
      },
    };
  }

  const isReduceStockIntent =
    /(reduce|remove|deduct|minus|subtract|kam karo|ghatao|hatao|कम करो|घटाओ|हटाओ)/.test(lower) &&
    matchedProduct !== undefined &&
    numbers.length > 0;

  if (isReduceStockIntent && matchedProduct) {
    const qtyEntity = numberEntities.find((e) => e.role === 'quantity');
    const rawQty = qtyEntity ? qtyEntity.value : numbers[0];
    const qty = convertQuantityToProductUnit(
      rawQty,
      qtyEntity?.unit ?? detectedUnit,
      matchedProduct.unit
    );
    if (qty <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Reduction quantity must be greater than 0',
        detail: `Please enter a valid quantity in ${matchedProduct.unit} to reduce ${matchedProduct.name}.`,
        spokenReply: 'Quantity to reduce must be greater than zero.',
        hindiReply: 'Kripya ghatane ke liye shunya se zyada sahi matra bolein.',
      };
    }
    const insufficient = qty > matchedProduct.quantity;
    const projectedQty = roundStockQty(matchedProduct.quantity - qty);
    return {
      ok: true,
      requiresConfirmation: insufficient,
      ambiguityReason: insufficient
        ? `Only ${matchedProduct.quantity} ${matchedProduct.unit} of ${matchedProduct.name} is available.`
        : undefined,
      insufficientStock: insufficient
        ? {
            productId: matchedProduct.id,
            productName: matchedProduct.name,
            requestedQty: qty,
            availableQty: matchedProduct.quantity,
            unit: matchedProduct.unit,
            pricePerUnit: matchedProduct.pricePerUnit,
          }
        : undefined,
      intent: 'inventory_adjust',
      title: `Reduced ${matchedProduct.name} by ${qty} ${matchedProduct.unit}`,
      detail: insufficient
        ? `Only ${matchedProduct.quantity} ${matchedProduct.unit} in stock.`
        : `New stock: ${projectedQty} ${matchedProduct.unit}`,
      spokenReply: insufficient
        ? `Warning: only ${matchedProduct.quantity} ${matchedProduct.unit} of ${matchedProduct.name} left in stock.`
        : `Reduced ${matchedProduct.name} by ${qty} ${matchedProduct.unit}.`,
      hindiReply: insufficient
        ? `Savdhan: ${matchedProduct.hindiName || matchedProduct.name} sirf ${matchedProduct.quantity} ${matchedProduct.unit} bacha hai.`
        : `${matchedProduct.hindiName || matchedProduct.name} mein se ${qty} ${matchedProduct.unit} kam kar diya gaya.`,
      inventoryDelta: {
        productId: matchedProduct.id,
        quantityChange: -qty,
        productName: matchedProduct.name,
        unit: matchedProduct.unit,
      },
      updatedContext: {
        lastIntent: 'inventory_add',
        lastProductId: matchedProduct.id,
        lastTimestamp: Date.now(),
      },
    };
  }

  const isInventoryAddIntent =
    /(add|restock|put|increase|jodo|daalo|badhao|जोड़ो|जोड़ें|डालो|बढ़ाओ)/.test(lower) &&
    (/(inventory|stock|godown|shop|इन्वेंटरी|स्टॉक|दुकान)/.test(lower) ||
      detectedUnit !== undefined ||
      matchedProduct !== undefined) &&
    !/(sold|sale|vech|bech|बेचा|बेची|बिक्री|expense|kharch|खर्च)/.test(lower);

  if (isInventoryAddIntent && numbers.length > 0) {
    const resolved = resolveAmountAndQuantity(numberEntities, matchedProduct, detectedUnit);
    const qtyEntity = numberEntities.find((e) => e.role === 'quantity');
    const currencyEntity = numberEntities.find((e) => e.role === 'currency');

    const rawQty =
      qtyEntity?.value ??
      (!currencyEntity ? numbers[0] : numberEntities.find((e) => e !== currencyEntity)?.value);
    const purchaseAmount =
      currencyEntity?.value ??
      (qtyEntity && numbers.length >= 2 && resolved.amount ? resolved.amount : undefined);

    if (!rawQty || rawQty <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Quantity needed to update inventory',
        detail: 'Please include the quantity and unit (e.g. "Add 10 kg rice to inventory").',
        spokenReply: 'Please mention the quantity to add to inventory.',
        hindiReply: 'Inventory mein jodne ke liye matra (jaise 10 kilo) bolein.',
      };
    }

    if (matchedProduct) {
      const qty = convertQuantityToProductUnit(
        rawQty,
        qtyEntity?.unit ?? detectedUnit,
        matchedProduct.unit
      );
      if (qty <= 0) {
        return {
          ok: false,
          intent: 'unknown',
          title: 'Quantity is too small to add',
          detail: `Please specify a larger quantity in ${matchedProduct.unit} for ${matchedProduct.name}.`,
          spokenReply: 'Quantity is too small to add.',
          hindiReply: 'Yeh matra bahut kam hai. Kripya sahi matra bolein.',
        };
      }
      const unitToUse = matchedProduct.unit;
      const nextStockQty = roundStockQty(matchedProduct.quantity + qty);
      let tx: Transaction | undefined;
      if (purchaseAmount && purchaseAmount > 0) {
        tx = {
          id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'purchase',
          amount: Number(purchaseAmount.toFixed(2)),
          category: 'Stock Purchase',
          description: `Added ${qty} ${unitToUse} ${matchedProduct.name}`,
          productId: matchedProduct.id,
          itemName: matchedProduct.name,
          quantity: qty,
          unit: unitToUse,
          timestamp: new Date().toISOString(),
          source,
        };
      }

      return {
        ok: true,
        intent: 'inventory_add',
        title: `Added ${qty} ${unitToUse} of ${matchedProduct.name}`,
        detail: `New stock: ${nextStockQty} ${matchedProduct.unit}${purchaseAmount ? ` · Recorded ${formatINR(purchaseAmount)} purchase` : ''}`,
        spokenReply: `Added ${qty} ${unitToUse} of ${matchedProduct.name}. You now have ${nextStockQty} ${matchedProduct.unit} in stock.`,
        hindiReply: `${matchedProduct.hindiName || matchedProduct.name} mein ${qty} ${unitToUse} jod diya gaya. Ab kul stock ${nextStockQty} ${matchedProduct.unit} hai.`,
        newTransaction: tx,
        inventoryDelta: {
          productId: matchedProduct.id,
          quantityChange: qty,
          productName: matchedProduct.name,
          unit: matchedProduct.unit,
        },
        updatedContext: {
          lastIntent: 'inventory_add',
          lastProductId: matchedProduct.id,
          lastTimestamp: Date.now(),
        },
      };
    }

    const newName = inferUnknownProductName(text);
    const duplicateExisting = findDuplicateProductByName(products, newName);
    if (duplicateExisting) {
      const qty = convertQuantityToProductUnit(
        rawQty,
        qtyEntity?.unit ?? detectedUnit,
        duplicateExisting.unit
      );
      const nextStockQty = roundStockQty(duplicateExisting.quantity + qty);
      return {
        ok: true,
        requiresConfirmation: true,
        ambiguityReason: `"${duplicateExisting.name}" already exists in inventory. Confirm adding ${qty} ${duplicateExisting.unit} to existing stock.`,
        intent: 'inventory_add',
        title: `Add ${qty} ${duplicateExisting.unit} to ${duplicateExisting.name}`,
        detail: `Updated stock will be ${nextStockQty} ${duplicateExisting.unit}.`,
        spokenReply: `${duplicateExisting.name} is already in your inventory. Confirm adding ${qty} ${duplicateExisting.unit}.`,
        hindiReply: `${duplicateExisting.name} pehle se inventory mein hai. Kya ${qty} ${duplicateExisting.unit} ismein jod dein?`,
        inventoryDelta: {
          productId: duplicateExisting.id,
          quantityChange: qty,
          productName: duplicateExisting.name,
          unit: duplicateExisting.unit,
        },
        updatedContext: {
          lastIntent: 'inventory_add',
          lastProductId: duplicateExisting.id,
          lastTimestamp: Date.now(),
        },
      };
    }

    const unitToUse = qtyEntity?.unit || detectedUnit || 'pcs';
    const cleanNewQty = roundStockQty(rawQty);
    const newProduct: Product = {
      id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: newName,
      aliases: [newName.toLowerCase()],
      category: 'General Store',
      quantity: cleanNewQty,
      unit: unitToUse,
      pricePerUnit: 50,
      lowStockThreshold: Math.max(2, Math.round(cleanNewQty * 0.25)),
      updatedAt: new Date().toISOString(),
    };

    return {
      ok: true,
      requiresConfirmation: true,
      ambiguityReason: `"${newName}" is not in your inventory list yet. Confirm adding ${cleanNewQty} ${unitToUse} as a new product.`,
      intent: 'inventory_add',
      title: `Add new item: ${newName} (${cleanNewQty} ${unitToUse})`,
      detail: 'New item will be created with default ₹50/unit price (editable anytime).',
      spokenReply: `Confirm adding ${cleanNewQty} ${unitToUse} of ${newName} as a new product.`,
      hindiReply: `Kya naya item ${newName} (${cleanNewQty} ${unitToUse}) inventory mein jod dein?`,
      inventoryDelta: {
        newProduct,
        quantityChange: cleanNewQty,
        productName: newName,
        unit: unitToUse,
      },
      updatedContext: {
        lastIntent: 'inventory_add',
        lastTimestamp: Date.now(),
      },
    };
  }

  // 6. SALE INTENT
  const hasExplicitExpenseOrPaymentVerb =
    /(paid|pay|spent|spend|expense|kharch|kharcha|kharchya|diya|ditta|खर्च|खर्चा|दिया)/.test(lower);
  const isSaleIntent =
    /(sold|sell|sale|earned|received|vech|vechya|veche|vech ditta|bech|becha|bechi|beche|bech diya|bech ditta|bikri|bika|बेचा|बेची|बेचे|बिक्री|मिले)/.test(
      lower
    ) ||
    (/(customer)/.test(lower) && !hasExplicitExpenseOrPaymentVerb);

  if (isSaleIntent && numbers.length === 0 && matchedProduct) {
    return {
      ok: false,
      intent: 'unknown',
      title: `Quantity or amount needed for ${matchedProduct.name}`,
      detail: `Please mention how much ${matchedProduct.name} was sold or the rupee amount (e.g. "Sold 2 ${matchedProduct.name}" or "Sold ${matchedProduct.name} for 100 rupees").`,
      spokenReply: `Please tell me the quantity or rupee amount for ${matchedProduct.name}.`,
      hindiReply: `Kripya ${matchedProduct.hindiName || matchedProduct.name} ki matra ya rupaye bolein.`,
    };
  }

  if (isSaleIntent && numbers.length > 0) {
    const unknownCounted = detectUnknownCountedItem(numberEntities, matchedProduct);
    if (unknownCounted) {
      const displayWord =
        unknownCounted.word.charAt(0).toUpperCase() + unknownCounted.word.slice(1);
      return {
        ok: false,
        intent: 'unknown',
        title: `Clarify item "${displayWord}" (${unknownCounted.count} units vs rupees?)`,
        detail: `"${displayWord}" is not in your inventory, so Bol Sakhi cannot compute the sale amount from "${unknownCounted.count} ${unknownCounted.word}". Add "${displayWord}" in Inventory or include the rupee amount (e.g. "Sold ${unknownCounted.count} ${unknownCounted.word} for 50 rupees").`,
        spokenReply: `${displayWord} is not in your inventory. Please tell me the rupee amount for ${unknownCounted.count} ${unknownCounted.word}.`,
        hindiReply: `${displayWord} aapki inventory mein nahi hai. Kripya ${unknownCounted.count} ${unknownCounted.word} ki bikri ke rupaye bhi bolein.`,
      };
    }

    const resolved = resolveAmountAndQuantity(numberEntities, matchedProduct, detectedUnit);

    if (resolved.amount === undefined || resolved.amount <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title:
          resolved.qty !== undefined && !matchedProduct
            ? 'Please include the rupee amount for this sale'
            : 'Sale amount must be greater than ₹0',
        detail:
          resolved.qty !== undefined && !matchedProduct
            ? `Quantity (${resolved.qty} ${resolved.qtyUnit || 'units'}) was detected, but the item is not in inventory. Please say the rupee amount (e.g. "Sold 2 kg for 150 rupees").`
            : 'Calculated amount was ₹0 or missing. Please state the rupee amount clearly before saving.',
        spokenReply: 'Please specify a valid rupee amount above zero for this sale.',
        hindiReply: 'Kripya is bikri ke liye ₹0 se zyada sahi rakam bolein.',
      };
    }

    const amount = resolved.amount;
    const rawQtySold =
      matchedProduct && resolved.qty !== undefined
        ? convertQuantityToProductUnit(resolved.qty, resolved.qtyUnit, matchedProduct.unit)
        : undefined;
    if (matchedProduct && resolved.qty !== undefined && resolved.qty > 0 && rawQtySold === 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Quantity is too small to deduct',
        detail: `Please specify at least 0.001 ${matchedProduct.unit} for ${matchedProduct.name}.`,
        spokenReply: 'Quantity is too small to deduct from inventory.',
        hindiReply: 'Yeh matra bahut kam hai. Kripya sahi matra bolein.',
      };
    }
    const qtySold = rawQtySold;

    const insufficient =
      matchedProduct !== undefined && qtySold !== undefined && qtySold > matchedProduct.quantity;
    const snapshotUnitCost =
      matchedProduct &&
      qtySold &&
      qtySold > 0 &&
      typeof matchedProduct.costPrice === 'number' &&
      Number.isFinite(matchedProduct.costPrice) &&
      matchedProduct.costPrice >= 0
        ? Number(matchedProduct.costPrice.toFixed(2))
        : undefined;

    const tx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'sale',
      amount,
      category: matchedProduct ? matchedProduct.category : 'Daily Counter Sale',
      description:
        matchedProduct && qtySold
          ? `Sold ${qtySold} ${matchedProduct.unit} ${matchedProduct.name}`
          : matchedProduct
          ? `Sold ${matchedProduct.name}`
          : `Counter sale (${formatINR(amount)})`,
      productId: matchedProduct?.id,
      itemName: matchedProduct?.name,
      quantity: qtySold,
      unit: matchedProduct?.unit,
      unitCost: snapshotUnitCost,
      timestamp: new Date().toISOString(),
      source,
    };

    const needsConfirm =
      insufficient ||
      resolved.estimatedFromPrice ||
      resolved.ambiguousRoles ||
      resolved.unitlessMatchedQty !== undefined;

    const ambiguityReason = insufficient
      ? `Insufficient stock: you only have ${matchedProduct!.quantity} ${matchedProduct!.unit} of ${matchedProduct!.name} left, but entered ${qtySold} ${matchedProduct!.unit}.`
      : resolved.estimatedFromPrice && resolved.unitlessMatchedQty !== undefined
      ? `Interpreted "${resolved.unitlessMatchedQty}" as ${qtySold} ${matchedProduct!.unit} of ${matchedProduct!.name} at ${formatINR(matchedProduct!.pricePerUnit)}/${matchedProduct!.unit} = ${formatINR(amount)} (stock will reduce by ${qtySold} ${matchedProduct!.unit}). Confirm before saving.`
      : resolved.estimatedFromPrice
      ? `Calculated ${formatINR(amount)} using ${matchedProduct!.name} rate (${formatINR(matchedProduct!.pricePerUnit)}/${matchedProduct!.unit}). Confirm or adjust before saving.`
      : resolved.ambiguousRoles
      ? `Please confirm this ${formatINR(amount)} sale${matchedProduct ? ` (${matchedProduct.name})` : ''} before saving.`
      : undefined;

    return {
      ok: true,
      requiresConfirmation: needsConfirm,
      ambiguityReason,
      insufficientStock: insufficient
        ? {
            productId: matchedProduct!.id,
            productName: matchedProduct!.name,
            requestedQty: qtySold!,
            availableQty: matchedProduct!.quantity,
            unit: matchedProduct!.unit,
            pricePerUnit: matchedProduct!.pricePerUnit,
          }
        : undefined,
      intent: 'sale',
      title: needsConfirm
        ? `Confirm Sale: ${formatINR(amount)}`
        : `Sale ${formatINR(amount)} recorded`,
      detail:
        matchedProduct && qtySold
          ? `${tx.description} · ${insufficient ? `Only ${matchedProduct.quantity} ${matchedProduct.unit} in stock` : `Deducted ${qtySold} ${matchedProduct.unit} from stock`}`
          : `${tx.description} · Added to Today's Sales`,
      spokenReply: insufficient
        ? `Warning: only ${matchedProduct!.quantity} ${matchedProduct!.unit} of ${matchedProduct!.name} is in stock. Please confirm how you want to proceed.`
        : needsConfirm
        ? `Please confirm recording sale of ${amount} rupees.`
        : `Sale ${amount} rupees recorded.`,
      hindiReply: insufficient
        ? `Savdhan: ${matchedProduct!.hindiName || matchedProduct!.name} sirf ${matchedProduct!.quantity} ${matchedProduct!.unit} bacha hai. Kripya confirm karein.`
        : needsConfirm
        ? `${amount} rupaye ki bikri confirm karein.`
        : `Sale ₹${amount} record kar ditti.`,
      newTransaction: tx,
      inventoryDelta:
        matchedProduct && qtySold
          ? {
              productId: matchedProduct.id,
              quantityChange: -qtySold,
              productName: matchedProduct.name,
              unit: matchedProduct.unit,
            }
          : undefined,
      updatedContext: {
        lastIntent: 'sale',
        lastAmount: amount,
        lastProductId: matchedProduct?.id,
        lastCategory: tx.category,
        lastTimestamp: Date.now(),
      },
    };
  }

  // 7. PACKAGING & OPERATING EXPENSE VS MERCHANDISE STOCK PURCHASE
  const hasOperatingExpenseCue =
    /(expense|spent|spend|paid|pay|bill|rent|kiraya|bijli|electric|electricity|fare|bhada|transport|auto|rickshaw|petrol|diesel|fuel|polythene|plastic bag|carry\s*bag|bags?|packing|packaging|thaili|snack|snacks|lunch|staff|salary|mazdoori|cleaning|stationery|repair|kharch|kharcha|kharchya|diya|ditta|खर्च|खर्चा|दिया|बिल|किराया|भाड़ा|पैकिंग|थैली|मजदूरी)/.test(
      lower
    );
  const hasStockKeyword =
    /(?<![\p{L}\p{M}\p{N}])(stock|inventory|godown|maal|स्टॉक|माल)(?![\p{L}\p{M}\p{N}])/iu.test(
      lower
    );
  const hasPurchaseVerb =
    /(purchase|purchased|bought|buy|restock|kharida|kharidi|khareedeya|kharidya|khareed|kharid|खरीदा|खरीदी|लाया)/.test(
      lower
    );

  // If operating expense cue appears WITHOUT merchandise product or stock keyword -> Operating Expense!
  // (e.g. "Bought 50 rupees polythene bags", "Spent 150 rupees on electricity")
  const isOperatingExpense =
    hasOperatingExpenseCue && !matchedProduct && !hasStockKeyword;

  // Conflicting cues (e.g. "Bought 500 rupees polythene stock" or "Paid 200 rupees for tea" when tea is an inventory product)
  const hasPurchaseExpenseConflict =
    hasOperatingExpenseCue && (matchedProduct !== undefined || hasStockKeyword);

  if (isOperatingExpense && numbers.length > 0) {
    const resolved = resolveAmountAndQuantity(numberEntities, undefined, detectedUnit);
    const amount = resolved.amount;

    if (!amount || amount <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Expense amount must be greater than ₹0',
        detail: 'Please specify a positive rupee amount for this expense.',
        spokenReply: 'Expense amount must be greater than zero.',
        hindiReply: 'Kharch ke liye ₹0 se zyada rakam bolein.',
      };
    }

    const category = inferExpenseCategory(text);
    const tx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'expense',
      amount,
      category,
      description: text.length > 52 ? `${text.slice(0, 52)}…` : text,
      timestamp: new Date().toISOString(),
      source,
    };

    const needsConfirm = resolved.ambiguousRoles;
    return {
      ok: true,
      requiresConfirmation: needsConfirm,
      ambiguityReason: needsConfirm
        ? `Confirm recording ${formatINR(amount)} as a ${category} expense.`
        : undefined,
      intent: 'expense',
      title: needsConfirm
        ? `Confirm Expense: ${formatINR(amount)}`
        : `Expense ${formatINR(amount)} recorded`,
      detail: `Category: ${category} · Recorded under Today's Shop Expenses`,
      spokenReply: needsConfirm
        ? `Confirm an expense of ${amount} rupees under ${category}.`
        : `Recorded an expense of ${amount} rupees under ${category}.`,
      hindiReply: needsConfirm
        ? `${amount} rupaye ka ${category} kharch confirm karein.`
        : `${amount} rupaye ka kharcha (${category}) record kar ditta.`,
      newTransaction: tx,
      updatedContext: {
        lastIntent: 'expense',
        lastAmount: amount,
        lastCategory: category,
        lastTimestamp: Date.now(),
      },
    };
  }

  // 8. STOCK PURCHASE INTENT
  const isPurchaseIntent = hasPurchaseVerb || hasStockKeyword;

  if ((isPurchaseIntent || hasPurchaseExpenseConflict) && numbers.length > 0) {
    const resolved = resolveAmountAndQuantity(numberEntities, matchedProduct, detectedUnit);

    if (resolved.amount === undefined || resolved.amount <= 0) {
      return {
        ok: false,
        intent: 'unknown',
        title: 'Purchase amount must be greater than ₹0',
        detail: 'Please specify a valid rupee amount for this stock purchase.',
        spokenReply: 'Please specify a valid rupee amount above zero.',
        hindiReply: 'Kripya khareed ke liye ₹0 se zyada rakam bolein.',
      };
    }

    const amount = resolved.amount;
    const rawQtyBought =
      matchedProduct && resolved.qty !== undefined
        ? convertQuantityToProductUnit(resolved.qty, resolved.qtyUnit, matchedProduct.unit)
        : undefined;
    const qtyBought = rawQtyBought && rawQtyBought > 0 ? rawQtyBought : undefined;

    const tx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'purchase',
      amount,
      category: 'Stock Purchase',
      description:
        matchedProduct && qtyBought
          ? `Purchased ${qtyBought} ${matchedProduct.unit} ${matchedProduct.name}`
          : matchedProduct
          ? `Purchased stock of ${matchedProduct.name}`
          : `Purchased shop stock worth ${formatINR(amount)}`,
      productId: matchedProduct?.id,
      itemName: matchedProduct?.name,
      quantity: qtyBought,
      unit: matchedProduct?.unit,
      timestamp: new Date().toISOString(),
      source,
    };

    const needsConfirm =
      resolved.estimatedFromPrice || resolved.ambiguousRoles || hasPurchaseExpenseConflict;
    const ambiguityReason = hasPurchaseExpenseConflict
      ? `Unclear if ${formatINR(amount)} is a Shop Expense or Merchandise Stock Purchase. Please confirm below.`
      : resolved.estimatedFromPrice
      ? `Estimated purchase cost as ${formatINR(amount)} from retail rate. Please confirm before saving.`
      : resolved.ambiguousRoles
      ? `Please confirm this ${formatINR(amount)} stock purchase before saving.`
      : undefined;

    return {
      ok: true,
      requiresConfirmation: needsConfirm,
      ambiguityReason,
      intent: 'purchase',
      title: needsConfirm
        ? `Confirm Stock Purchase: ${formatINR(amount)}`
        : `Stock purchase ${formatINR(amount)} recorded`,
      detail:
        matchedProduct && qtyBought
          ? `${tx.description} · Added ${qtyBought} ${matchedProduct.unit} to inventory`
          : `${tx.description} · Recorded under Stock Purchases (separate from expenses)`,
      spokenReply: needsConfirm
        ? `Please confirm stock purchase of ${amount} rupees.`
        : `Recorded stock purchase of ${amount} rupees.`,
      hindiReply: needsConfirm
        ? `${amount} rupaye ki stock khareed confirm karein.`
        : `${amount} rupaye ki stock khareed darj kar ditti.`,
      newTransaction: tx,
      inventoryDelta:
        matchedProduct && qtyBought
          ? {
              productId: matchedProduct.id,
              quantityChange: qtyBought,
              productName: matchedProduct.name,
              unit: matchedProduct.unit,
            }
          : undefined,
      updatedContext: {
        lastIntent: 'purchase',
        lastAmount: amount,
        lastProductId: matchedProduct?.id,
        lastCategory: 'Stock Purchase',
        lastTimestamp: Date.now(),
      },
    };
  }

  // 9. UNKNOWN / GUIDANCE
  return {
    ok: false,
    intent: 'unknown',
    title: "Couldn't understand that command",
    detail:
      'Try saying: "Aaj 500 rupaye da samaan vechya", "Do kilo chawal vech ditta", "200 rupaye da stock khareedeya", or "Kitna munafa hoya aaj?"',
    spokenReply:
      'Sorry, I did not understand. Try saying: I sold goods worth 500 rupees, or how much did I earn today?',
    hindiReply:
      'Maaf kijiye, samajh nahi aaya. Boliye: "Aaj 500 rupaye da samaan vechya" ya "Kitna munafa hoya aaj?"',
  };
}
