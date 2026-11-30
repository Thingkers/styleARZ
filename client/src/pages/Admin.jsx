import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api } from "../api";
import { money, prettyDate } from "../format";
import { useDocumentTitle } from "../hooks";
import { useAuth } from "../context/AuthContext";
import { isSuperAdmin } from "../roles";
import { Loading } from "../components/ui";
import { RevenueBarChart, StatusDonutChart } from "../components/Charts";
import { InventoryEditor, InventoryList } from "./admin/Inventory";
import Barcodes from "./admin/Barcodes";
import Categories from "./admin/Categories";
import HomeCollections from "./admin/HomeCollections";
import HomeProducts from "./admin/HomeProducts";
import LabelCapture from "./admin/LabelCapture";
import Labels from "./admin/Labels";
import PosSales from "./admin/PosSales";
import Settings from "./admin/Settings";
import PrinterRolls from "./admin/PrinterRolls";
import ProductDetails from "./admin/ProductDetails";
import { printPackingSlip } from "./admin/printPackingSlip";
import UsbScanner from "./admin/UsbScanner";
import Offers from "./admin/Offers";
import Messages from "./admin/Messages";
import { LOW_STOCK, stockLevel, stockText, variantText } from "./admin/inventoryUtils";

function RequireSuperAdmin({ children }) {
  const { user } = useAuth();
  if (!isSuperAdmin(user)) return <Navigate to="/admin" replace />;
  return children;
}

