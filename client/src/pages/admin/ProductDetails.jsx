import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { money } from "../../format";
import { Loading } from "../../components/ui";
import CategoryField from "./CategoryField";
import { categoryName } from "./inventoryUtils";

const AUDIENCES = ["Men", "Women", "Children", "Unisex"];
const OCCASION_OPTIONS = ["Everyday", "Office", "Weekend", "Evening", "Festive", "Travel"];

function toForm(product) {
  return {
    name: product.name || "",
    audience: product.audience || "Unisex",
    category: product.category || "Shirt",
    price: String(product.price ?? ""),
    stock: String(product.stock ?? 0),
    grade: product.grade || "A",
    description: product.description || "",
    detailsText: Array.isArray(product.details) ? product.details.join("\n") : "",
    colors:
      Array.isArray(product.colors) && product.colors.length
        ? product.colors.map((c) => ({ name: c.name || "", hex: c.hex || "#4e4e4e" }))
        : [{ name: "Black", hex: "#222222" }],
    occasions: Array.isArray(product.occasions) && product.occasions.length ? product.occasions.slice() : ["Everyday"],
    listed: product.listed !== false,
    featured: Boolean(product.featured),
  };
}

/** Dedicated editor for product details, descriptions, highlights, occasions, and colours. */
export default function ProductDetails() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [view, setView] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function load(keepId) {
    setError("");
    Promise.all([
      api("/api/admin/products"),
      api("/api/inventory/categories").catch(() => ({ categories: [] })),
    ])
      .then(([prodData, catData]) => {
        const list = prodData.products || [];
        setProducts(list);
        setCategories((catData.categories || []).map(categoryName).filter(Boolean));
        const targetId = keepId || selectedId || list[0]?.id || "";
        const found = list.find((p) => p.id === targetId) || list[0] || null;
        if (found) {
          setSelectedId(found.id);
          setForm(toForm(found));
        } else {
          setSelectedId("");
          setForm(null);
        }
      })
      .catch((err) => setError(err.message || "Could not load products."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  const selected = useMemo(
    () => products.find((product) => product.id === selectedId) || null,
    [products, selectedId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((product) => {
      if (view === "online" && product.listed === false) return false;
      if (view === "hidden" && product.listed !== false) return false;
      if (!q) return true;
      return (
        String(product.name || "").toLowerCase().includes(q) ||
        String(product.category || "").toLowerCase().includes(q) ||
        String(product.audience || "").toLowerCase().includes(q) ||
        (product.colors || []).some((c) => String(c.name || "").toLowerCase().includes(q))
      );
    });
  }, [products, search, view]);

  function selectProduct(product) {
    setSelectedId(product.id);
    setForm(toForm(product));
    setError("");
    setNotice("");
  }

  async function addCategory(name) {
    const data = await api("/api/inventory/categories", { method: "POST", body: { name } });
    setCategories((data.categories || []).map(categoryName).filter(Boolean));
    return categoryName(data.category) || name;
  }

  function updateColor(index, patch) {
    setForm((current) => {
      const next = current.colors.slice();
      next[index] = { ...next[index], ...patch };
      return { ...current, colors: next };
    });
  }

  function addColor() {
    setForm((current) => ({
      ...current,
      colors: [...current.colors, { name: "", hex: "#333333" }],
    }));
  }

  function removeColor(index) {
    setForm((current) => {
      if (current.colors.length <= 1) return current;
      return { ...current, colors: current.colors.filter((_, i) => i !== index) };
    });
  }

  function toggleOccasion(occ) {
    setForm((current) => {
      const has = current.occasions.includes(occ);
      const next = has ? current.occasions.filter((entry) => entry !== occ) : [...current.occasions, occ];
      return { ...current, occasions: next.length ? next : [occ] };
    });
  }

  async function save(event) {
    event.preventDefault();
    if (!selected || !form) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const colors = form.colors
        .map((c) => ({ name: String(c.name || "").trim(), hex: String(c.hex || "#4e4e4e").trim() }))
        .filter((c) => c.name);
      if (!colors.length) throw new Error("Add at least one colour with a name.");

      const details = form.detailsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);

      const body = {
        name: form.name.trim(),
        audience: form.audience,
        category: form.category,
        price: Number(form.price),
        grade: form.grade.trim() || "A",
        description: form.description.trim(),
        details,
        colors,
        occasions: form.occasions,
        featured: Boolean(form.featured),
      };
      if (selected.source === "inventory") {
        body.listed = Boolean(form.listed);
      } else {
        body.stock = Number(form.stock);
      }

      const data = await api(`/api/admin/products/${encodeURIComponent(selected.id)}`, {
        method: "PATCH",
        body,
      });
      const updated = data.product;
      setProducts((current) =>
        current.map((entry) => (entry.id === selected.id ? { ...entry, ...updated } : entry))
      );
      if (updated) setForm(toForm({ ...selected, ...updated }));
      setNotice(`Saved details for ${form.name.trim()}.`);
    } catch (err) {
      setError(err.message || "Could not save product details.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Loading />;

  return (
    <div className="pd-page">
      <div className="inv-flow-head">
        <div>
          <h2>Product details & colours</h2>
          <p className="muted">
            Edit descriptions, colour swatches, highlights, categories, and occasions for any product. Use{" "}
            <Link to="/admin/products">Products</Link> to drag and reorder the storefront.
          </p>
        </div>
      </div>

      <div className="pd-layout">
        <aside className="pd-list-pane">
          <div className="pd-list-controls">
            <input
              type="search"
              placeholder="Search name, category, colour…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <div className="catalog-filter" role="tablist" aria-label="Filter products">
              {[
                ["all", `All (${products.length})`],
                ["online", "Online"],
                ["hidden", "Hidden"],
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

          <ul className="pd-list">
            {filtered.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  className={`pd-list-item${product.id === selectedId ? " is-active" : ""}${
                    product.listed === false ? " is-hidden-online" : ""
                  }`}
                  onClick={() => selectProduct(product)}
                >
                  <img src={product.image || "/images/studio-table.jpg"} alt="" />
                  <div>
                    <strong>{product.name}</strong>
                    <span>
                      {product.audience} · {product.category} · {money(product.price)}
                    </span>
                    <div className="pd-mini-swatches">
                      {(product.colors || []).slice(0, 5).map((c) => (
                        <i key={c.name} title={c.name} style={{ background: c.hex || "#4e4e4e" }} />
                      ))}
                      {product.listed === false && <em>Hidden</em>}
                    </div>
                  </div>
                </button>
              </li>
            ))}
            {filtered.length === 0 && <li className="muted pd-empty">No matching products.</li>}
          </ul>
        </aside>

        <section className="pd-editor-pane">
          {!selected || !form ? (
            <p className="muted">Select a product on the left to edit its details and colours.</p>
          ) : (
            <form className="pd-form" onSubmit={save}>
              <div className="pd-editor-head">
                <img src={selected.image || "/images/studio-table.jpg"} alt={selected.name} />
                <div>
                  <h3>{selected.name}</h3>
                  <p className="muted">
                    {selected.source === "inventory"
                      ? `Inventory style · ${selected.sizes?.length || 1} size(s) · Total stock ${selected.stock}`
                      : `Catalog product · Stock ${selected.stock}`}
                  </p>
                  <div className="pd-head-links">
                    <Link to={`/product/${selected.id}`} target="_blank" rel="noreferrer">
                      View on site ↗
                    </Link>
                    {selected.source === "inventory" && selected.primaryItemId && (
                      <Link to={`/admin/inventory/${selected.primaryItemId}`}>
                        Edit photos & sizes in Inventory →
                      </Link>
                    )}
                  </div>
                </div>
              </div>

              <div className="pd-grid">
                <label className="pd-span-2">
                  Product name
                  <input
                    required
                    maxLength={120}
                    value={form.name}
                    onChange={(event) => setForm((c) => ({ ...c, name: event.target.value }))}
                  />
                </label>

                <label>
                  Audience
                  <select
                    value={form.audience}
                    onChange={(event) => setForm((c) => ({ ...c, audience: event.target.value }))}
                  >
                    {AUDIENCES.map((aud) => (
                      <option key={aud} value={aud}>
                        {aud}
                      </option>
                    ))}
                  </select>
                </label>

                <CategoryField
                  label="Category"
                  value={form.category}
                  categories={categories}
                  onChange={(category) => setForm((c) => ({ ...c, category }))}
                  onAdd={addCategory}
                />

                <label>
                  Price (৳)
                  <input
                    type="number"
                    min="1"
                    required
                    value={form.price}
                    onChange={(event) => setForm((c) => ({ ...c, price: event.target.value }))}
                  />
                </label>

                <label>
                  Grade
                  <input
                    maxLength={20}
                    value={form.grade}
                    onChange={(event) => setForm((c) => ({ ...c, grade: event.target.value }))}
                    placeholder="A"
                  />
                </label>

                {selected.source !== "inventory" && (
                  <label>
                    Stock
                    <input
                      type="number"
                      min="0"
                      value={form.stock}
                      onChange={(event) => setForm((c) => ({ ...c, stock: event.target.value }))}
                    />
                  </label>
                )}
              </div>

              <fieldset className="pd-section">
                <legend>Colours</legend>
                <p className="muted">
                  Pick a colour swatch and name. The first colour is the main colour shown on cards and inventory.
                </p>
                <div className="pd-colors">
                  {form.colors.map((entry, index) => (
                    <div key={index} className="pd-color-row">
                      <input
                        type="color"
                        aria-label={`Colour ${index + 1} swatch`}
                        value={/^#[0-9a-fA-F]{6}$/.test(entry.hex) ? entry.hex : "#4e4e4e"}
                        onChange={(event) => updateColor(index, { hex: event.target.value })}
                      />
                      <input
                        type="text"
                        placeholder="Colour name (e.g. Ivory, Olive)"
                        value={entry.name}
                        onChange={(event) => updateColor(index, { name: event.target.value })}
                      />
                      <input
                        type="text"
                        className="pd-hex"
                        placeholder="#4e4e4e"
                        value={entry.hex}
                        onChange={(event) => updateColor(index, { hex: event.target.value })}
                      />
                      <button
                        type="button"
                        className="btn line"
                        disabled={form.colors.length <= 1}
                        onClick={() => removeColor(index)}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <button type="button" className="btn line" onClick={addColor}>
                  + Add colour
                </button>
              </fieldset>

              <label className="pd-block">
                Description
                <textarea
                  rows={3}
                  maxLength={400}
                  value={form.description}
                  onChange={(event) => setForm((c) => ({ ...c, description: event.target.value }))}
                  placeholder="Short description shown on the product page and quick view…"
                />
              </label>

              <label className="pd-block">
                Product details / highlights (one per line)
                <textarea
                  rows={4}
                  value={form.detailsText}
                  onChange={(event) => setForm((c) => ({ ...c, detailsText: event.target.value }))}
                  placeholder={"100% combed cotton · 180 GSM\nRelaxed export fit\nMachine wash cold"}
                />
              </label>

              <fieldset className="pd-section">
                <legend>Occasions</legend>
                <div className="pd-occasions">
                  {OCCASION_OPTIONS.map((occ) => {
                    const active = form.occasions.includes(occ);
                    return (
                      <button
                        key={occ}
                        type="button"
                        className={`chip${active ? " is-active" : ""}`}
                        onClick={() => toggleOccasion(occ)}
                      >
                        {occ}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="pd-toggles">
                {selected.source === "inventory" && (
                  <label className="admin-toggle">
                    <span>Show online</span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={form.listed}
                      onChange={(event) => setForm((c) => ({ ...c, listed: event.target.checked }))}
                    />
                  </label>
                )}
                <label className="admin-toggle">
                  <span>Featured on home</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={form.featured}
                    onChange={(event) => setForm((c) => ({ ...c, featured: event.target.checked }))}
                  />
                </label>
              </div>

              {error && <p className="error">{error}</p>}
              {notice && <p className="notice">{notice}</p>}

              <div className="pd-actions">
                <button type="submit" className="btn solid" disabled={busy}>
                  {busy ? "Saving…" : "Save product details"}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
