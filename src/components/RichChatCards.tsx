import React, { useState } from "react";
import {
  Check,
  FileSpreadsheet,
  Minus,
  Package,
  Plus,
  Printer,
  ShieldCheck,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import type {
  CartLineItem,
  OrderRecord,
  ProductItem,
  QuoteRecord,
  RichCardPayload,
  TicketRecord,
} from "../types/platform";
import { formatInr } from "../types/platform";

interface RichChatCardsProps {
  card: RichCardPayload;
  catalog: ProductItem[];
  cart: CartLineItem[];
  budgetInr: number;
  onAddToCart: (product: ProductItem, color: string) => void;
  onPlaceIn3D: (product: ProductItem, color: string) => void;
  onCompareProducts: (productIds: string[]) => void;
  onUpdateCartQty: (productId: string, delta: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onGenerateQuote: () => void;
  onPlaceOrder: () => void;
  onApproveQuote: (quote: QuoteRecord) => void;
  onViewInvoice: (order: OrderRecord) => void;
  onRequestReturn: (order: OrderRecord) => void;
  onReportDamage: (order: OrderRecord) => void;
}

const ORDER_STEPS = ["placed", "confirmed", "in_production", "dispatched", "delivered"] as const;

export const RichChatCards: React.FC<RichChatCardsProps> = ({
  card,
  catalog,
  cart,
  budgetInr,
  onAddToCart,
  onPlaceIn3D,
  onCompareProducts,
  onUpdateCartQty,
  onRemoveFromCart,
  onGenerateQuote,
  onPlaceOrder,
  onApproveQuote,
  onViewInvoice,
  onRequestReturn,
  onReportDamage,
}) => {
  const [selectedColors, setSelectedColors] = useState<Record<string, string>>({});

  if (card.kind === "products") {
    const items = card.productIds
      .map((id) => catalog.find((p) => p.id === id))
      .filter((p): p is ProductItem => Boolean(p));

    if (items.length === 0) return null;

    return (
      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#2F5D50] font-semibold">
              {card.title}
            </div>
            {card.subtitle && (
              <div className="text-[11px] text-[#5F6368]">{card.subtitle}</div>
            )}
          </div>
          {card.showCompareButton !== false && items.length >= 2 && (
            <button
              type="button"
              onClick={() => onCompareProducts(items.slice(0, 3).map((i) => i.id))}
              className="text-[11px] border border-[#D4D8D2] bg-white hover:bg-[#F4F4F1] px-2 py-1 text-[#1A1C1E] cursor-pointer"
            >
              Compare ({Math.min(3, items.length)})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {items.map((p) => {
            const activeColor = selectedColors[p.id] || p.colors[0] || "#D8CFC3";
            const lowStock = p.stockQty <= p.reorderLevel;
            return (
              <div
                key={p.id}
                className="border border-[#DCE0DA] bg-white overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[16/10] bg-[#ECECE8] overflow-hidden">
                  <img
                    src={p.imageUrl}
                    alt={p.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  <span className="absolute bottom-1.5 right-1.5 bg-[#1A1C1E]/85 text-white text-[11px] font-mono tabular-nums px-2 py-0.5">
                    {formatInr(p.priceInr)}
                  </span>
                </div>

                <div className="p-2.5 space-y-1.5 flex-1 flex flex-col">
                  <div className="text-[12.5px] font-semibold text-[#1A1C1E] leading-tight">
                    {p.name}
                  </div>
                  <div className="text-[11px] text-[#5F6368] leading-snug">
                    {p.material}
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10.5px] text-[#4A4E53] font-mono tabular-nums">
                    <span>
                      {p.widthM.toFixed(2)}×{p.depthM.toFixed(2)}×{p.heightM.toFixed(2)} m
                    </span>
                    <span className="text-right">
                      {p.warrantyMonths} mo warranty
                    </span>
                    <span>
                      {p.deliveryDays}d est. delivery
                    </span>
                    <span className={`text-right ${lowStock ? "text-[#8E5313]" : "text-[#2F5D50]"}`}>
                      {p.stockQty > 0 ? `${p.stockQty} in stock` : "Out of stock"}
                    </span>
                  </div>

                  {p.colors.length > 0 && (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {p.colors.map((c, idx) => (
                        <button
                          key={`${p.id}_${c}`}
                          type="button"
                          title={p.colorNames?.[idx] || c}
                          onClick={() =>
                            setSelectedColors((prev) => ({ ...prev, [p.id]: c }))
                          }
                          className={`w-4 h-4 border cursor-pointer ${
                            activeColor === c
                              ? "border-[#1A1C1E] ring-1 ring-[#1A1C1E]"
                              : "border-black/20"
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  )}

                  <div className="mt-auto pt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={p.stockQty <= 0}
                      onClick={() => onAddToCart(p, activeColor)}
                      className="flex-1 flex items-center justify-center gap-1 bg-[#2F5D50] hover:bg-[#264C41] disabled:opacity-40 text-white text-[11px] font-medium py-1.5 px-2 cursor-pointer"
                    >
                      <ShoppingCart className="w-3 h-3" />
                      Add to cart
                    </button>
                    <button
                      type="button"
                      onClick={() => onPlaceIn3D(p, activeColor)}
                      className="border border-[#D4D8D2] bg-white hover:bg-[#F4F4F1] text-[#1A1C1E] text-[11px] font-medium py-1.5 px-2 cursor-pointer"
                    >
                      In 3D
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (card.kind === "comparison") {
    const items = card.productIds
      .map((id) => catalog.find((p) => p.id === id))
      .filter((p): p is ProductItem => Boolean(p));
    if (items.length < 2) return null;

    return (
      <div className="mt-3 border border-[#DCE0DA] bg-white p-3 space-y-2 overflow-x-auto">
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#2F5D50] font-semibold">
          {card.title}
        </div>
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr className="border-b border-[#E2E4E1] text-left">
              <th className="py-1.5 pr-3 text-[#6E7378] font-medium">Spec</th>
              {items.map((p) => (
                <th key={p.id} className="py-1.5 px-2 text-[#1A1C1E] font-semibold">
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECECE8] text-[#3E4246]">
            <tr>
              <td className="py-1.5 pr-3 text-[#6E7378]">Price</td>
              {items.map((p) => (
                <td key={p.id} className="py-1.5 px-2 font-mono tabular-nums font-medium text-[#1A1C1E]">
                  {formatInr(p.priceInr)}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-[#6E7378]">Size (W×D×H)</td>
              {items.map((p) => (
                <td key={p.id} className="py-1.5 px-2 font-mono tabular-nums">
                  {p.widthM}×{p.depthM}×{p.heightM} m
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-[#6E7378]">Material</td>
              {items.map((p) => (
                <td key={p.id} className="py-1.5 px-2">
                  {p.material}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-[#6E7378]">Warranty</td>
              {items.map((p) => (
                <td key={p.id} className="py-1.5 px-2 font-mono tabular-nums">
                  {p.warrantyMonths} months
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-[#6E7378]">Est. Delivery</td>
              {items.map((p) => (
                <td key={p.id} className="py-1.5 px-2 font-mono tabular-nums">
                  {p.deliveryDays} days
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-[#6E7378]">Stock</td>
              {items.map((p) => (
                <td key={p.id} className="py-1.5 px-2 font-mono tabular-nums">
                  {p.stockQty} units
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  if (card.kind === "cart") {
    const subtotal = cart.reduce((s, i) => s + i.unitPriceInr * i.qty, 0);
    const gst = Math.round(subtotal * 0.18);
    const total = subtotal + gst;
    const remaining = budgetInr - total;
    const overBudget = budgetInr > 0 && remaining < 0;
    const pct = budgetInr > 0 ? Math.min(100, Math.round((total / budgetInr) * 100)) : 0;

    return (
      <div className="mt-3 border border-[#DCE0DA] bg-white p-3 space-y-2.5 text-[12px]">
        <div className="flex items-center justify-between">
          <span className="font-mono uppercase tracking-wider text-[10px] text-[#2F5D50] font-semibold">
            {card.title} ({cart.reduce((s, i) => s + i.qty, 0)} items)
          </span>
          {budgetInr > 0 && (
            <span className={`font-mono tabular-nums text-[11px] ${overBudget ? "text-[#8E2A1B]" : "text-[#4A4E53]"}`}>
              Budget {formatInr(budgetInr)}
            </span>
          )}
        </div>

        {cart.length === 0 ? (
          <div className="text-[12px] text-[#5F6368] py-1">
            Your cart is empty. Ask me to recommend furniture or lighting to add items.
          </div>
        ) : (
          <>
            <div className="divide-y divide-[#ECECE8]">
              {cart.map((item) => (
                <div key={item.productId} className="py-2 flex items-center gap-2">
                  <div
                    className="w-3.5 h-3.5 border border-black/20 shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-medium text-[#1A1C1E] truncate">
                      {item.name}
                    </div>
                    <div className="text-[10.5px] font-mono tabular-nums text-[#6E7378]">
                      {formatInr(item.unitPriceInr)} each
                    </div>
                  </div>
                  <div className="flex items-center border border-[#D4D8D2]">
                    <button
                      type="button"
                      onClick={() => onUpdateCartQty(item.productId, -1)}
                      className="p-1 hover:bg-[#F4F4F1] cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="px-2 text-[11px] font-mono tabular-nums">
                      {item.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateCartQty(item.productId, 1)}
                      className="p-1 hover:bg-[#F4F4F1] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveFromCart(item.productId)}
                    className="p-1 text-[#6E7378] hover:text-[#8E2A1B] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="border-t border-[#E2E4E1] pt-2 space-y-1 text-[11.5px] font-mono tabular-nums">
              <div className="flex justify-between text-[#5F6368]">
                <span>Subtotal</span>
                <span>{formatInr(subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#5F6368]">
                <span>Est. GST (18%)</span>
                <span>{formatInr(gst)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#1A1C1E]">
                <span>Total</span>
                <span>{formatInr(total)}</span>
              </div>
            </div>

            {budgetInr > 0 && (
              <div className="space-y-1">
                <div className="h-1.5 w-full bg-[#ECECE8] overflow-hidden">
                  <div
                    className={`h-full ${overBudget ? "bg-[#8E2A1B]" : "bg-[#2F5D50]"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className={`text-[11px] font-mono tabular-nums ${overBudget ? "text-[#8E2A1B]" : "text-[#2F5D50]"}`}>
                  {overBudget
                    ? `Over budget by ${formatInr(Math.abs(remaining))}`
                    : `${formatInr(remaining)} remaining in budget`}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onPlaceOrder}
                className="flex-1 bg-[#2F5D50] hover:bg-[#264C41] text-white text-[11.5px] font-medium py-1.5 px-3 cursor-pointer"
              >
                Place order (reserve)
              </button>
              <button
                type="button"
                onClick={onGenerateQuote}
                className="flex items-center gap-1 border border-[#D4D8D2] bg-white hover:bg-[#F4F4F1] text-[#1A1C1E] text-[11.5px] font-medium py-1.5 px-3 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Save quote
              </button>
            </div>
            <div className="text-[10.5px] text-[#6E7378]">
              Orders are saved as reservations (no real card charge in preview mode).
            </div>
          </>
        )}
      </div>
    );
  }

  if (card.kind === "quote") {
    const q = card.quote;
    return (
      <div className="mt-3 border border-[#DCE0DA] bg-white p-3 space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#2F5D50] font-semibold">
              Quotation · {q.quoteNumber}
            </div>
            <div className="font-semibold text-[#1A1C1E]">{q.title}</div>
          </div>
          <span className="text-[11px] font-mono uppercase text-[#4A4E53]">
            {q.status}
          </span>
        </div>
        <div className="space-y-0.5 text-[11.5px] font-mono tabular-nums border-t border-[#ECECE8] pt-2">
          <div className="flex justify-between text-[#5F6368]">
            <span>Subtotal ({q.lineCount} units)</span>
            <span>{formatInr(q.subtotalInr)}</span>
          </div>
          <div className="flex justify-between text-[#5F6368]">
            <span>GST (18%)</span>
            <span>{formatInr(q.taxInr)}</span>
          </div>
          <div className="flex justify-between font-semibold text-[#1A1C1E]">
            <span>Total</span>
            <span>{formatInr(q.totalInr)}</span>
          </div>
        </div>
        {q.notes && <div className="text-[11px] text-[#5F6368]">{q.notes}</div>}
        {q.status === "draft" && (
          <div className="text-[11px] text-[#8E5313]">
            Draft saved — awaiting sales review and dispatch before approval.
          </div>
        )}
        {q.status === "sent" && (
          <button
            type="button"
            onClick={() => onApproveQuote(q)}
            className="flex items-center gap-1 bg-[#2F5D50] hover:bg-[#264C41] text-white text-[11px] font-medium px-3 py-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Approve quote & place order
          </button>
        )}
      </div>
    );
  }

  if (card.kind === "order") {
    const o = card.order;
    const stepIdx = ORDER_STEPS.indexOf(o.status as (typeof ORDER_STEPS)[number]);
    return (
      <div className="mt-3 border border-[#DCE0DA] bg-white p-3 space-y-2.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Package className="w-4 h-4 text-[#2F5D50]" />
            <div>
              <div className="font-semibold text-[#1A1C1E] font-mono">
                {o.orderNumber}
              </div>
              <div className="text-[10.5px] text-[#5F6368]">
                {o.itemCount} unit(s) · Tracking {o.trackingRef || "Pending"}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="font-mono tabular-nums font-semibold text-[#1A1C1E]">
              {formatInr(o.totalInr)}
            </div>
            <div className="text-[10.5px] uppercase font-mono text-[#2F5D50]">
              {o.status.replace(/_/g, " ")}
            </div>
          </div>
        </div>

        {stepIdx >= 0 && (
          <div className="grid grid-cols-5 gap-1 pt-1">
            {ORDER_STEPS.map((st, idx) => (
              <div key={st} className="space-y-1">
                <div
                  className={`h-1 ${idx <= stepIdx ? "bg-[#2F5D50]" : "bg-[#E2E4E1]"}`}
                />
                <div className="text-[9.5px] capitalize text-[#6E7378] truncate">
                  {st.replace(/_/g, " ")}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="text-[11px] text-[#4A4E53] flex flex-wrap justify-between gap-2">
          <span>Payment: {o.paymentStatus}</span>
          <span>Est. delivery: {o.estimatedDelivery || "To confirm"}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#ECECE8]">
          <button
            type="button"
            onClick={() => onViewInvoice(o)}
            className="flex items-center gap-1 border border-[#D4D8D2] bg-white hover:bg-[#F4F4F1] text-[#1A1C1E] text-[11px] px-2.5 py-1 cursor-pointer"
          >
            <Printer className="w-3 h-3" />
            Invoice
          </button>
          <button
            type="button"
            onClick={() => onRequestReturn(o)}
            className="border border-[#D4D8D2] bg-white hover:bg-[#F4F4F1] text-[#4A4E53] text-[11px] px-2.5 py-1 cursor-pointer"
          >
            Request return
          </button>
          <button
            type="button"
            onClick={() => onReportDamage(o)}
            className="border border-[#F0D0CA] bg-[#FDF5F3] hover:bg-[#FBEAE6] text-[#8E2A1B] text-[11px] px-2.5 py-1 cursor-pointer"
          >
            Report damage
          </button>
        </div>
      </div>
    );
  }

  if (card.kind === "invoice") {
    const o = card.order;
    return (
      <div className="mt-3 border border-[#1A1C1E]/25 bg-white p-3.5 space-y-2 text-[11.5px]">
        <div className="flex items-start justify-between border-b border-[#E2E4E1] pb-2">
          <div>
            <div className="font-semibold text-[13px] text-[#1A1C1E]">ShopOne Tax Invoice</div>
            <div className="text-[10.5px] font-mono text-[#6E7378]">
              Invoice for {o.orderNumber} · {new Date(o.createdAtIso).toLocaleDateString("en-IN")}
            </div>
          </div>
          <span className="text-[10px] font-mono uppercase text-[#2F5D50]">
            {o.paymentStatus}
          </span>
        </div>
        <div className="space-y-1 font-mono tabular-nums">
          <div className="flex justify-between">
            <span className="text-[#5F6368]">Taxable Subtotal ({o.itemCount} items)</span>
            <span>{formatInr(o.subtotalInr)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#5F6368]">GST (18%)</span>
            <span>{formatInr(o.taxInr)}</span>
          </div>
          <div className="flex justify-between font-semibold border-t border-[#E2E4E1] pt-1 text-[#1A1C1E]">
            <span>Grand Total</span>
            <span>{formatInr(o.totalInr)}</span>
          </div>
        </div>
        <div className="text-[10.5px] text-[#6E7378]">
          Ship to: {o.shippingCity || "On file"} · Tracking: {o.trackingRef || "Pending"}
        </div>
      </div>
    );
  }

  if (card.kind === "tickets") {
    return (
      <div className="mt-3 border border-[#DCE0DA] bg-white p-3 space-y-2 text-[11.5px]">
        <div className="flex items-center gap-1.5 font-mono uppercase tracking-wider text-[10px] text-[#2F5D50] font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" />
          {card.title}
        </div>
        {card.tickets.length === 0 ? (
          <div className="text-[#5F6368]">No open requests found.</div>
        ) : (
          <div className="divide-y divide-[#ECECE8]">
            {card.tickets.map((t: TicketRecord) => (
              <div key={t.id} className="py-1.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[#1A1C1E]">{t.subject}</div>
                  <div className="text-[11px] text-[#5F6368]">{t.description}</div>
                </div>
                <span className="shrink-0 font-mono text-[10px] uppercase text-[#8E5313]">
                  {t.status.replace(/_/g, " ")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (card.kind === "ops_table") {
    return (
      <div className="mt-3 border border-[#DCE0DA] bg-white p-3 space-y-2 overflow-x-auto">
        <div>
          <div className="font-mono uppercase tracking-wider text-[10px] text-[#2F5D50] font-semibold">
            {card.title}
          </div>
          {card.subtitle && (
            <div className="text-[11px] text-[#5F6368]">{card.subtitle}</div>
          )}
        </div>
        {card.rows.length === 0 ? (
          <div className="text-[11.5px] text-[#5F6368]">No matching records right now.</div>
        ) : (
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="border-b border-[#E2E4E1] text-left">
                {card.columns.map((c) => (
                  <th key={c} className="py-1.5 pr-3 text-[#6E7378] font-medium whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECECE8]">
              {card.rows.map((row, idx) => (
                <tr key={idx}>
                  {row.cells.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`py-1.5 pr-3 whitespace-nowrap ${
                        row.highlight === "warn"
                          ? "text-[#8E2A1B] font-medium"
                          : row.highlight === "ok"
                          ? "text-[#2F5D50]"
                          : "text-[#1A1C1E]"
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {card.note && (
          <div className="text-[10.5px] text-[#6E7378] pt-1 border-t border-[#ECECE8]">
            {card.note}
          </div>
        )}
      </div>
    );
  }

  return null;
};
