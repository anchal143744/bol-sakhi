import { Product, Transaction } from '../types/business';

/**
 * Rounds inventory quantities cleanly to 3 decimal places (supporting grams/mL
 * conversions such as 0.005 kg or 0.255 L) and clamps at 0.
 */
export function roundStockQty(qty: number): number {
  if (!Number.isFinite(qty)) return 0;
  return Math.max(0, Number(qty.toFixed(3)));
}

/**
 * Resolves the inventory product referenced by a transaction.
 * When productId is present, only that exact ID is matched so renaming or
 * deleting the original product can never silently reassign history to
 * another product with a similar or recycled name.
 * Falls back to exact unique name matching only for legacy transactions that
 * predate productId.
 */
export function findProductForTransaction(
  products: Product[],
  tx: Pick<Transaction, 'productId' | 'itemName'>
): Product | undefined {
  if (tx.productId) {
    return products.find((p) => p.id === tx.productId);
  }
  if (tx.itemName) {
    const key = tx.itemName.trim().toLowerCase();
    if (!key) return undefined;
    const matches = products.filter((p) => p.name.trim().toLowerCase() === key);
    if (matches.length === 1) {
      return matches[0];
    }
  }
  return undefined;
}

/**
 * Checks whether another product already uses the same trimmed, case-insensitive name.
 */
export function findDuplicateProductByName(
  products: Product[],
  candidateName: string,
  excludeProductId?: string
): Product | undefined {
  const key = candidateName.trim().toLowerCase();
  if (!key) return undefined;
  return products.find(
    (p) => p.id !== excludeProductId && p.name.trim().toLowerCase() === key
  );
}

/**
 * Applies a stock delta to a product by ID using 3-decimal precision and returns
 * the exact applied delta for accurate Undo reversal.
 */
export function applyStockDelta(
  products: Product[],
  productId: string,
  delta: number
): { products: Product[]; actualDelta: number } {
  let actualDelta = 0;
  const now = new Date().toISOString();

  const nextProducts = products.map((p) => {
    if (p.id !== productId) return p;
    const nextQty = roundStockQty(p.quantity + delta);
    actualDelta = Number((nextQty - p.quantity).toFixed(3));
    return {
      ...p,
      quantity: nextQty,
      updatedAt: now,
    };
  });

  return { products: nextProducts, actualDelta };
}

export type SaveProductResult =
  | {
      ok: true;
      products: Product[];
      savedProduct: Product;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Creates or updates a product while rejecting duplicate trimmed, case-insensitive
 * product names and keeping aliases clean on renames without merging distinct IDs.
 */
export function saveProductSafely(
  products: Product[],
  data: Omit<Product, 'id' | 'updatedAt' | 'aliases'> & { id?: string }
): SaveProductResult {
  const trimmedName = data.name.trim();
  if (!trimmedName) {
    return { ok: false, error: 'Product name is required.' };
  }

  const duplicate = findDuplicateProductByName(products, trimmedName, data.id);
  if (duplicate) {
    return {
      ok: false,
      error: `A product named "${duplicate.name}" already exists in inventory. Please use a different name.`,
    };
  }

  const now = new Date().toISOString();
  const trimmedHindi = data.hindiName?.trim() || undefined;
  const cleanQty = roundStockQty(data.quantity);
  const cleanPrice = Math.max(0, Number(data.pricePerUnit.toFixed(2)));
  const cleanCostPrice =
    typeof data.costPrice === 'number' && Number.isFinite(data.costPrice) && data.costPrice >= 0
      ? Number(data.costPrice.toFixed(2))
      : undefined;
  const cleanThreshold = roundStockQty(data.lowStockThreshold);

  if (data.id) {
    let updatedProduct: Product | null = null;
    const nextProducts = products.map((p) => {
      if (p.id !== data.id) return p;
      const oldNameKey = p.name.trim().toLowerCase();
      const oldHindiKey = p.hindiName?.trim().toLowerCase();
      const preservedAliases = p.aliases.filter((alias) => {
        const a = alias.trim().toLowerCase();
        if (a === oldNameKey && oldNameKey !== trimmedName.toLowerCase()) return false;
        if (oldHindiKey && a === oldHindiKey && oldHindiKey !== trimmedHindi?.toLowerCase()) {
          return false;
        }
        return true;
      });

      const nextAliases = Array.from(
        new Set([
          ...preservedAliases,
          trimmedName.toLowerCase(),
          ...(trimmedHindi ? [trimmedHindi.toLowerCase()] : []),
        ])
      );

      updatedProduct = {
        ...p,
        name: trimmedName,
        hindiName: trimmedHindi,
        category: data.category,
        quantity: cleanQty,
        unit: data.unit,
        pricePerUnit: cleanPrice,
        costPrice: cleanCostPrice,
        lowStockThreshold: cleanThreshold,
        aliases: nextAliases,
        updatedAt: now,
      };
      return updatedProduct;
    });

    if (!updatedProduct) {
      return { ok: false, error: 'Product could not be found to update.' };
    }
    return { ok: true, products: nextProducts, savedProduct: updatedProduct };
  }

  const newProduct: Product = {
    id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: trimmedName,
    hindiName: trimmedHindi,
    aliases: [
      trimmedName.toLowerCase(),
      ...(trimmedHindi ? [trimmedHindi.toLowerCase()] : []),
    ],
    category: data.category,
    quantity: cleanQty,
    unit: data.unit,
    pricePerUnit: cleanPrice,
    costPrice: cleanCostPrice,
    lowStockThreshold: cleanThreshold,
    updatedAt: now,
  };

  return {
    ok: true,
    products: [newProduct, ...products],
    savedProduct: newProduct,
  };
}
