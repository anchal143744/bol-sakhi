import { Product } from '../types/business';

export interface DeletedProductSnapshot {
  product: Product;
  index: number;
}

export type RestoreDeletedProductResult =
  | {
      restored: true;
      products: Product[];
    }
  | {
      restored: false;
      products: Product[];
      error: string;
    };

/**
 * Safely restores a previously deleted product into inventory without
 * overwriting or duplicating any product with the same ID or name.
 */
export function restoreDeletedProduct(
  currentProducts: Product[],
  deleted: DeletedProductSnapshot
): RestoreDeletedProductResult {
  const targetNameKey = deleted.product.name.trim().toLowerCase();

  const matchingById = currentProducts.find((p) => p.id === deleted.product.id);
  const matchingByName = currentProducts.find(
    (p) => p.name.trim().toLowerCase() === targetNameKey
  );

  if (matchingById || matchingByName) {
    const conflictName = matchingByName?.name || deleted.product.name;
    return {
      restored: false,
      products: currentProducts,
      error: matchingByName
        ? `Could not undo deletion: a product named "${conflictName}" already exists in inventory. Your existing product was kept.`
        : `Could not undo deletion: a product with matching ID already exists in inventory. Your existing product was kept.`,
    };
  }

  const nextProducts = [...currentProducts];
  const insertAt = Math.max(0, Math.min(deleted.index, nextProducts.length));
  nextProducts.splice(insertAt, 0, deleted.product);

  return {
    restored: true,
    products: nextProducts,
  };
}
