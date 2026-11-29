import { CreditEntry, Product, SpeechLang, Transaction } from '../types/business';

export interface BolSakhiBackup {
  app: 'Bol Sakhi';
  version: 1;
  exportedAt: string;
  settings: {
    speechLang: SpeechLang;
    isDemoData: boolean;
  };
  products: Product[];
  transactions: Transaction[];
  creditEntries?: CreditEntry[];
}

export type BackupValidationResult =
  | {
      ok: true;
      backup: BolSakhiBackup;
    }
  | {
      ok: false;
      error: string;
    };

export function createBackupPayload(params: {
  products: Product[];
  transactions: Transaction[];
  creditEntries?: CreditEntry[];
  speechLang: SpeechLang;
  isDemoData: boolean;
}): BolSakhiBackup {
  return {
    app: 'Bol Sakhi',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      speechLang: params.speechLang,
      isDemoData: params.isDemoData,
    },
    products: params.products,
    transactions: params.transactions,
    creditEntries: params.creditEntries ?? [],
  };
}

function isFiniteNonNegative(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function validateProduct(raw: unknown): Product | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;

  if (typeof p.id !== 'string' || !p.id.trim()) return null;
  if (typeof p.name !== 'string' || !p.name.trim()) return null;
  if (!isFiniteNonNegative(p.quantity)) return null;
  if (typeof p.unit !== 'string' || !p.unit.trim()) return null;
  if (!isFiniteNonNegative(p.pricePerUnit)) return null;
  if (!isFiniteNonNegative(p.lowStockThreshold)) return null;
  if (p.costPrice !== undefined && p.costPrice !== null && !isFiniteNonNegative(p.costPrice)) {
    return null;
  }

  const aliases = Array.isArray(p.aliases)
    ? p.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
    : [p.name.toLowerCase()];

  return {
    id: p.id,
    name: p.name.trim(),
    hindiName: typeof p.hindiName === 'string' && p.hindiName.trim() ? p.hindiName.trim() : undefined,
    aliases: aliases.length > 0 ? aliases : [p.name.toLowerCase()],
    category: typeof p.category === 'string' && p.category.trim() ? p.category.trim() : 'General Store',
    quantity: p.quantity,
    unit: p.unit.trim(),
    pricePerUnit: p.pricePerUnit,
    costPrice: isFiniteNonNegative(p.costPrice) ? Number(p.costPrice.toFixed(2)) : undefined,
    lowStockThreshold: p.lowStockThreshold,
    updatedAt:
      typeof p.updatedAt === 'string' && !Number.isNaN(Date.parse(p.updatedAt))
        ? p.updatedAt
        : new Date().toISOString(),
  };
}

function validateTransaction(raw: unknown): Transaction | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;

  if (typeof t.id !== 'string' || !t.id.trim()) return null;
  if (t.type !== 'sale' && t.type !== 'expense' && t.type !== 'purchase') return null;
  if (typeof t.amount !== 'number' || !Number.isFinite(t.amount) || t.amount <= 0) return null;
  if (typeof t.category !== 'string' || !t.category.trim()) return null;
  if (typeof t.description !== 'string' || !t.description.trim()) return null;
  if (typeof t.timestamp !== 'string' || Number.isNaN(Date.parse(t.timestamp))) return null;
  if (t.unitCost !== undefined && t.unitCost !== null && !isFiniteNonNegative(t.unitCost)) {
    return null;
  }

  return {
    id: t.id,
    type: t.type,
    amount: t.amount,
    category: t.category.trim(),
    description: t.description.trim(),
    productId: typeof t.productId === 'string' && t.productId.trim() ? t.productId.trim() : undefined,
    itemName: typeof t.itemName === 'string' && t.itemName.trim() ? t.itemName.trim() : undefined,
    quantity: isFiniteNonNegative(t.quantity) ? t.quantity : undefined,
    unit: typeof t.unit === 'string' && t.unit.trim() ? t.unit.trim() : undefined,
    unitCost: isFiniteNonNegative(t.unitCost) ? Number(t.unitCost.toFixed(2)) : undefined,
    timestamp: t.timestamp,
    source: t.source === 'voice' ? 'voice' : 'manual',
  };
}

function validateCreditEntry(raw: unknown): CreditEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;

  if (typeof c.id !== 'string' || !c.id.trim()) return null;
  if (typeof c.partyName !== 'string' || !c.partyName.trim()) return null;
  if (typeof c.amount !== 'number' || !Number.isFinite(c.amount) || c.amount <= 0) return null;
  if (c.direction !== 'owed_to_shop' && c.direction !== 'owed_by_shop') return null;
  if (c.status !== 'pending' && c.status !== 'paid') return null;
  if (typeof c.note !== 'string') return null;
  if (typeof c.createdAt !== 'string' || Number.isNaN(Date.parse(c.createdAt))) return null;
  if (
    c.paidAt !== undefined &&
    c.paidAt !== null &&
    (typeof c.paidAt !== 'string' || Number.isNaN(Date.parse(c.paidAt)))
  ) {
    return null;
  }

  return {
    id: c.id,
    partyName: c.partyName.trim(),
    amount: Number(c.amount.toFixed(2)),
    direction: c.direction,
    status: c.status,
    note: c.note.trim(),
    createdAt: c.createdAt,
    paidAt: typeof c.paidAt === 'string' ? c.paidAt : undefined,
    settledTransactionId:
      typeof c.settledTransactionId === 'string' && c.settledTransactionId.trim()
        ? c.settledTransactionId.trim()
        : undefined,
    source: c.source === 'voice' ? 'voice' : 'manual',
  };
}

