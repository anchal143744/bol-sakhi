import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Product, TransactionType } from '../types/business';
import { roundStockQty } from '../utils/inventoryIntegrity';

interface QuickEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  onSubmitTransaction: (payload: {
    type: TransactionType;
    amount: number;
    category: string;
    description: string;
    productId?: string;
    quantity?: number;
  }) => void;
}

const CATEGORIES_BY_TYPE: Record<TransactionType, string[]> = {
  sale: ['Daily Counter Sale', 'Grains & Staples', 'Dairy & Beverages', 'Bulk Order', 'Other Sale'],
  purchase: ['Stock Purchase', 'Wholesale Mandi', 'Dairy Restock', 'Other Stock'],
  expense: [
    'Transport & Delivery',
    'Electricity & Utilities',
    'Shop Rent',
    'Packaging & Bags',
    'Staff & Refreshments',
    'Customer Refunds',
    'Shop Expense',
  ],
};

export const QuickEntryModal: React.FC<QuickEntryModalProps> = ({
  isOpen,
  onClose,
  products,
  onSubmitTransaction,
}) => {
  const [type, setType] = useState<TransactionType>('sale');
  const [amount, setAmount] = useState<string>('');
  const [category, setCategory] = useState<string>(CATEGORIES_BY_TYPE.sale[0]);
  const [description, setDescription] = useState<string>('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [quantity, setQuantity] = useState<string>('');

  const handleClose = () => {
    setAmount('');
    setDescription('');
    setSelectedProductId('');
    setQuantity('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!isOpen) return null;

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    setCategory(CATEGORIES_BY_TYPE[nextType][0]);
    if (nextType === 'expense') {
      setSelectedProductId('');
      setQuantity('');
    }
  };

  const selectedProduct = type !== 'expense' ? products.find((p) => p.id === selectedProductId) : undefined;
  const trimmedQty = quantity.trim();
  const parsedQty = trimmedQty ? Number(trimmedQty) : undefined;
  const validQty =
    parsedQty !== undefined && Number.isFinite(parsedQty) && parsedQty > 0
      ? roundStockQty(parsedQty)
      : undefined;
  const hasInvalidQty =
    type !== 'expense' &&
    selectedProduct !== undefined &&
    trimmedQty !== '' &&
    (validQty === undefined || validQty <= 0);
  const hasInsufficientStock =
    type === 'sale' &&
    selectedProduct !== undefined &&
    validQty !== undefined &&
    validQty > selectedProduct.quantity;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (hasInsufficientStock || hasInvalidQty) return;
    const numericAmount = parseFloat(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) return;

    const isStockLinked = type !== 'expense' && selectedProduct !== undefined;
    const finalProductId = isStockLinked ? selectedProduct.id : undefined;
    const finalQuantity = isStockLinked && validQty ? validQty : undefined;

    const fallbackDesc =
      isStockLinked && finalQuantity
        ? `${type === 'sale' ? 'Sold' : 'Purchased'} ${finalQuantity} ${selectedProduct.unit} ${selectedProduct.name}`
        : `${category} (${type})`;

    onSubmitTransaction({
      type,
      amount: Number(numericAmount.toFixed(2)),
      category,
      description: description.trim() || fallbackDesc,
      productId: finalProductId,
      quantity: finalQuantity,
    });

    handleClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#202824]/45 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-entry-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-[#E7E1D6] p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1 bg-[#E7E1D6] rounded-full mx-auto mb-3 sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between pb-4 border-b border-[#E7E1D6]">
          <div>
            <h2 id="quick-entry-title" className="font-display text-lg font-semibold text-[#202824]">
              Record Transaction
            </h2>
            <p className="text-xs text-[#525E57] mt-0.5">
              Quickly log a cash sale, stock purchase, or shop expense
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#525E57] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Type Segmented Switch */}
          <div>
            <label className="block text-xs font-semibold text-[#434E48] mb-1.5">Entry Type</label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#F7F5EF] border border-[#E7E1D6] rounded-xl">
              {(
                [
                  { id: 'sale', label: 'Sale (+)' },
                  { id: 'purchase', label: 'Stock Buy (-)' },
                  { id: 'expense', label: 'Expense (-)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTypeChange(tab.id)}
                  className={`min-h-[44px] px-2 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-ui whitespace-nowrap cursor-pointer ${
                    type === tab.id
                      ? 'bg-[#173F35] text-white shadow-xs'
                      : 'text-[#525E57] hover:text-[#202824]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Amount */}
          <div>
            <label htmlFor="entry-amount" className="block text-xs font-semibold text-[#434E48] mb-1.5">
              Amount (₹)
            </label>
            <input
              id="entry-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="any"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 500"
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl input-luxury font-mono-num text-base"
            />
          </div>

          {/* Category */}
          <div>
            <label htmlFor="entry-category" className="block text-xs font-semibold text-[#434E48] mb-1.5">
              Category
            </label>
            <select
              id="entry-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl input-luxury text-base sm:text-sm"
            >
              {CATEGORIES_BY_TYPE[type].map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            {type === 'expense' && category === 'Customer Refunds' && (
              <p className="mt-1.5 text-xs text-[#525E57]">
                Recorded as an outgoing refund expense (kept separate from Sales Revenue).
              </p>
            )}
          </div>

          {/* Optional Inventory Link for Sale / Purchase */}
          {type !== 'expense' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="entry-product"
                    className="block text-xs font-semibold text-[#434E48] mb-1.5"
                  >
                    Link Item (Optional)
                  </label>
                  <select
                    id="entry-product"
                    value={selectedProductId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedProductId(nextId);
                      if (!nextId) setQuantity('');
                    }}
                    className="w-full min-h-[46px] px-3 py-2.5 rounded-xl input-luxury text-base sm:text-sm"
                  >
                    <option value="">General / Multiple items</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.quantity} {p.unit})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="entry-qty" className="block text-xs font-semibold text-[#434E48] mb-1.5">
                    Qty ({selectedProduct ? selectedProduct.unit : 'units'})
                  </label>
                  <input
                    id="entry-qty"
                    type="number"
                    inputMode="decimal"
                    min="0.001"
                    step="any"
                    disabled={!selectedProductId}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl input-luxury font-mono-num text-base sm:text-sm disabled:opacity-50"
                  />
                </div>
              </div>

              {hasInvalidQty && (
                <p className="text-xs text-[#B91C1C]">
                  Please enter a quantity greater than 0 (or leave Qty blank).
                </p>
              )}

              {hasInsufficientStock && selectedProduct && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#7F1D1D]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                    <span>
                      Insufficient stock: only{' '}
                      <strong>
                        {selectedProduct.quantity} {selectedProduct.unit}
                      </strong>{' '}
                      of {selectedProduct.name} available.
                    </span>
                  </div>
                  {selectedProduct.quantity > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuantity(String(selectedProduct.quantity));
                        setAmount(
                          String(
                            Number((selectedProduct.quantity * selectedProduct.pricePerUnit).toFixed(2))
                          )
                        );
                      }}
                      className="min-h-[44px] px-2.5 rounded-lg font-semibold text-[#173F35] hover:bg-white/70 underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Use {selectedProduct.quantity} {selectedProduct.unit}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Note / Description */}
          <div>
            <label htmlFor="entry-desc" className="block text-xs font-semibold text-[#434E48] mb-1.5">
              Short Note
            </label>
            <input
              id="entry-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Afternoon counter sale or auto fare"
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl input-luxury text-base sm:text-sm"
            />
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl border border-[#E7E1D6] text-sm font-medium text-[#202824] hover:bg-[#F7F5EF] transition-ui cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={hasInsufficientStock || hasInvalidQty}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl bg-[#173F35] hover:bg-[#12332B] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-medium transition-ui cursor-pointer"
            >
              Save Entry
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