const ADMIN_SECTIONS = [
  {
    id: "dashboard",
    label: "Dashboard",
    match: (path) => path === "/admin" || path === "/admin/",
    links: [
      { to: "/admin", end: true, label: "Overview", hint: "Stats & low stock", staffLabel: "Staff home", staffHint: "POS & add products" },
      { to: "/pos", label: "Open POS", hint: "Till & barcode sales" },
    ],
  },
  {
    id: "storefront",
    label: "Storefront",
    ownerOnly: true,
    match: (path) =>
      path.startsWith("/admin/home") ||
      path.startsWith("/admin/products") ||
      path.startsWith("/admin/product-details") ||
      path.startsWith("/admin/moderation"),
    links: [
      { to: "/admin/home", label: "Home collections", hint: "Audience tiles" },
      { to: "/admin/home-products", label: "Home products", hint: "Display pieces" },
      { to: "/admin/products", label: "Products", hint: "Catalog order" },
      { to: "/admin/product-details", label: "Product details", hint: "Edit info & colours" },
      { to: "/admin/moderation", label: "Moderation", hint: "Community posts" },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    match: (path) =>
      path.startsWith("/admin/inventory") ||
      path.startsWith("/admin/labels") ||
      path.startsWith("/admin/barcodes"),
    links: [
      { to: "/admin/inventory/new", label: "Add product", hint: "Create new product", staffOnly: true },
      { to: "/admin/inventory", end: true, label: "Inventory", hint: "Stock & variants", staffHint: "View stock & add new" },
      { to: "/admin/labels", label: "Quick Labels", hint: "Shelf tags", ownerOnly: true },
      { to: "/admin/barcodes", label: "Barcodes", hint: "Print codes", ownerOnly: true },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    match: (path) =>
      path.startsWith("/admin/pos-sales") ||
      path.startsWith("/admin/orders"),
    links: [
      { to: "/admin/pos-sales", label: "POS sales", hint: "Receipts & deletes", staffHint: "Receipts & invoices" },
      { to: "/admin/orders", label: "Orders", hint: "Online checkout", ownerOnly: true },
    ],
  },
  {
    id: "owner",
    label: "Configuration",
    ownerOnly: true,
    match: (path) =>
      path.startsWith("/admin/settings") ||
      path.startsWith("/admin/printer") ||
      path.startsWith("/admin/messages") ||
      path.startsWith("/admin/offers") ||
      path.startsWith("/admin/categories") ||
      path.startsWith("/admin/usb-scanner") ||
      path.startsWith("/admin/users"),
    links: [
      { to: "/admin/settings", label: "Settings", hint: "SMS" },
      { to: "/admin/printer", label: "Printer rolls", hint: "Label & invoice size" },
      { to: "/admin/messages", label: "Messages", hint: "Bulk SMS" },
      { to: "/admin/offers", label: "Offers", hint: "Grand opening" },
      { to: "/admin/categories", label: "Categories", hint: "Catalog groups" },
      { to: "/admin/usb-scanner", label: "USB scanner", hint: "Remote HID" },
      { to: "/admin/users", label: "Users", hint: "Roles & access" },
    ],
  },
];

function sectionOpenKey(id) {
  return `sa-admin-nav-${id}`;
}

function AdminAccordionNav({ owner }) {
  const location = useLocation();
  const path = location.pathname;
  const sections = useMemo(
    () => ADMIN_SECTIONS.filter((section) => !section.ownerOnly || owner),
    [owner]
  );
  const [openMap, setOpenMap] = useState(() => {
    const initial = {};
    ADMIN_SECTIONS.filter((section) => !section.ownerOnly || owner).forEach((section) => {
      const saved = localStorage.getItem(sectionOpenKey(section.id));
      initial[section.id] = saved === null ? Boolean(section.match(path)) : saved === "1";
    });
    return initial;
  });

  useEffect(() => {
    setOpenMap((current) => {
      const next = { ...current };
      let changed = false;
      sections.forEach((section) => {
        if (section.match(path) && !next[section.id]) {
          next[section.id] = true;
          changed = true;
          localStorage.setItem(sectionOpenKey(section.id), "1");
        }
      });
      return changed ? next : current;
    });
  }, [path, sections]);

  function toggle(id) {
    setOpenMap((current) => {
      const nextOpen = !current[id];
      localStorage.setItem(sectionOpenKey(id), nextOpen ? "1" : "0");
      return { ...current, [id]: nextOpen };
    });
  }

  return (
    <nav className="admin-side-nav" aria-label="Admin sections">
      {sections.map((section) => {
        const open = Boolean(openMap[section.id]);
        const active = section.match(path);
        return (
          <div
            key={section.id}
            className={`admin-acc ${open ? "is-open" : ""} ${active ? "is-active" : ""} ${
              section.ownerOnly ? "is-owner" : ""
            }`}
          >
            <button
              type="button"
              className="admin-acc-trigger"
              aria-expanded={open}
              onClick={() => toggle(section.id)}
            >
              <span>
                {section.label}
                {section.ownerOnly ? <em>Owner</em> : null}
              </span>
              <span className="admin-acc-chevron" aria-hidden="true" />
            </button>
            <div className="admin-acc-panel" hidden={!open}>
              {section.links
                .filter((link) => (!link.ownerOnly || owner) && (!link.staffOnly || !owner))
                .map((link) => {
                  const label = !owner && link.staffLabel ? link.staffLabel : link.label;
                  const hint = !owner && link.staffHint ? link.staffHint : link.hint;
                  return (
                    <NavLink
                      key={link.to}
                      to={link.to}
                      end={Boolean(link.end)}
                      className={({ isActive }) => `admin-acc-link${isActive ? " is-active" : ""}`}
                    >
                      <strong>{label}</strong>
                      {hint ? <span>{hint}</span> : null}
                    </NavLink>
                  );
                })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function AdminShell() {
  const { user } = useAuth();
  const location = useLocation();
  const owner = isSuperAdmin(user);
  const captureMode = location.pathname.startsWith("/admin/labels/capture");

  if (captureMode) {
    return (
      <Routes>
        <Route path="labels/capture" element={<LabelCapture />} />
      </Routes>
    );
  }

  return (
    <div className="page wrap admin-dashboard">
      <header className="admin-dash-head">
        <div>
          <p className="kicker">styleARZ</p>
          <h1>Dashboard</h1>
          <p className="admin-dash-lede">
            {owner
              ? "Shop owner — full control over products, sales, and configuration."
              : "Admin Staff — create new sales and add new products."}
          </p>
        </div>
        <div className="admin-dash-badge">{owner ? "Superadmin" : "Admin Staff"}</div>
      </header>

      <div className="admin-dash-layout">
        <aside className="admin-dash-side">
          <AdminAccordionNav owner={owner} />
        </aside>
        <div className="admin-dash-main">
          <Routes>
            <Route index element={owner ? <Overview /> : <StaffDashboard />} />
            <Route
              path="home"
              element={
                <RequireSuperAdmin>
                  <HomeCollections />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="home-products"
              element={
                <RequireSuperAdmin>
                  <HomeProducts />
                </RequireSuperAdmin>
              }
            />
            <Route path="inventory" element={<InventoryList />} />
            <Route path="inventory/new" element={<InventoryEditor />} />
            <Route
              path="inventory/:id"
              element={
                <RequireSuperAdmin>
                  <InventoryEditor />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="labels"
              element={
                <RequireSuperAdmin>
                  <Labels />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="labels/capture"
              element={
                <RequireSuperAdmin>
                  <LabelCapture />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="barcodes"
              element={
                <RequireSuperAdmin>
                  <Barcodes />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="printer"
              element={
                <RequireSuperAdmin>
                  <PrinterRolls />
                </RequireSuperAdmin>
              }
            />
            <Route path="pos-sales" element={<PosSales />} />
            <Route
              path="products"
              element={
                <RequireSuperAdmin>
                  <Products />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="product-details"
              element={
                <RequireSuperAdmin>
                  <ProductDetails />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="orders"
              element={
                <RequireSuperAdmin>
                  <Orders />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="moderation"
              element={
                <RequireSuperAdmin>
                  <Moderation />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="categories"
              element={
                <RequireSuperAdmin>
                  <Categories />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="usb-scanner"
              element={
                <RequireSuperAdmin>
                  <UsbScanner />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="offers"
              element={
                <RequireSuperAdmin>
                  <Offers />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="messages"
              element={
                <RequireSuperAdmin>
                  <Messages />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="settings"
              element={
                <RequireSuperAdmin>
                  <Settings />
                </RequireSuperAdmin>
              }
            />
            <Route
              path="users"
              element={
                <RequireSuperAdmin>
                  <Users />
                </RequireSuperAdmin>
              }
            />
          </Routes>
        </div>
      </div>
    </div>
  );
}

export default function Admin() {
  useDocumentTitle("styleARZ");
  return <AdminShell />;
}

function StaffDashboard() {
  return (
    <div>
      <div className="admin-overview-top">
        <div>
          <p className="kicker">Admin Staff</p>
          <h2>Counter &amp; Products</h2>
          <p className="muted">You can create new POS sales and add new products.</p>
        </div>
        <div className="admin-overview-actions">
          <Link to="/pos" className="btn solid">
            Open POS (New Sale)
          </Link>
          <Link to="/admin/inventory/new" className="btn line">
            Add new product
          </Link>
        </div>
      </div>

      <div className="admin-quick-grid">
        <Link to="/pos" className="admin-quick-card">
          <strong>New Sale (POS)</strong>
          <span>Scan barcodes &amp; ring up sales</span>
        </Link>
        <Link to="/admin/inventory/new" className="admin-quick-card">
          <strong>Add New Product</strong>
          <span>Add items with photo &amp; sizes</span>
        </Link>
        <Link to="/admin/pos-sales" className="admin-quick-card">
          <strong>POS Sales</strong>
          <span>View receipts &amp; print invoices</span>
        </Link>
        <Link to="/admin/inventory" className="admin-quick-card">
          <strong>Inventory</strong>
          <span>Browse current stock</span>
        </Link>
      </div>
    </div>
  );
}

function Overview() {
  const { user } = useAuth();
  const owner = isSuperAdmin(user);
  const [data, setData] = useState(null);
  const [lowInventory, setLowInventory] = useState(null);
  const [showOrderStatus, setShowOrderStatus] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/admin/overview")
      .then(setData)
      .catch((err) => setError(err.message));
    api(`/api/inventory?lowStock=${LOW_STOCK}`)
      .then((result) => setLowInventory(result.items))
      .catch(() => {});
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <Loading />;

  return (
    <div className="admin-overview">
      <div className="admin-overview-top">
        <div>
          <h2>Overview</h2>
          <p className="muted">
            {owner
              ? "Owner console — expand Configuration in the sidebar for SMS, offers, and users."
              : "Staff console — ask the shop owner for configuration changes."}
          </p>
        </div>
        <Link className="btn solid" to="/pos">
          Open POS
        </Link>
      </div>

      <div className="stat-grid admin-stat-grid">
        <article>
          <p className="kicker">Online revenue</p>
          <strong>{money(data.revenue)}</strong>
        </article>
        <article>
          <p className="kicker">POS revenue</p>
          <strong>{money(data.posRevenue || 0)}</strong>
        </article>
        <article>
          <p className="kicker">Orders</p>
          <strong>{data.orders}</strong>
        </article>
        <article>
          <p className="kicker">Clients</p>
          <strong>{data.clients}</strong>
        </article>
      </div>

      {data.charts ? (
        <div className={`admin-chart-grid${showOrderStatus ? "" : " is-single"}`}>
          <section className="admin-panel admin-chart-panel">
            <div className="section-head">
              <h2>Revenue · last 14 days</h2>
              <div className="admin-chart-head-actions">
                <span className="muted">{money(data.totalRevenue || data.revenue)}</span>
                <button
                  type="button"
                  className="btn line small"
                  aria-expanded={showOrderStatus}
                  onClick={() => setShowOrderStatus((open) => !open)}
                >
                  {showOrderStatus ? "Hide status ▾" : "Orders by status ▸"}
                </button>
              </div>
            </div>
            <RevenueBarChart series={data.charts.revenueSeries || []} />
          </section>
          {showOrderStatus ? (
            <section className="admin-panel admin-chart-panel">
              <div className="section-head">
                <h2>Orders by status</h2>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setShowOrderStatus(false)}
                >
                  Hide
                </button>
              </div>
              <StatusDonutChart segments={data.charts.orderStatus || []} />
              <div className="admin-pay-mix">
                <p className="kicker">Online payment mix</p>
                <ul>
                  <li>
                    <span>Card</span>
                    <strong>{data.charts.paymentMix?.card || 0}</strong>
                  </li>
                  <li>
                    <span>Cash on delivery</span>
                    <strong>{data.charts.paymentMix?.cod || 0}</strong>
                  </li>
                </ul>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      <div className="admin-quick-grid">
        <Link to="/admin/inventory" className="admin-quick-card">
          <strong>Inventory</strong>
          <span>Stock, variants, costs</span>
        </Link>
        <Link to="/admin/printer" className="admin-quick-card">
          <strong>Printer rolls</strong>
          <span>Label & invoice size</span>
        </Link>
        <Link to="/admin/pos-sales" className="admin-quick-card">
          <strong>POS sales</strong>
          <span>Receipts and invoices</span>
        </Link>
        <Link to="/admin/home-products" className="admin-quick-card">
          <strong>Home products</strong>
          <span>Display merchandising</span>
        </Link>
        {owner ? (
          <Link to="/admin/settings" className="admin-quick-card is-owner">
            <strong>Settings</strong>
            <span>SMS & system config</span>
          </Link>
        ) : null}
        {owner ? (
          <Link to="/admin/messages" className="admin-quick-card is-owner">
            <strong>Messages</strong>
            <span>Bulk festive SMS</span>
          </Link>
        ) : null}
        {owner ? (
          <Link to="/admin/offers" className="admin-quick-card is-owner">
            <strong>Offers</strong>
            <span>Inauguration tiers</span>
          </Link>
        ) : null}
      </div>

      <section className="admin-panel">
        <div className="section-head">
          <h2>Low stock · storefront</h2>
        </div>
        {data.lowStock.length === 0 ? (
          <p className="muted">All pieces have comfortable stock.</p>
        ) : (
          <ul className="admin-table">
            {data.lowStock.map((product) => (
              <li key={product.id}>
                <span>{product.name}</span>
                <strong>{product.stock} left</strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      {lowInventory && (
        <section className="admin-panel">
          <div className="section-head">
            <h2>Low stock · shop floor</h2>
            <Link to="/admin/inventory">Manage inventory</Link>
          </div>
          {lowInventory.length === 0 ? (
            <p className="muted">Shop-floor inventory is comfortably stocked.</p>
          ) : (
            <ul className="admin-table">
              {lowInventory.map((item) => (
                <li key={item.id}>
                  <span>
                    <Link to={`/admin/inventory/${item.id}`}>{item.name}</Link>
                    <em className="muted"> · {[variantText(item), item.barcode].filter(Boolean).join(" · ")}</em>
                  </span>
                  <span className={`inv-stock is-${stockLevel(item.stock)}`}>{stockText(item.stock)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

// Online products first, hidden ones after, keeping shop order inside each group.
function onlineFirst(list) {
  const rows = Array.isArray(list) ? list : [];
  return [...rows.filter((product) => product.listed !== false), ...rows.filter((product) => product.listed === false)];
}

function Products() {
  const [products, setProducts] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragId, setDragId] = useState("");
  const [view, setView] = useState("all");

  function load() {
    // Every sellable product, including inventory hidden from the online shop.
    // Seed/home images live under Home products.
    api("/api/admin/products")
      .then((data) => {
        setProducts(onlineFirst(data.products));
        setDirty(false);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  async function save(product, patch) {
    setMessage("");
    setError("");
    try {
      await api(`/api/admin/products/${product.id}`, { method: "PATCH", body: patch });
      setMessage(`${product.name} updated.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function moveItem(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    setProducts((current) => {
      const next = current.slice();
      const from = next.findIndex((item) => item.id === fromId);
      const to = next.findIndex((item) => item.id === toId);
      if (from < 0 || to < 0) return current;
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return next;
    });
    setDirty(true);
    setMessage("");
  }

  function toggleHome(productId, featured) {
    setProducts((current) =>
      current.map((product) => (product.id === productId ? { ...product, featured: Boolean(featured) } : product))
    );
    setDirty(true);
    setMessage("");
  }

  async function saveChanges() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const featured = {};
      products.forEach((product) => {
        featured[product.id] = Boolean(product.featured);
      });
      const data = await api("/api/admin/catalog-order", {
        method: "PUT",
        body: {
          ids: products.map((product) => product.id),
          featured,
        },
      });
      setProducts(onlineFirst(data.products));
      setDirty(false);
      setMessage("Saved. Shop order and home featured picks are updated.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (!products.length && !error) return <Loading />;

  const onlineCount = products.filter((product) => product.listed !== false).length;
  const hiddenCount = products.length - onlineCount;
  const visible =
    view === "online"
      ? products.filter((product) => product.listed !== false)
      : view === "hidden"
        ? products.filter((product) => product.listed === false)
        : products;

  return (
    <div className="catalog-order">
      <div className="inv-flow-head">
        <div>
          <h2>Shop products</h2>
          <p className="muted">
            Every sellable piece, including inventory you keep off the website. Use <strong>Show online</strong> to
            choose what customers see. Drag to set order. Fake/demo images are under <strong>Home products</strong>{" "}
            only — they never appear here or in inventory import.
          </p>
          <div className="catalog-filter" role="tablist" aria-label="Filter products">
            {[
              ["all", `All (${products.length})`],
              ["online", `Online (${onlineCount})`],
              ["hidden", `Hidden (${hiddenCount})`],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                className={`chip${view === id ? " is-active" : ""}`}
                onClick={() => setView(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="btn solid" disabled={!dirty || saving} onClick={saveChanges}>
          {saving ? "Saving…" : dirty ? "Save changes" : "All saved"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {message && <p className="notice">{message}</p>}
      {dirty && <p className="notice">You have unsaved changes — click Save changes.</p>}
      {visible.length === 0 && <p className="muted">No products in this view.</p>}
      <ul className="admin-products catalog-order-grid">
        {visible.map((product, index) => (
          <li
            key={product.id}
            className={`${dragId === product.id ? "is-dragging" : ""}${product.listed === false ? " is-hidden-online" : ""}`}
            draggable
            onDragStart={() => setDragId(product.id)}
            onDragEnd={() => setDragId("")}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => {
              moveItem(dragId, product.id);
              setDragId("");
            }}
          >
            <div className="catalog-card-media">
              <img src={product.image} alt="" />
              <span className="catalog-order-handle" aria-hidden>
                {index + 1}
                <em>⋮⋮</em>
              </span>
            </div>
            <div className="catalog-card-body">
              <strong>{product.name}</strong>
              <p className="muted">
                {product.audience} · {product.category}
                {product.source === "inventory" ? " · Inventory" : ""}
                {product.listed === false ? " · Not shown online" : ""}
              </p>
              <div className="admin-edit">
                <label>
                  Price
                  <input
                    type="number"
                    defaultValue={product.price}
                    onBlur={(event) => {
                      const price = Number(event.target.value);
                      if (price !== product.price) save(product, { price });
                    }}
                  />
                </label>
                <label>
                  Stock
                  <input
                    type="number"
                    defaultValue={product.stock}
                    onBlur={(event) => {
                      const stock = Number(event.target.value);
                      if (stock !== product.stock) save(product, { stock });
                    }}
                  />
                </label>
                {product.source === "inventory" && (
                  <label className="admin-toggle catalog-featured">
                    <span>Show online</span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={product.listed !== false}
                      onChange={(event) => {
                        event.stopPropagation();
                        save(product, { listed: event.target.checked });
                      }}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </label>
                )}
                <label className="admin-toggle catalog-featured">
                  <span>Featured</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={Boolean(product.featured)}
                    onChange={(event) => {
                      event.stopPropagation();
                      toggleHome(product.id, event.target.checked);
                    }}
                    onClick={(event) => event.stopPropagation()}
                  />
                </label>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ORDER_STAGES = [
  { id: "confirmed", label: "Confirmed" },
  { id: "packing", label: "Packing" },
  { id: "shipped", label: "Shipped" },
  { id: "delivered", label: "Delivered" },
];

const NEXT_STAGE = {
  confirmed: { status: "packing", label: "Start packing →" },
  packing: { status: "shipped", label: "Mark shipped →" },
  shipped: { status: "delivered", label: "Mark delivered ✓" },
};

function paymentLabel(order) {
  if (order.paymentMethod === "mobile") {
    return order.paymentRef ? `Mobile banking · ${order.paymentRef}` : "Mobile banking";
  }
  if (order.paymentMethod === "cod" || (!order.paymentLast4 && order.paymentMethod !== "card")) {
    return order.codCollected ? "COD (collected)" : "Cash on delivery";
  }
  return `Card ···· ${order.paymentLast4 || "····"}`;
}

function stageTimestamp(order, stageId) {
  if (stageId === "confirmed") return order.createdAt || null;
  if (order[`${stageId}At`]) return order[`${stageId}At`];
  const hit = (order.statusHistory || []).find((entry) => entry.status === stageId);
  return hit ? hit.at : null;
}

function Orders() {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [smsBusyId, setSmsBusyId] = useState("");

  function load() {
    api("/api/admin/orders")
      .then((data) => setOrders(data.orders || []))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  async function patchOrder(id, patch, successMsg) {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const data = await api(`/api/admin/orders/${id}`, { method: "PATCH", body: patch });
      setOrders((current) => current.map((entry) => (entry.id === id ? data.order : entry)));
      if (successMsg) setNotice(successMsg);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function sendStatusSms(order) {
    if (!order.phone) {
      setError(`Order ${order.id} has no phone number.`);
      return;
    }
    setSmsBusyId(order.id);
    setError("");
    setNotice("");
    try {
      const result = await api(`/api/admin/orders/${order.id}/sms`, { method: "POST" });
      if (result.order) {
        setOrders((current) => current.map((entry) => (entry.id === order.id ? result.order : entry)));
      }
      setNotice(
        result.provider === "log"
          ? `Status SMS logged for ${order.phone} (${order.status}).`
          : `Status SMS sent to ${order.phone} (${order.status}).`
      );
    } catch (err) {
      setError(err.message || "Could not send SMS.");
    } finally {
      setSmsBusyId("");
    }
  }

  async function deleteOrder(order) {
    if (!window.confirm(`Permanently delete cancelled order ${order.id}?`)) return;
    setBusyId(order.id);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/orders/${order.id}`, { method: "DELETE" });
      setOrders((current) => current.filter((entry) => entry.id !== order.id));
      setNotice(`Deleted cancelled order ${order.id}.`);
    } catch (err) {
      setError(err.message || "Could not delete order.");
    } finally {
      setBusyId("");
    }
  }

  function copyAddress(order) {
    const lines = [
      `Order: ${order.id} (${paymentLabel(order)})`,
      `Collect / Total: ${money(order.total)}`,
      `Name: ${order.name || ""}`,
      order.phone ? `Phone: ${order.phone}` : null,
      `Address: ${[order.address, order.city, order.country].filter(Boolean).join(", ")}`,
      order.courier || order.trackingNo ? `Courier: ${[order.courier, order.trackingNo].filter(Boolean).join(" · ")}` : null,
      order.notes ? `Note: ${order.notes}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    navigator.clipboard?.writeText(lines).then(() => {
      setCopiedId(order.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === order.id ? "" : cur)), 2000);
    });
  }

  const counts = useMemo(() => {
    const map = { all: orders.length, confirmed: 0, packing: 0, shipped: 0, delivered: 0, cancelled: 0 };
    orders.forEach((order) => {
      if (map[order.status] !== undefined) map[order.status] += 1;
    });
    return map;
  }, [orders]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== "all" && order.status !== statusFilter) return false;
      if (!q) return true;
      return [
        order.id,
        order.name,
        order.phone,
        order.email,
        order.address,
        order.city,
        order.country,
        order.courier,
        order.trackingNo,
        order.paymentMethod,
        order.paymentRef,
        ...(order.items || []).map((i) => i.name),
      ]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [orders, statusFilter, search]);

  return (
    <div className="admin-orders-wrap">
      <div className="inv-flow-head">
        <div>
          <h2>Online orders &amp; delivery</h2>
          <p className="muted">
            Move each order through <strong>Confirmed → Packing → Shipped → Delivered</strong>, print packing slips,
            add courier tracking, and notify customers.
          </p>
        </div>
        <input
          type="search"
          className="admin-orders-search"
          placeholder="Search order ID, name, phone, address, tracking…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <div className="catalog-filter" role="tablist" aria-label="Filter orders by status">
        {[
          ["all", `All (${counts.all})`],
          ["confirmed", `Confirmed (${counts.confirmed})`],
          ["packing", `Packing (${counts.packing})`],
          ["shipped", `Shipped (${counts.shipped})`],
          ["delivered", `Delivered (${counts.delivered})`],
          ["cancelled", `Cancelled (${counts.cancelled})`],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={statusFilter === id}
            className={`chip${statusFilter === id ? " is-active" : ""}`}
            onClick={() => setStatusFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {visible.length === 0 && <p className="muted">No matching online orders.</p>}

      <ul className="admin-orders-cards">
        {visible.map((order) => {
          const fullAddress = [order.address, order.city, order.country].filter(Boolean).join(", ");
          const stageIdx = ORDER_STAGES.findIndex((s) => s.id === order.status);
          const next = NEXT_STAGE[order.status] || null;
          const isBusy = busyId === order.id;

          return (
            <li key={order.id} className={`admin-order-card status-card-${order.status}`}>
              <header className="admin-order-head">
                <div>
                  <strong className="admin-order-id">{order.id}</strong>
                  <span className={`admin-order-pay pay-${order.paymentMethod || "cod"}`}>
                    {paymentLabel(order)}
                  </span>
                  <span className="muted"> · {prettyDate(order.createdAt)}</span>
                </div>
                <div className="admin-order-right">
                  <strong className="admin-order-total">{money(order.total)}</strong>
                  <label className="admin-order-status">
                    <span>Status</span>
                    <select
                      value={order.status}
                      disabled={isBusy}
                      onChange={(event) =>
                        patchOrder(order.id, { status: event.target.value }, `Order ${order.id} → ${event.target.value}.`)
                      }
                    >
                      {["confirmed", "packing", "shipped", "delivered", "cancelled"].map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </header>

              {/* 4-step fulfillment progress bar */}
              {order.status === "cancelled" ? (
                <div className="order-cancelled-bar">
                  <strong>Cancelled</strong>
                  <span>
                    {order.cancelledAt ? `Cancelled on ${prettyDate(order.cancelledAt)} · ` : ""}
                    Stock restored to inventory.
                  </span>
                </div>
              ) : (
                <ol className="order-stepper" aria-label="Order fulfillment progress">
                  {ORDER_STAGES.map((stage, idx) => {
                    const done = stageIdx >= idx;
                    const current = stageIdx === idx;
                    const ts = stageTimestamp(order, stage.id);
                    return (
                      <li
                        key={stage.id}
                        className={`${done ? "is-done" : ""} ${current ? "is-current" : ""}`}
                      >
                        <span className="order-step-dot">{done ? "✓" : idx + 1}</span>
                        <div>
                          <strong>{stage.label}</strong>
                          {ts && <small>{prettyDate(ts)}</small>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Primary fulfillment actions */}
              <div className="admin-order-actions">
                {next && (
                  <button
                    type="button"
                    className="btn solid"
                    disabled={isBusy}
                    onClick={() =>
                      patchOrder(
                        order.id,
                        { status: next.status },
                        `Order ${order.id} moved to ${next.status}.`
                      )
                    }
                  >
                    {isBusy ? "Updating…" : next.label}
                  </button>
                )}
                <button type="button" className="btn line" onClick={() => printPackingSlip(order)}>
                  Print packing slip
                </button>
                <button type="button" className="btn line" onClick={() => copyAddress(order)}>
                  {copiedId === order.id ? "Copied ✓" : "Copy for courier"}
                </button>
                {order.phone && (
                  <button
                    type="button"
                    className="btn line"
                    disabled={smsBusyId === order.id}
                    onClick={() => sendStatusSms(order)}
                  >
                    {smsBusyId === order.id ? "Sending SMS…" : "Send status SMS"}
                  </button>
                )}
                <Link className="text-link" to={`/order/${order.id}`} target="_blank" rel="noreferrer">
                  Tracking page ↗
                </Link>
                {order.status === "cancelled" && (
                  <button
                    type="button"
                    className="text-link admin-order-cancel"
                    disabled={isBusy}
                    onClick={() => deleteOrder(order)}
                  >
                    {isBusy ? "Deleting…" : "Delete order"}
                  </button>
                )}
                {order.status !== "cancelled" && order.status !== "delivered" && (
                  <button
                    type="button"
                    className="text-link admin-order-cancel"
                    disabled={isBusy}
                    onClick={() => {
                      if (!window.confirm(`Cancel order ${order.id} and restore its stock?`)) return;
                      patchOrder(order.id, { status: "cancelled" }, `Order ${order.id} cancelled and stock restored.`);
                    }}
                  >
                    Cancel order
                  </button>
                )}
              </div>

              <div className="admin-order-grid">
                <div className="admin-order-delivery">
                  <div className="admin-order-subhead">
                    <span>Delivery address &amp; courier</span>
                  </div>
                  <p>
                    <strong>{order.name}</strong>
                  </p>
                  <p>
                    {order.phone ? (
                      <a href={`tel:${order.phone}`} className="admin-order-phone">
                        {order.phone}
                      </a>
                    ) : (
                      <span className="muted">No phone</span>
                    )}
                    {order.email ? <span className="muted"> · {order.email}</span> : null}
                  </p>
                  <p className="admin-order-addr">{fullAddress || "No address provided"}</p>
                  {order.notes && <p className="admin-order-note">Customer note: {order.notes}</p>}

                  <div className="admin-order-courier-grid">
                    <label className="admin-order-courier">
                      <span>Courier</span>
                      <input
                        type="text"
                        defaultValue={order.courier || ""}
                        placeholder="Steadfast / Pathao / RedX"
                        onBlur={(event) => {
                          const nextVal = event.target.value.trim();
                          if (nextVal !== (order.courier || "")) patchOrder(order.id, { courier: nextVal });
                        }}
                      />
                    </label>
                    <label className="admin-order-courier">
                      <span>Tracking #</span>
                      <input
                        type="text"
                        defaultValue={order.trackingNo || ""}
                        placeholder="Consignment / tracking ID"
                        onBlur={(event) => {
                          const nextVal = event.target.value.trim();
                          if (nextVal !== (order.trackingNo || "")) patchOrder(order.id, { trackingNo: nextVal });
                        }}
                      />
                    </label>
                  </div>

                  <label className="admin-order-courier">
                    <span>Delivery note</span>
                    <input
                      type="text"
                      defaultValue={order.deliveryNote || ""}
                      placeholder="Rider phone, gate instructions, delivery remarks…"
                      onBlur={(event) => {
                        const nextVal = event.target.value.trim();
                        if (nextVal !== (order.deliveryNote || "")) patchOrder(order.id, { deliveryNote: nextVal });
                      }}
                    />
                  </label>
                </div>

                <div className="admin-order-items">
                  <div className="admin-order-subhead">
                    <span>Items ({(order.items || []).reduce((s, i) => s + Number(i.qty || 1), 0)})</span>
                    <span className="muted">
                      Subtotal {money(order.subtotal ?? order.total)} · Shipping {money(order.shipping || 0)}
                    </span>
                  </div>
                  <ul>
                    {(order.items || []).map((item, idx) => (
                      <li key={`${item.productId || item.name}-${idx}`}>
                        {item.image && <img src={item.image} alt="" />}
                        <div>
                          <strong>{item.name}</strong>
                          <small className="muted">
                            {[item.color, item.size ? `Size ${item.size}` : null].filter(Boolean).join(" · ")}
                          </small>
                        </div>
                        <span>
                          {item.qty} × {money(item.price)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Users() {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState({ name: "", email: "", role: "customer", password: "" });
  const [busy, setBusy] = useState(false);

  function load() {
    return api("/api/admin/users")
      .then((data) => setUsers(data.users))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  function startEdit(user) {
    setEditingId(user.id);
    setDraft({ name: user.name, email: user.email, role: user.role, password: "" });
    setError("");
    setNotice("");
  }

  async function save(event) {
    event.preventDefault();
    if (!editingId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = {
        name: draft.name,
        email: draft.email,
        role: draft.role,
      };
      if (draft.password.trim()) body.password = draft.password.trim();
      const data = await api(`/api/admin/users/${editingId}`, { method: "PATCH", body });
      setUsers((current) => current.map((entry) => (entry.id === editingId ? data.user : entry)));
      setNotice(data.message || "User updated.");
      setEditingId("");
      setDraft({ name: "", email: "", role: "customer", password: "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!users.length && !error) return <Loading />;
  if (error && !users.length) return <p className="error">{error}</p>;

  return (
    <div className="admin-users">
      <p className="muted">Edit any account’s name, email, role, or set a new password.</p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      <ul className="admin-table">
        {users.map((user) => (
          <li key={user.id} className={editingId === user.id ? "is-editing" : ""}>
            {editingId === user.id ? (
              <form className="admin-user-edit" onSubmit={save}>
                <label>
                  Name
                  <input
                    required
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    maxLength={80}
                  />
                </label>
                <label>
                  Email
                  <input
                    required
                    type="email"
                    value={draft.email}
                    onChange={(event) => setDraft({ ...draft, email: event.target.value })}
                  />
                </label>
                <label>
                  Role
                  <select value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value })}>
                    <option value="customer">customer</option>
                    <option value="admin">admin (staff)</option>
                    <option value="superadmin">superadmin (shop owner)</option>
                  </select>
                </label>
                <label>
                  New password
                  <input
                    type="password"
                    value={draft.password}
                    onChange={(event) => setDraft({ ...draft, password: event.target.value })}
                    placeholder="Leave blank to keep"
                    minLength={6}
                  />
                </label>
                <div className="admin-user-actions">
                  <button className="btn solid" type="submit" disabled={busy}>
                    {busy ? "Saving…" : "Save"}
                  </button>
                  <button className="btn line" type="button" disabled={busy} onClick={() => setEditingId("")}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <span>
                  {user.name}
                  <em className="muted"> · {user.email}</em>
                </span>
                <strong>{user.role}</strong>
                <button type="button" className="text-link" onClick={() => startEdit(user)}>
                  Edit
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Moderation() {
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState("");

  function load() {
    api("/api/admin/posts")
      .then((data) => setPosts(data.posts))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  async function setStatus(id, status) {
    await api(`/api/admin/posts/${id}`, { method: "PATCH", body: { status } });
    load();
  }

  if (error) return <p className="error">{error}</p>;

  return (
    <ul className="admin-orders">
      {posts.map((post) => (
        <li key={post.id}>
          <div>
            <strong>{post.title}</strong>
            <p className="muted">
              {post.author} · {prettyDate(post.createdAt)}
            </p>
            <p>{post.body}</p>
          </div>
          <label>
            Visibility
            <select value={post.status} onChange={(event) => setStatus(post.id, event.target.value)}>
              <option value="published">published</option>
              <option value="hidden">hidden</option>
            </select>
          </label>
        </li>
      ))}
    </ul>
  );
}
