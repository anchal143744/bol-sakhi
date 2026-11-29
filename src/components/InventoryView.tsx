import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  IndianRupee,
  Minus,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Product } from '../types/business';
import { formatINR } from '../utils/formatters';
import { roundStockQty } from '../utils/inventoryIntegrity';
import { ConfirmDialog } from './ConfirmDialog';
import { FeedbackBanner } from './FeedbackBanner';
import { MetricTile } from './MetricTile';

interface InventoryViewProps {
  products: Product[];
  onAdjustQuantity: (productId: string, delta: number) => void;
  onSaveProduct: (
    product: Omit<Product, 'id' | 'updatedAt' | 'aliases'> & { id?: string }
  ) => { ok: true } | { ok: false; error: string };
  onDeleteProduct: (productId: string) => void;
  deletedProductUndoLabel?: string | null;
  onUndoDeletedProduct?: () => void;
  undoFeedback?: { type: 'success' | 'error'; message: string } | null;
  onDismissUndoFeedback?: () => void;
}

const PRODUCT_CATEGORIES = [
  'Grains & Staples',
  'Pulses',
  'Oils & Ghee',
  'Beverages',
  'Dairy',
  'Snacks',
  'Household',
  'General Store',
];

const UNITS = ['kg', 'L', 'ml', 'pcs', 'g', 'pack', 'box'];

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  onAdjustQuantity,
  onSaveProduct,
  onDeleteProduct,
  deletedProductUndoLabel,
  onUndoDeletedProduct,
  undoFeedback,
  onDismissUndoFeedback,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'low'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [pendingDeleteProduct, setPendingDeleteProduct] = useState<Product | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [hindiName, setHindiName] = useState('');
  const [category, setCategory] = useState(PRODUCT_CATEGORIES[0]);
  const [quantity, setQuantity] = useState('10');
  const [unit, setUnit] = useState('kg');
  const [pricePerUnit, setPricePerUnit] = useState('50');
  const [costPrice, setCostPrice] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const stats = useMemo(() => {
    const totalValue = products.reduce((sum, p) => sum + p.quantity * p.pricePerUnit, 0);
    const lowStockItems = products.filter((p) => p.quantity <= p.lowStockThreshold);
    return {
      totalCount: products.length,
      totalValue,
      lowCount: lowStockItems.length,
    };
  }, [products]);

  const visibleProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (filterMode === 'low' && p.quantity > p.lowStockThreshold) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.hindiName && p.hindiName.toLowerCase().includes(q)) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, filterMode, searchQuery]);

  const openAddModal = () => {
    setEditingProduct(null);
    setFormError(null);
    setName('');
    setHindiName('');
    setCategory(PRODUCT_CATEGORIES[0]);
    setQuantity('10');
    setUnit('kg');
    setPricePerUnit('50');
    setCostPrice('');
    setLowStockThreshold('5');
    setModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setFormError(null);
    setName(product.name);
    setHindiName(product.hindiName || '');
    setCategory(product.category);
    setQuantity(String(product.quantity));
    setUnit(product.unit);
    setPricePerUnit(String(product.pricePerUnit));
    setCostPrice(product.costPrice !== undefined ? String(product.costPrice) : '');
    setLowStockThreshold(String(product.lowStockThreshold));
    setModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Product name is required.');
      return;
    }

    const parsedQty = Number(quantity);
    if (!Number.isFinite(parsedQty) || parsedQty < 0) {
      setFormError('Quantity must be 0 or greater.');
      return;
    }

    const parsedSell = Number(pricePerUnit);
    if (!Number.isFinite(parsedSell) || parsedSell < 0) {
      setFormError('Selling price must be 0 or greater.');
      return;
    }

    const parsedMin = Number(lowStockThreshold);
    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      setFormError('Low-stock alert threshold must be 0 or greater.');
      return;
    }

    let parsedCostPrice: number | undefined;
    const trimmedCost = costPrice.trim();
    if (trimmedCost !== '') {
      const n = Number(trimmedCost);
      if (!Number.isFinite(n) || n < 0) {
        setFormError('Buying price must be 0 or greater, or leave blank if unknown.');
        return;
      }
      parsedCostPrice = Number(n.toFixed(2));
    }

    const result = onSaveProduct({
      id: editingProduct?.id,
      name: trimmedName,
      hindiName: hindiName.trim() || undefined,
      category,
      quantity: roundStockQty(parsedQty),
      unit,
      pricePerUnit: Number(parsedSell.toFixed(2)),
      costPrice: parsedCostPrice,
      lowStockThreshold: roundStockQty(parsedMin),
    });

    if (!result.ok) {
      setFormError(result.error);
      return;
    }

    setFormError(null);
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[26px] font-semibold text-[#202824] tracking-tight">
            Shop Inventory
          </h1>
          <p className="text-sm text-[#525E57] mt-0.5">
            Update stock quantities, selling prices, and monitor low-stock items
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium whitespace-nowrap shrink-0 shadow-xs transition-ui cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Product</span>
        </button>
      </div>

      {/* Inventory Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4">
        <MetricTile
          label="Total Inventory Value"
          value={formatINR(stats.totalValue)}
          icon={IndianRupee}
          tone="forest"
          featured
          subtext="Estimated retail stock value"
        />
        <MetricTile
          label="Total Products"
          value={String(stats.totalCount)}
          icon={Package}
          tone="neutral"
          subtext="Active items in shop"
        />
        <MetricTile
          label="Low-Stock Alerts"
          value={String(stats.lowCount)}
          icon={AlertTriangle}
          tone={stats.lowCount > 0 ? 'danger' : 'positive'}
          subtext={stats.lowCount > 0 ? 'Items need restocking soon' : 'All items well stocked'}
        />
      </div>

      {/* Undo Product Deletion / Conflict Feedback */}
      {deletedProductUndoLabel && onUndoDeletedProduct && (
        <FeedbackBanner
          tone="info"
          role="status"
          message={deletedProductUndoLabel}
          actions={
            <button
              type="button"
              onClick={onUndoDeletedProduct}
              className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-[#DCE7DF] border border-[#B7D0BE] text-xs sm:text-sm font-medium text-[#173F35] whitespace-nowrap shrink-0 transition-ui cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Undo Delete</span>
            </button>
          }
        />
      )}

      {undoFeedback && (
        <FeedbackBanner
          tone={undoFeedback.type === 'error' ? 'danger' : 'success'}
          role={undoFeedback.type === 'error' ? 'alert' : 'status'}
          message={<span className="font-medium">{undoFeedback.message}</span>}
          onDismiss={onDismissUndoFeedback}
        />
      )}

      {/* Filter & Product List */}
      <div className="card-luxury rounded-2xl">
        <div className="p-4 border-b border-[#E7E1D6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl self-start">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-ui cursor-pointer ${
                filterMode === 'all'
                  ? 'bg-white text-[#173F35] shadow-xs border border-[#E7E1D6]'
                  : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              All Items ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('low')}
              className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-ui cursor-pointer ${
                filterMode === 'low'
                  ? 'bg-white text-[#B91C1C] shadow-xs border border-[#FECACA]'
                  : 'text-[#525E57] hover:text-[#202824]'
              }`}
            >
              Low Stock ({stats.lowCount})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#525E57] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products..."
              aria-label="Search inventory products"
              className="w-full min-h-[44px] pl-9 pr-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
            />
          </div>
        </div>

        {visibleProducts.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#202824]">
              {filterMode === 'low' ? 'No low-stock products right now' : 'No matching products'}
            </p>
            {filterMode !== 'low' && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium transition-ui cursor-pointer"
              >
                Add Product
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-[#EFECE4]">
            {visibleProducts.map((product) => {
              const isLow = product.quantity <= product.lowStockThreshold;
              const stockValue = product.quantity * product.pricePerUnit;

              return (
                <li
                  key={product.id}
                  className="p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F7F5EF]/60 transition-ui"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-semibold text-[#202824]">
                        {product.name}
                      </h3>
                      {product.hindiName && (
                        <span className="text-xs text-[#525E57]">({product.hindiName})</span>
                      )}
                      {isLow && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
                          <AlertTriangle className="w-3 h-3" />
                          Low stock
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#525E57]">
                      <span>{product.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-[#434E48]">
                        Sell {formatINR(product.pricePerUnit)} / {product.unit}
                      </span>
                      {product.costPrice !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num text-[#434E48]">
                            Buy {formatINR(product.costPrice)}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">Value {formatINR(stockValue)}</span>
                      {isLow && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#B91C1C]">
                            Min {product.lowStockThreshold} {product.unit}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Quantity Stepper + Edit / Delete */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="inline-flex items-center border border-[#E7E1D6] rounded-xl bg-[#F7F5EF]">
                      <button
                        type="button"
                        onClick={() => onAdjustQuantity(product.id, -1)}
                        disabled={product.quantity <= 0}
                        aria-label={`Decrease ${product.name} quantity`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#202824] hover:bg-[#EFECE4] disabled:opacity-35 rounded-l-xl transition-ui cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <span
                        className={`min-w-[84px] px-2 text-center font-mono-num text-sm font-semibold ${
                          isLow ? 'text-[#B91C1C]' : 'text-[#202824]'
                        }`}
                      >
                        {product.quantity} {product.unit}
                      </span>

                      <button
                        type="button"
                        onClick={() => onAdjustQuantity(product.id, 1)}
                        aria-label={`Increase ${product.name} quantity`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#173F35] hover:bg-[#DCE7DF] rounded-r-xl transition-ui cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(product)}
                        aria-label={`Edit ${product.name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#434E48] hover:text-[#173F35] hover:bg-[#DCE7DF]/60 transition-ui cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteProduct(product)}
                        aria-label={`Delete ${product.name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#525E57] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-ui cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#202824]/45 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setModalOpen(false);
            }
          }}
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-[#E7E1D6] p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1 bg-[#E7E1D6] rounded-full mx-auto mb-3 sm:hidden" aria-hidden="true" />
            <div className="flex items-center justify-between pb-4 border-b border-[#E7E1D6]">
              <h2 id="product-modal-title" className="font-display text-lg font-semibold text-[#202824]">
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#525E57] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prod-name" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Product Name
                  </label>
                  <input
                    id="prod-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. Basmati Rice"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="prod-hindi" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Hindi Name (Optional)
                  </label>
                  <input
                    id="prod-hindi"
                    type="text"
                    value={hindiName}
                    onChange={(e) => setHindiName(e.target.value)}
                    placeholder="e.g. चावल"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prod-cat" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                  Category
                </label>
                <select
                  id="prod-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
                >
                  {PRODUCT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prod-qty" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Quantity
                  </label>
                  <input
                    id="prod-qty"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    required
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl input-luxury font-mono-num text-base sm:text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="prod-unit" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Unit
                  </label>
                  <select
                    id="prod-unit"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl input-luxury text-base sm:text-sm"
                  >
                    {(UNITS.includes(unit) ? UNITS : [...UNITS, unit]).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="prod-price" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Selling Price (₹)
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    required
                    value={pricePerUnit}
                    onChange={(e) => {
                      setPricePerUnit(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl input-luxury font-mono-num text-base sm:text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="prod-cost" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Buying Price (₹, Optional)
                  </label>
                  <input
                    id="prod-cost"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={costPrice}
                    onChange={(e) => {
                      setCostPrice(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Optional"
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl input-luxury font-mono-num text-base sm:text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="prod-min" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Alert Below
                  </label>
                  <input
                    id="prod-min"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    required
                    value={lowStockThreshold}
                    onChange={(e) => {
                      setLowStockThreshold(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl input-luxury font-mono-num text-base sm:text-sm"
                  />
                </div>
              </div>
              <p className="text-xs text-[#525E57]">
                Buying Price helps calculate real profit on future sales of this item. Leave blank if unknown.
              </p>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#7F1D1D]"
                >
                  <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="pt-3 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl border border-[#E7E1D6] text-sm font-medium text-[#202824] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium transition-ui cursor-pointer"
                >
                  {editingProduct ? 'Save Changes' : 'Add to Inventory'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={pendingDeleteProduct !== null}
        title={pendingDeleteProduct ? `Delete "${pendingDeleteProduct.name}"?` : 'Delete product?'}
        message={
          pendingDeleteProduct
            ? `Are you sure you want to remove "${pendingDeleteProduct.name}" (${pendingDeleteProduct.quantity} ${pendingDeleteProduct.unit}) from your inventory? You can undo right after deleting.`
            : ''
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteProduct) {
            onDeleteProduct(pendingDeleteProduct.id);
          }
          setPendingDeleteProduct(null);
        }}
        onCancel={() => setPendingDeleteProduct(null)}
      />
    </div>
  );
};
