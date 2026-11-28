import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { money, prettyDate } from "../format";
import { shippingFor } from "../commerce";
import { useDocumentTitle } from "../hooks";
import { useAuth } from "../context/AuthContext";
import { useShop } from "../context/ShopContext";
import { Empty, PageHeader } from "../components/ui";

export function Cart() {
  useDocumentTitle("Bag");
  const { cart, updateQty, removeFromCart, subtotal } = useShop();
  const shipping = shippingFor(subtotal);
  return (
    <div className="page wrap">
      <PageHeader kicker="Bag" title="Review the pieces" lede="Quantities can be changed here. Shipping is confirmed at checkout." />
      {cart.length === 0 ? (
        <Empty title="Your bag is empty" text="Start with the edit, or build a look in the studio." action={<Link className="btn dark" to="/shop">Shop the edit</Link>} />
      ) : (
        <div className="cart-layout">
          <ul className="cart-list">
            {cart.map((item, index) => (
              <li key={`${item.productId}-${item.size}-${item.color}`}>
                <img src={item.image} alt="" />
                <div>
                  <Link to={`/product/${item.productId}`}>{item.name}</Link>
                  <p>
                    {item.color} · Size {item.size}
                  </p>
                  <div className="qty">
                    <button type="button" onClick={() => updateQty(index, item.qty - 1)} aria-label="Decrease">
                      −
                    </button>
                    <span>{item.qty}</span>
                    <button type="button" onClick={() => updateQty(index, Math.min(5, item.qty + 1))} aria-label="Increase">
                      +
                    </button>
                  </div>
                </div>
                <div className="cart-price">
                  <strong>{money(item.price * item.qty)}</strong>
                  <button type="button" className="text-link" onClick={() => removeFromCart(index)}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <aside className="summary">
            <h2>Summary</h2>
            <p><span>Subtotal</span><strong>{money(subtotal)}</strong></p>
            <p><span>Shipping</span><strong>{shipping === 0 ? "Complimentary" : money(shipping)}</strong></p>
            <p className="total"><span>Total</span><strong>{money(subtotal + shipping)}</strong></p>
            <Link className="btn solid" to="/checkout">Checkout</Link>
          </aside>
        </div>
      )}
    </div>
  );
}

export function Checkout() {
  useDocumentTitle("Checkout");
  const { user } = useAuth();
  const { cart, subtotal, clearCart, notify } = useShop();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: user?.name || "",
    email: user?.email || "",
    phone: "",
    address: "",
    city: "",
    country: "Bangladesh",
    notes: "",
    paymentMethod: "cod",
    paymentRef: "",
    card: "",
    expiry: "",
    cvc: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const shipping = shippingFor(subtotal);
  const payByCard = form.paymentMethod === "card";
  const payByMobile = form.paymentMethod === "mobile";

  useEffect(() => {
    if (user) {
      setForm((current) => ({
        ...current,
        name: current.name || user.name,
        email: current.email || user.email,
      }));
    }
  }, [user]);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    let paymentLast4 = null;
    if (form.paymentMethod === "card") {
      const digits = form.card.replace(/\s/g, "");
      if (!/^\d{16}$/.test(digits)) {
        setError("Enter a 16-digit card number. Card checkout is a demonstration and does not charge the card.");
        return;
      }
      if (!/^\d{2}\/\d{2}$/.test(form.expiry) || !/^\d{3,4}$/.test(form.cvc)) {
        setError("Enter an expiry as MM/YY and a CVC.");
        return;
      }
      paymentLast4 = digits.slice(-4);
    }
    setBusy(true);
    try {
      const data = await api("/api/orders", {
        method: "POST",
        body: {
          name: form.name,
          email: form.email,
          phone: form.phone,
          address: form.address,
          city: form.city,
          country: form.country,
          notes: form.notes,
          paymentMethod: form.paymentMethod,
          paymentLast4,
          paymentRef: payByMobile ? form.paymentRef : null,
          items: cart.map((item) => ({
            productId: item.productId,
            size: item.size,
            color: item.color,
            qty: item.qty,
          })),
        },
      });
      clearCart();
      navigate(`/order/${data.order.id}`);
    } catch (err) {
      setError(err.message);
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (cart.length === 0) {
    return (
      <div className="page wrap">
        <Empty title="Nothing to check out" text="Add a piece to the bag first." action={<Link className="btn dark" to="/shop">Return to shop</Link>} />
      </div>
    );
  }

  return (
    <div className="page wrap">
      <PageHeader
        kicker="Checkout"
        title="Delivery and confirmation"
        lede="Choose cash on delivery or card. Card numbers are checked in the browser only — nothing is charged or stored beyond the last four digits."
      />
      <form className="cart-layout" onSubmit={onSubmit}>
        <div className="stack">
          {error && <p className="error">{error}</p>}
          <div className="form-grid">
            <label>
              Full name
              <input required value={form.name} onChange={(event) => set("name", event.target.value)} />
            </label>
            <label>
              Email
              <input required type="email" value={form.email} onChange={(event) => set("email", event.target.value)} />
            </label>
            <label>
              Phone (for delivery)
              <input
                required
                type="tel"
                placeholder="01XXXXXXXXX"
                value={form.phone}
                onChange={(event) => set("phone", event.target.value)}
              />
            </label>
            <label>
              Country
              <input required value={form.country} onChange={(event) => set("country", event.target.value)} />
            </label>
            <label className="span-2">
              Delivery address
              <input
                required
                placeholder="House, road, area / thana"
                value={form.address}
                onChange={(event) => set("address", event.target.value)}
              />
            </label>
            <label>
              City / District
              <input required placeholder="Dhaka" value={form.city} onChange={(event) => set("city", event.target.value)} />
            </label>
            <fieldset className="span-2 checkout-pay">
              <legend>Payment</legend>
              <div className="checkout-pay-options" role="radiogroup" aria-label="Payment method">
                <label className={`checkout-pay-option ${form.paymentMethod === "cod" ? "is-active" : ""}`}>
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="cod"
                    checked={form.paymentMethod === "cod"}
                    onChange={() => set("paymentMethod", "cod")}
                  />
                  <strong>Cash on delivery</strong>
                  <span>Pay the courier when your order arrives</span>
                </label>
                <label className={`checkout-pay-option ${form.paymentMethod === "mobile" ? "is-active" : ""}`}>
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="mobile"
                    checked={form.paymentMethod === "mobile"}
                    onChange={() => set("paymentMethod", "mobile")}
                  />
                  <strong>Mobile banking (bKash / Nagad)</strong>
                  <span>Pay via mobile wallet and share the TrxID</span>
                </label>
                <label className={`checkout-pay-option ${form.paymentMethod === "card" ? "is-active" : ""}`}>
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="card"
                    checked={form.paymentMethod === "card"}
                    onChange={() => set("paymentMethod", "card")}
                  />
                  <strong>Card</strong>
                  <span>Demonstration only — not charged</span>
                </label>
              </div>
            </fieldset>
            {payByMobile && (
              <label className="span-2">
                bKash / Nagad number or TrxID <em className="muted">(optional)</em>
                <input
                  placeholder="e.g. bKash 017… · TrxID 9AB12CD"
                  value={form.paymentRef}
                  onChange={(event) => set("paymentRef", event.target.value)}
                />
              </label>
            )}
            {payByCard ? (
              <>
                <label>
                  Card number
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="•••• •••• •••• ••••"
                    value={form.card}
                    onChange={(event) => set("card", event.target.value)}
                  />
                </label>
                <label>
                  Expiry
                  <input required placeholder="MM/YY" value={form.expiry} onChange={(event) => set("expiry", event.target.value)} />
                </label>
                <label>
                  CVC
                  <input required placeholder="123" value={form.cvc} onChange={(event) => set("cvc", event.target.value)} />
                </label>
              </>
            ) : (
              <p className="span-2 muted checkout-cod-note">
                No card needed. Keep the exact total ready for the delivery partner.
              </p>
            )}
            <label className="span-2">
              Note for the atelier
              <textarea rows="3" value={form.notes} onChange={(event) => set("notes", event.target.value)} />
            </label>
          </div>
        </div>
        <aside className="summary">
          <h2>Order</h2>
          <ul className="mini-lines">
            {cart.map((item) => (
              <li key={`${item.productId}-${item.size}-${item.color}`}>
                <span>
                  {item.name} × {item.qty}
                </span>
                <strong>{money(item.price * item.qty)}</strong>
              </li>
            ))}
          </ul>
          <p><span>Subtotal</span><strong>{money(subtotal)}</strong></p>
          <p><span>Shipping</span><strong>{shipping === 0 ? "Complimentary" : money(shipping)}</strong></p>
          <p>
            <span>Payment</span>
            <strong>{payByCard ? "Card" : payByMobile ? "Mobile banking" : "Cash on delivery"}</strong>
          </p>
          <p className="total"><span>Total</span><strong>{money(subtotal + shipping)}</strong></p>
          <button className="btn solid" type="submit" disabled={busy}>
            {busy ? "Placing order" : payByCard ? "Place order" : payByMobile ? "Place order" : "Place COD order"}
          </button>
        </aside>
      </form>
    </div>
  );
}

const TRACK_STAGES = [
  { id: "confirmed", label: "Confirmed" },
  { id: "packing", label: "Packing" },
  { id: "shipped", label: "Shipped" },
  { id: "delivered", label: "Delivered" },
];

export function Confirmation() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  useDocumentTitle(order ? `Order ${order.id}` : "Order status");

  useEffect(() => {
    api(`/api/orders/${id}`)
      .then((data) => setOrder(data.order))
      .catch((err) => setError(err.message));
  }, [id]);

  const stageIdx = order ? TRACK_STAGES.findIndex((s) => s.id === order.status) : -1;

  return (
    <div className="page wrap narrow">
      <PageHeader
        kicker={order?.status ? `Order ${order.status}` : "Order"}
        title={order ? `Order ${order.id}` : "Fetching order"}
        lede={order ? `Placed on ${new Date(order.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : "Checking your order status"}
      />
      {error && <p className="error">{error}</p>}
      {order && (
        <div className="panel">
          {order.status === "cancelled" ? (
            <div className="order-cancelled-bar">
              <strong>Order cancelled</strong>
              <span>Contact StyleARZ if you have any questions.</span>
            </div>
          ) : (
            <ol className="order-stepper" aria-label="Order progress">
              {TRACK_STAGES.map((stage, idx) => {
                const done = stageIdx >= idx;
                const current = stageIdx === idx;
                const ts =
                  stage.id === "confirmed"
                    ? order.createdAt
                    : order[`${stage.id}At`] || (order.statusHistory || []).find((h) => h.status === stage.id)?.at;
                return (
                  <li key={stage.id} className={`${done ? "is-done" : ""} ${current ? "is-current" : ""}`}>
                    <span className="order-step-dot">{done ? "✓" : idx + 1}</span>
                    <div>
                      <strong>{stage.label}</strong>
                      {ts && (
                        <small>
                          {new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                        </small>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {(order.courier || order.trackingNo) && (
            <p className="order-track-box">
              <strong>Courier:</strong> {[order.courier, order.trackingNo].filter(Boolean).join(" · #")}
            </p>
          )}
          <p>
            <strong>{order.name}</strong>
            {order.phone ? ` · ${order.phone}` : ""}
            {order.email ? ` · ${order.email}` : ""}
          </p>
          <p>
            {order.address}, {order.city}, {order.country}
          </p>
          <ul className="mini-lines">
            {order.items.map((item) => (
              <li key={`${item.productId}-${item.size}`}>
                <span>
                  {item.name} · {item.color} · {item.size} × {item.qty}
                </span>
                <strong>{money(item.price * item.qty)}</strong>
              </li>
            ))}
          </ul>
          <p className="total"><span>Total</span><strong>{money(order.total)}</strong></p>
          <p className="muted">
            {order.paymentMethod === "cod" || (!order.paymentLast4 && order.paymentMethod !== "card")
              ? "Cash on delivery — pay when the order arrives."
              : `Paid with card ending ${order.paymentLast4}.`}{" "}
            Placed {prettyDate(order.createdAt)}.
          </p>
          <Link className="btn dark" to="/shop">Continue browsing</Link>
        </div>
      )}
    </div>
  );
}