export function parseAndValidateBackup(rawText: string): BackupValidationResult {
  if (!rawText || !rawText.trim()) {
    return {
      ok: false,
      error: 'The selected file is empty. Please choose a valid Bol Sakhi JSON backup file.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'This file is not valid JSON. Please choose a .json backup file exported from Bol Sakhi.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Backup file format is invalid.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.app !== 'Bol Sakhi') {
    return {
      ok: false,
      error: 'This JSON file does not appear to be a Bol Sakhi backup.',
    };
  }

  if (obj.version !== 1) {
    return {
      ok: false,
      error: 'Unsupported backup version.',
    };
  }

  if (!Array.isArray(obj.products) || !Array.isArray(obj.transactions)) {
    return {
      ok: false,
      error: 'Backup file is missing products or transactions lists.',
    };
  }

  const validProducts: Product[] = [];
  for (let i = 0; i < obj.products.length; i++) {
    const valid = validateProduct(obj.products[i]);
    if (!valid) {
      return {
        ok: false,
        error: `Backup contains an invalid product entry at row ${i + 1}. Restore cancelled to protect your data.`,
      };
    }
    validProducts.push(valid);
  }

  const validTransactions: Transaction[] = [];
  for (let i = 0; i < obj.transactions.length; i++) {
    const valid = validateTransaction(obj.transactions[i]);
    if (!valid) {
      return {
        ok: false,
        error: `Backup contains an invalid transaction entry at row ${i + 1}. Restore cancelled to protect your data.`,
      };
    }
    validTransactions.push(valid);
  }

  const validCreditEntries: CreditEntry[] = [];
  if (obj.creditEntries !== undefined) {
    if (!Array.isArray(obj.creditEntries)) {
      return {
        ok: false,
        error: 'Backup contains an invalid creditEntries list. Restore cancelled to protect your data.',
      };
    }
    for (let i = 0; i < obj.creditEntries.length; i++) {
      const valid = validateCreditEntry(obj.creditEntries[i]);
      if (!valid) {
        return {
          ok: false,
          error: `Backup contains an invalid Udhaar credit entry at row ${i + 1}. Restore cancelled to protect your data.`,
        };
      }
      validCreditEntries.push(valid);
    }
  }

  const rawSettings =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Record<string, unknown>)
      : {};

  const speechLang: SpeechLang = rawSettings.speechLang === 'hi-IN' ? 'hi-IN' : 'en-IN';
  const isDemoData = typeof rawSettings.isDemoData === 'boolean' ? rawSettings.isDemoData : false;

  return {
    ok: true,
    backup: {
      app: 'Bol Sakhi',
      version: 1,
      exportedAt:
        typeof obj.exportedAt === 'string' && !Number.isNaN(Date.parse(obj.exportedAt))
          ? obj.exportedAt
          : new Date().toISOString(),
      settings: {
        speechLang,
        isDemoData,
      },
      products: validProducts,
      transactions: validTransactions,
      creditEntries: validCreditEntries,
    },
  };
}

function escapeCsvCell(value: string | number | undefined): string {
  if (value === undefined || value === null) return '';
  let str = String(value);
  // Protect spreadsheet tools from formula injection on leading =, +, -, @
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateTransactionsCsv(transactions: Transaction[]): string {
  const headers = [
    'Date',
    'Time',
    'Type',
    'Category',
    'Description',
    'Product',
    'Quantity',
    'Unit',
    'Amount (INR)',
    'Source',
  ];

  const rows = transactions.map((tx) => {
    const d = new Date(tx.timestamp);
    const dateStr = Number.isNaN(d.getTime())
      ? tx.timestamp
      : d.toLocaleDateString('en-IN', { year: 'numeric', month: '2-digit', day: '2-digit' });
    const timeStr = Number.isNaN(d.getTime())
      ? ''
      : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    const typeLabel =
      tx.type === 'sale' ? 'Sale' : tx.type === 'purchase' ? 'Stock Purchase' : 'Expense';

    return [
      escapeCsvCell(dateStr),
      escapeCsvCell(timeStr),
      escapeCsvCell(typeLabel),
      escapeCsvCell(tx.category),
      escapeCsvCell(tx.description),
      escapeCsvCell(tx.itemName),
      escapeCsvCell(tx.quantity),
      escapeCsvCell(tx.unit),
      escapeCsvCell(tx.amount),
      escapeCsvCell(tx.source === 'voice' ? 'Voice' : 'Manual'),
    ].join(',');
  });

  // Prefix UTF-8 BOM for proper Unicode/Hindi display in Microsoft Excel on Windows
  return `\uFEFF${headers.join(',')}\r\n${rows.join('\r\n')}`;
}

export type DownloadResult = { ok: true } | { ok: false; error: string };

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string
): DownloadResult {
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return {
      ok: false,
      error: 'File download is unavailable in this browser environment.',
    };
  }
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Could not download backup file. Check browser download permissions and try again.',
    };
  }
}

export function getDateStamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
