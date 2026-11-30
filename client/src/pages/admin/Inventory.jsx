import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { useAuth } from "../../context/AuthContext";
import { isSuperAdmin } from "../../roles";
import { money, prettyDate } from "../../format";
import { Empty, Loading } from "../../components/ui";
import ItemPhoto from "./ItemPhoto";
import CategoryField from "./CategoryField";
import {
  AUDIENCES,
  CATEGORIES,
  CATEGORY_AUDIENCE_RULES,
  QUICK_SIZES,
  WAIST_SIZES,
  sizesForCategory,
  allowedAudiencesForCategory,
  barcodeSrc,
  categoryName,
  fetchBarcodes,
  stockLevel,
  stockText,
  variantText,
} from "./inventoryUtils";
import { colourFromImage } from "./colorFromImage";
import { enhancePhotoSafe, isUploadsInventoryImage, urlToDataUrl } from "./enhancePhoto";

const BEAUTIFY_SESSION_KEY = "sa-inv-photos-beautified";

function itemPhotoUrls(item) {
  const list = Array.isArray(item.images) && item.images.length ? item.images : item.image ? [item.image] : [];
  return [...new Set(list.map((src) => String(src || "").trim()).filter(isUploadsInventoryImage))];
}

function itemOriginalPhotoUrls(item) {
  const list =
    Array.isArray(item.imageOriginals) && item.imageOriginals.length
      ? item.imageOriginals
      : item.imageOriginal
        ? [item.imageOriginal]
        : [];
  return [...new Set(list.map((src) => String(src || "").trim()).filter(isUploadsInventoryImage))];
}

function itemSourcePhotoUrls(item) {
  const originals = itemOriginalPhotoUrls(item);
  return originals.length ? originals : itemPhotoUrls(item);
}

function hasStoredOriginals(item) {
  return itemOriginalPhotoUrls(item).length > 0;
}

const FIELDS = ["name", "color", "colorHex", "size", "category", "audience", "price", "cost", "stock", "notes", "listed", "featured"];
const NUMBER_FIELDS = ["price", "cost", "stock"];
const EMPTY_FORM = {
  name: "",
  color: "",
  colorHex: "",
  size: "",
  sizes: [],
  category: "",
  audience: "Unisex",
  price: "",
  cost: "",
  stock: "1",
  notes: "",
  listed: true,
  featured: false,
};
const STEPS = [
  { id: "photo", label: "Photo" },
  { id: "details", label: "Details" },
  { id: "review", label: "Review" },
];

function toForm(item) {
  return {
    name: item.name || "",
    color: item.color || "",
    colorHex: item.colorHex || "",
    size: item.size || "",
    sizes: item.size ? [item.size] : [],
    category: item.category || "",
    audience: AUDIENCES.includes(item.audience) ? item.audience : "Unisex",
    price: String(item.price ?? ""),
    cost: item.cost ? String(item.cost) : "",
    stock: String(item.stock ?? 0),
    notes: item.notes || "",
    listed: item.listed !== false,
    featured: Boolean(item.featured),
  };
}

function toPayload(form) {
  return {
    name: form.name.trim(),
    color: form.color.trim(),
    colorHex: (form.colorHex || "").trim(),
    size: form.size.trim(),
    category: form.category.trim(),
    audience: AUDIENCES.includes(form.audience) ? form.audience : "Unisex",
    price: Number(form.price),
    cost: form.cost.trim() === "" ? 0 : Number(form.cost),
    stock: form.stock.trim() === "" ? 0 : Number(form.stock),
    notes: form.notes.trim(),
    listed: form.listed !== false,
    featured: Boolean(form.featured),
  };
}

function selectedSizes(form) {
  if (Array.isArray(form.sizes) && form.sizes.length) return form.sizes;
  const single = String(form.size || "").trim();
  return single ? [single] : [];
}

function validate(form, { multiSize = false, rules = CATEGORY_AUDIENCE_RULES } = {}) {
  if (form.name.trim().length < 2) return "Give the item a name (at least 2 characters).";
  if (!AUDIENCES.includes(form.audience)) return "Pick a collection (Men, Women, Children, or Unisex).";
  if (!form.category.trim()) return "Pick a category for this collection.";
  const allowed = allowedAudiencesForCategory(form.category, rules);
  if (!allowed.includes(form.audience)) {
    return `“${form.category.trim()}” cannot be ${form.audience}. Allowed: ${allowed.join(", ")}.`;
  }
  if (form.price.trim() === "" || !(Number(form.price) >= 0)) return "Enter a selling price.";
  if (form.cost.trim() !== "" && !(Number(form.cost) >= 0)) return "Cost must be zero or more.";
  const stock = form.stock.trim() === "" ? 0 : Number(form.stock);
  if (!Number.isInteger(stock) || stock < 0) return "Stock must be a whole number, zero or more.";
  if (multiSize && !selectedSizes(form).length) return "Select at least one size (or type a custom size).";
  return "";
}

function changedFields(item, form) {
  const next = toPayload(form);
  const patch = {};
  FIELDS.forEach((field) => {
    let current = item[field];
    if (field === "listed") current = item.listed !== false;
    if (field === "featured") current = Boolean(item.featured);
    else if (current === undefined || current === null) current = NUMBER_FIELDS.includes(field) ? 0 : "";
    if (next[field] !== current) patch[field] = next[field];
  });
  return patch;
}

function marginPercent(price, cost) {
  if (!(price > 0) || !(cost > 0)) return null;
  return Math.round(((price - cost) / price) * 100);
}

function Thumb({ item }) {
  return item.image ? <img src={item.image} alt="" loading="lazy" /> : <span>{item.name.slice(0, 2)}</span>;
}

function ActionBar({ error, children }) {
  return (
    <div className="inv-bar">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {children}
    </div>
  );
}

function useSuggestions() {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState(CATEGORIES);
  const [rules, setRules] = useState(CATEGORY_AUDIENCE_RULES);

  useEffect(() => {
    api("/api/inventory")
      .then((data) => setItems(data.items))
      .catch(() => {});
    api("/api/inventory/categories")
      .then((data) => {
        setCategories(data.categories?.length ? data.categories : CATEGORIES);
        if (data.rules) setRules(data.rules);
      })
      .catch(() => {});
  }, []);

  const addCategory = useCallback(async (name) => {
    const data = await api("/api/inventory/categories", { method: "POST", body: { name } });
    setCategories(data.categories?.length ? data.categories : CATEGORIES);
    if (data.rules) setRules(data.rules);
    return categoryName(data.category) || name;
  }, []);

  return useMemo(() => {
    const collect = (field, defaults) => {
      const seen = new Map();
      [...defaults, ...items.map((item) => item[field])].forEach((value) => {
        const clean = String(value || "").trim();
        if (clean && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
      });
      return [...seen.values()];
    };
    return {
      categories,
      categoryNames: categories.map(categoryName).filter(Boolean),
      colors: collect("color", []),
      sizes: collect("size", QUICK_SIZES),
      audiences: AUDIENCES,
      rules,
      addCategory,
    };
  }, [items, categories, rules, addCategory]);
}

export function InventoryList() {
  const { user } = useAuth();
  const owner = isSuperAdmin(user);
  const navigate = useNavigate();
  const location = useLocation();
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice || "");
  const [query, setQuery] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [importing, setImporting] = useState(false);
  const [beautifying, setBeautifying] = useState(false);
  const [beautifyProgress, setBeautifyProgress] = useState("");
  const [openKeys, setOpenKeys] = useState(() => new Set());

  useEffect(() => {
    api("/api/inventory")
      .then((data) => setItems(data.items))
      .catch((err) => setError(err.message));
  }, []);

  function toggleGroup(key) {
    setOpenKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function beautifyExistingPhotos() {
    const list = items || [];
    const targets = list.filter((item) => itemSourcePhotoUrls(item).length);
    if (!targets.length) {
      setNotice("No uploaded inventory photos to beautify (seed/catalog images are skipped).");
      return;
    }
    const already = sessionStorage.getItem(BEAUTIFY_SESSION_KEY) === "1";
    if (
      !window.confirm(
        already
          ? `Photos were already beautified this session. Run again on ${targets.length} item${targets.length === 1 ? "" : "s"}? White backgrounds will be filled with a blurred cloth-matched backdrop (originals are kept so you can restore).`
          : `Beautify photos on ${targets.length} inventory item${targets.length === 1 ? "" : "s"}? White backgrounds will be filled with a blurred cloth-matched backdrop (no rotation). Current photos are saved as Original so you can restore.`
      )
    ) {
      return;
    }

    setBeautifying(true);
    setError("");
    setNotice("");
    setBeautifyProgress(`Beautifying 0 / ${targets.length}…`);

    const cache = new Map();
    let done = 0;
    let updated = 0;
    let failed = 0;

    async function enhancedFor(url) {
      if (cache.has(url)) return cache.get(url);
      const raw = await urlToDataUrl(url);
      const polished = await enhancePhotoSafe(raw);
      cache.set(url, polished);
      return polished;
    }

    try {
      for (const item of targets) {
        done += 1;
        setBeautifyProgress(`Beautifying ${done} / ${targets.length}…`);
        const urls = itemSourcePhotoUrls(item);
        try {
          const polished = [];
          for (const url of urls) {
            polished.push(await enhancedFor(url));
          }
          if (!polished.length) continue;
          const data = await api(`/api/inventory/${item.id}/image`, {
            method: "POST",
            body: { images: polished, replace: true, preserveOriginal: true },
          });
          const latest = data.item || item;
          setItems((current) => (current || []).map((row) => (row.id === item.id ? latest : row)));
          updated += 1;
        } catch {
          failed += 1;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      sessionStorage.setItem(BEAUTIFY_SESSION_KEY, "1");
      setNotice(
        failed
          ? `Beautified ${updated} item${updated === 1 ? "" : "s"}; ${failed} could not be updated.`
          : `Beautified photos on ${updated} item${updated === 1 ? "" : "s"}. Use “Restore original photos” to undo.`
      );
    } finally {
      setBeautifying(false);
      setBeautifyProgress("");
    }
  }

  async function restoreOriginalPhotos() {
    const list = items || [];
    const targets = list.filter(hasStoredOriginals);
    if (!targets.length) {
      setNotice(
        "No saved originals yet. Beautify again first (this keeps a copy), or use Original when capturing a new photo. Photos beautified before this update cannot be restored."
      );
      return;
    }
    if (
      !window.confirm(
        `Restore original photos on ${targets.length} item${targets.length === 1 ? "" : "s"}? Beautified versions will be replaced.`
      )
    ) {
      return;
    }

    setBeautifying(true);
    setError("");
    setNotice("");
    setBeautifyProgress(`Restoring 0 / ${targets.length}…`);
    let done = 0;
    let updated = 0;
    let failed = 0;
    try {
      for (const item of targets) {
        done += 1;
        setBeautifyProgress(`Restoring ${done} / ${targets.length}…`);
        try {
          const data = await api(`/api/inventory/${item.id}/images/restore-originals`, { method: "POST", body: {} });
          setItems((current) => (current || []).map((row) => (row.id === item.id ? data.item : row)));
          updated += 1;
        } catch {
          failed += 1;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      sessionStorage.removeItem(BEAUTIFY_SESSION_KEY);
      setNotice(
        failed
          ? `Restored originals on ${updated} item${updated === 1 ? "" : "s"}; ${failed} could not be restored.`
          : `Restored original photos on ${updated} item${updated === 1 ? "" : "s"}.`
      );
    } finally {
      setBeautifying(false);
      setBeautifyProgress("");
    }
  }

  async function importCatalog() {
    if (
      !window.confirm(
        "Import sellable shop products into inventory? Homepage image-only products are skipped. Each size gets a barcode for POS."
      )
    ) {
      return;
    }
    setImporting(true);
    setError("");
    setNotice("");
    try {
      const data = await api("/api/inventory/import-catalog", { method: "POST", body: {} });
      setItems(data.items);
      setNotice(
        data.createdCount
          ? `Imported ${data.createdCount} inventory rows from sellable shop products.`
          : "Sellable shop products were already in inventory (or only homepage images remain) — nothing new to add."
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  }

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (items || []).filter((item) => {
      if (lowOnly && stockLevel(item.stock) === "ok") return false;
      if (!term) return true;
      return [item.name, item.sku, item.barcode, item.color, item.size, item.category, item.notes]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [items, query, lowOnly]);

  const groups = useMemo(() => {
    const map = new Map();
    visible.forEach((item) => {
      const key =
        item.sourceProductId ||
        `${String(item.name || "").toLowerCase()}|${String(item.color || "").toLowerCase()}|${String(item.category || "").toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          name: item.name,
          color: item.color,
          category: item.category,
          image: item.image,
          price: item.price,
          variants: [],
        });
      }
      const group = map.get(key);
      group.variants.push(item);
      if (!group.image && item.image) group.image = item.image;
      if (!group.price && item.price) group.price = item.price;
    });
    return [...map.values()].map((group) => {
      const variants = group.variants.slice().sort((a, b) => String(a.size || "").localeCompare(String(b.size || ""), undefined, { numeric: true }));
      const stock = variants.reduce((sum, item) => sum + Number(item.stock || 0), 0);
      const level = stockLevel(stock);
      const worst = variants.some((item) => stockLevel(item.stock) === "out")
        ? "out"
        : variants.some((item) => stockLevel(item.stock) === "low")
          ? "low"
          : level;
      return { ...group, variants, stock, level: worst };
    });
  }, [visible]);

  if (!items) return error ? <p className="error">{error}</p> : <Loading />;

  const lowCount = items.filter((item) => stockLevel(item.stock) !== "ok").length;
  const units = items.reduce((sum, item) => sum + item.stock, 0);
  const retailValue = items.reduce((sum, item) => sum + item.price * item.stock, 0);
  const styleCount = new Set(
    items.map(
      (item) =>
        item.sourceProductId ||
        `${String(item.name || "").toLowerCase()}|${String(item.color || "").toLowerCase()}|${String(item.category || "").toLowerCase()}`
    )
  ).size;

  // Barcode scanners type the code and press Enter, so an exact match opens the item.
  function onSearch(event) {
    event.preventDefault();
    const code = query.trim().toUpperCase();
    const match = items.find((item) => item.barcode.toUpperCase() === code || item.sku.toUpperCase() === code);
    if (match && owner) navigate(`/admin/inventory/${match.id}`);
  }

  async function remove(item) {
    if (!window.confirm(`Delete ${item.name} (${item.barcode})? It will be removed from inventory and the POS.`)) return;
    setError("");
    setNotice("");
    try {
      await api(`/api/inventory/${item.id}`, { method: "DELETE" });
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setNotice(`${item.name} deleted.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="stat-grid">
        <article>
          <p className="kicker">Styles</p>
          <strong>{styleCount}</strong>
        </article>
        <article>
          <p className="kicker">Size rows</p>
          <strong>{items.length}</strong>
        </article>
        <article>
          <p className="kicker">Units in stock</p>
          <strong>{units}</strong>
        </article>
        <article>
          <p className="kicker">Low stock</p>
          <strong>{lowCount}</strong>
        </article>
        <article>
          <p className="kicker">Retail value</p>
          <strong>{money(retailValue)}</strong>
        </article>
      </div>

      <div className="inv-toolbar inv-list-toolbar">
        <form className="inv-search" role="search" onSubmit={onSearch}>
          <label className="sr" htmlFor="inv-search">
            Search inventory
          </label>
          <input
            id="inv-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search or scan a barcode"
          />
        </form>
        <div className="pills">
          <button type="button" className={lowOnly ? "on" : ""} aria-pressed={lowOnly} onClick={() => setLowOnly((on) => !on)}>
            Low stock ({lowCount})
          </button>
        </div>
        {owner && (
          <>
            <button className="btn line" type="button" disabled={importing} onClick={importCatalog}>
              {importing ? "Importing…" : "Import shop products"}
            </button>
            <button className="btn line" type="button" disabled={beautifying || !items?.length} onClick={beautifyExistingPhotos}>
              {beautifying && beautifyProgress.startsWith("Beautifying") ? beautifyProgress : "Beautify existing photos"}
            </button>
            <button className="btn line" type="button" disabled={beautifying || !items?.length} onClick={restoreOriginalPhotos}>
              {beautifying && beautifyProgress.startsWith("Restoring") ? beautifyProgress : "Restore original photos"}
            </button>
            <Link className="btn line" to="/admin/barcodes">
              Print labels
            </Link>
          </>
        )}
        <Link className="btn solid" to="/admin/inventory/new">
          Add item
        </Link>
      </div>

      {beautifyProgress && <p className="muted">{beautifyProgress}</p>}
      {notice && <p className="notice">{notice}</p>}
      {error && <p className="error">{error}</p>}

      {items.length === 0 ? (
        <Empty
          title="No inventory yet"
          text="The online shop catalog is separate from POS inventory. Import shop products to create barcodes, or add a new floor item with a photo."
          action={
            <>
              {owner && (
                <button className="btn solid" type="button" disabled={importing} onClick={importCatalog}>
                  {importing ? "Importing…" : "Import shop products"}
                </button>
              )}
              <Link className="btn line" to="/admin/inventory/new">
                Add your first item
              </Link>
            </>
          }
        />
      ) : groups.length === 0 ? (
        <p className="muted">Nothing matches{query.trim() ? ` “${query.trim()}”` : ""}.</p>
      ) : (
        <ul className="inv-list">
          {groups.map((group) => {
            const primary = group.variants[0];
            const sizeIds = group.variants.map((item) => item.id).join(",");
            const open = openKeys.has(group.key);
            return (
              <li key={group.key} className={`inv-group is-${group.level} ${open ? "is-open" : ""}`}>
                <button
                  type="button"
                  className="inv-group-head"
                  aria-expanded={open}
                  onClick={() => toggleGroup(group.key)}
                >
                  <span className="inv-thumb" aria-hidden="true">
                    <Thumb item={primary} />
                  </span>
                  <span className="inv-group-title">
                    <span className="inv-group-name">{group.name}</span>
                    <span className="muted inv-group-meta">
                      {[group.color, group.category, `${group.variants.length} sizes`].filter(Boolean).join(" · ")}
                    </span>
                    <span className="inv-group-summary">
                      <strong>{money(group.price)}</strong>
                      <span className={`inv-stock is-${group.level}`}>{stockText(group.stock)}</span>
                    </span>
                  </span>
                  <span className="inv-group-toggle">{open ? "Collapse" : "Expand"}</span>
                </button>
                {open && (
                  <div className="inv-group-body">
                    {owner && (
                      <div className="inv-group-tools">
                        <Link to={`/admin/inventory/${primary.id}`}>Open</Link>
                        <Link to={`/admin/barcodes?ids=${encodeURIComponent(sizeIds)}`}>All labels</Link>
                      </div>
                    )}
                    <ul className="inv-size-list">
                      {group.variants.map((item) => {
                        const level = stockLevel(item.stock);
                        return (
                          <li key={item.id} className={`is-${level}`}>
                            <span className="inv-size-label">{item.size || "One"}</span>
                            <code className="inv-code">{item.barcode}</code>
                            <strong className="inv-price">{money(item.price)}</strong>
                            <div className="inv-size-tools">
                              <span className={`inv-stock is-${level}`}>{stockText(item.stock)}</span>
                              {owner && (
                                <>
                                  <Link to={`/admin/inventory/${item.id}`} aria-label={`Edit ${item.name} ${item.size}`}>
                                    Edit
                                  </Link>
                                  <Link
                                    to={`/admin/barcodes?ids=${encodeURIComponent(item.id)}`}
                                    aria-label={`Barcode for ${item.name} ${item.size}`}
                                  >
                                    Barcode
                                  </Link>
                                  <button
                                    type="button"
                                    className="text-link inv-danger"
                                    onClick={() => remove(item)}
                                    aria-label={`Delete ${item.name} ${item.size}`}
                                  >
                                    Delete
                                  </button>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ItemFields({ form, onChange, suggestions, multiSize = false, colourHint }) {
  const rules = suggestions.rules || CATEGORY_AUDIENCE_RULES;
  const audience = AUDIENCES.includes(form.audience) ? form.audience : "Unisex";
  // Every category is always offered; the Collection only narrows what is allowed for hard-ruled ones (Saree = Women).
  const categoryOptions = (() => {
    const names = (suggestions.categories || []).map(categoryName).filter(Boolean);
    const current = form.category.trim();
    return current && !names.some((value) => value.toLowerCase() === current.toLowerCase())
      ? [current, ...names]
      : names;
  })();
  const audienceOptions = form.category.trim()
    ? allowedAudiencesForCategory(form.category, rules)
    : AUDIENCES;
  const set = (field) => (event) => onChange({ ...form, [field]: event.target.value });
  const values = toPayload(form);
  const margin = marginPercent(values.price, values.cost);
  const sizes = selectedSizes(form);
  const sizeOptions = sizesForCategory(form.category);
  const waist = sizeOptions === WAIST_SIZES;

  function toggleSize(size) {
    if (!multiSize) {
      onChange({ ...form, size, sizes: [size] });
      return;
    }
    const next = sizes.includes(size) ? sizes.filter((entry) => entry !== size) : [...sizes, size];
    onChange({ ...form, sizes: next, size: next[0] || "" });
  }

  function addCustomSize(event) {
    event.preventDefault();
    const custom = String(form.size || "").trim();
    if (!custom) return;
    if (!multiSize) return;
    if (sizes.includes(custom)) return;
    onChange({ ...form, sizes: [...sizes, custom], size: "" });
  }

  return (
    <div className="form-grid inv-fields">
      <label className="span-2">
        Name
        <input
          value={form.name}
          onChange={set("name")}
          required
          minLength={2}
          maxLength={120}
          autoComplete="off"
          placeholder="e.g. Casual Export Oxford"
        />
      </label>
      <label>
        Collection
        <select
          value={audienceOptions.includes(audience) ? audience : audienceOptions[0] || ""}
          onChange={(event) => {
            const nextAudience = event.target.value;
            const keep = !form.category.trim() || allowedAudiencesForCategory(form.category, rules).includes(nextAudience);
            onChange({
              ...form,
              audience: nextAudience,
              category: keep ? form.category : "",
            });
          }}
        >
          {AUDIENCES.map((value) => {
            const allowed = audienceOptions.includes(value);
            return (
              <option key={value} value={value} disabled={!allowed}>
                {value}
                {!allowed ? " (not for this category)" : ""}
              </option>
            );
          })}
        </select>
      </label>
      <CategoryField
        value={form.category}
        categories={categoryOptions}
        required
        onAdd={suggestions.addCategory}
        onChange={(nextCategory) => {
          const allowed = allowedAudiencesForCategory(nextCategory, rules);
          const offered = sizesForCategory(nextCategory);
          const kept = selectedSizes(form).filter((size) => offered.includes(size));
          onChange({
            ...form,
            category: nextCategory,
            audience: allowed.includes(form.audience) ? form.audience : allowed[0] || form.audience,
            sizes: kept,
            size: kept.includes(form.size) ? form.size : kept[0] || "",
          });
        }}
      />
      <label>
        Colour
        <input value={form.color} onChange={set("color")} maxLength={40} list="inv-colors" autoComplete="off" />
      </label>
      {colourHint && (
        <div className="span-2 inv-colour-hint">
          <span className="inv-swatch" style={{ background: colourHint.hex }} aria-hidden />
          <span>
            From photo: <strong>{colourHint.name}</strong> ({colourHint.hex})
          </span>
          <button
            type="button"
            className="btn line"
            onClick={() => onChange({ ...form, color: colourHint.name, colorHex: colourHint.hex })}
          >
            Use this colour
          </button>
        </div>
      )}
      {multiSize ? (
        <>
          <div className="span-2">
            <p className="inv-field-label">{waist ? "Waist size (select all that apply)" : "Sizes (select all that apply)"}</p>
            <p className="muted inv-field-help">
              {waist
                ? "Pants use waist inches. Each size becomes its own stock row with a unique barcode."
                : "Each size becomes its own stock row with a unique barcode."}
            </p>
          </div>
          <div className="span-2 size-row inv-size-picks" role="group" aria-label="Sizes">
            {sizeOptions.map((size) => (
              <button
                key={size}
                type="button"
                className={sizes.includes(size) ? "on" : ""}
                aria-pressed={sizes.includes(size)}
                onClick={() => toggleSize(size)}
              >
                {size}
              </button>
            ))}
          </div>
          {sizes.length > 0 && (
            <p className="span-2 muted">
              Selected: {sizes.join(", ")}
            </p>
          )}
          <label className="span-2">
            Add custom size
            <div className="inv-custom-size">
              <input
                value={form.size}
                onChange={set("size")}
                maxLength={20}
                list="inv-sizes"
                autoComplete="off"
                placeholder="e.g. 32 or 8-9Y"
              />
              <button type="button" className="btn line" onClick={addCustomSize}>
                Add size
              </button>
            </div>
          </label>
        </>
      ) : (
        <>
          <label className="span-2">
            Size
            <input value={form.size} onChange={set("size")} maxLength={20} list="inv-sizes" autoComplete="off" />
          </label>
          <div className="span-2 size-row inv-size-picks" role="group" aria-label={waist ? "Waist sizes" : "Quick sizes"}>
            {sizeOptions.map((size) => (
              <button
                key={size}
                type="button"
                className={form.size === size ? "on" : ""}
                aria-pressed={form.size === size}
                onClick={() => onChange({ ...form, size })}
              >
                {size}
              </button>
            ))}
          </div>
        </>
      )}
      <label>
        Price (৳)
        <input type="number" inputMode="decimal" min="0" step="0.01" value={form.price} onChange={set("price")} required />
      </label>
      <label>
        Cost (৳)
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={form.cost}
          onChange={set("cost")}
          placeholder="Optional"
        />
      </label>
      <label>
        Stock
        <input type="number" inputMode="numeric" min="0" step="1" value={form.stock} onChange={set("stock")} />
      </label>
      <div className="inv-margin">
        <span>Margin</span>
        <output>{margin === null ? "—" : `${margin}%`}</output>
      </div>
      <label className="span-2">
        Notes
        <textarea
          rows={3}
          maxLength={400}
          value={form.notes}
          onChange={set("notes")}
          placeholder="Fabric, supplier, shelf…"
        />
      </label>
      {"listed" in form && (
        <label className="span-2 inv-listed admin-toggle">
          <span>Show in online shop</span>
          <input
            type="checkbox"
            role="switch"
            checked={form.listed !== false}
            onChange={(event) => onChange({ ...form, listed: event.target.checked })}
          />
        </label>
      )}
      {"featured" in form && (
        <label className="span-2 inv-listed admin-toggle">
          <span>Featured</span>
          <input
            type="checkbox"
            role="switch"
            checked={Boolean(form.featured)}
            onChange={(event) => onChange({ ...form, featured: event.target.checked })}
          />
        </label>
      )}
      <datalist id="inv-colors">
        {suggestions.colors.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id="inv-sizes">
        {suggestions.sizes.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
    </div>
  );
}

function ItemPreview({ form, photo }) {
  const values = toPayload(form);
  const sizes = selectedSizes(form);
  const margin = marginPercent(values.price, values.cost);
  const level = stockLevel(values.stock);

  return (
    <article className="inv-preview">
      <div className="inv-preview-media">{photo ? <img src={photo} alt="" /> : <span>No photo</span>}</div>
      <div className="inv-preview-body">
        {(values.audience || values.category) && (
          <p className="kicker">{[values.audience, values.category].filter(Boolean).join(" · ")}</p>
        )}
        <h3>{values.name}</h3>
        <p className="muted">
          {[values.color, sizes.join(", ")].filter(Boolean).join(" · ") || "No colour or size"}
        </p>
        <p className="price">{money(values.price)}</p>
        <dl className="inv-facts">
          <div>
            <dt>Sizes</dt>
            <dd>{sizes.length ? `${sizes.length} barcode${sizes.length === 1 ? "" : "s"}` : "—"}</dd>
          </div>
          <div>
            <dt>Stock each</dt>
            <dd>
              <span className={`inv-stock is-${level}`}>{stockText(values.stock)}</span>
            </dd>
          </div>
          <div>
            <dt>Cost</dt>
            <dd>{values.cost ? money(values.cost) : "—"}</dd>
          </div>
          <div>
            <dt>Margin</dt>
            <dd>{margin === null ? "—" : `${margin}%`}</dd>
          </div>
          <div>
            <dt>Barcode</dt>
            <dd>One unique code per size on save</dd>
          </div>
        </dl>
        {values.notes && <p className="inv-notes">{values.notes}</p>}
      </div>
    </article>
  );
}

export function InventoryEditor() {
  const { id } = useParams();
  return id ? <EditItem key={id} id={id} /> : <AddItem />;
}

function AddItem() {
  const { user } = useAuth();
  const owner = isSuperAdmin(user);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const suggestions = useSuggestions();
  const [form, setForm] = useState(EMPTY_FORM);
  const [photo, setPhoto] = useState("");
  const [photoMeta, setPhotoMeta] = useState(null);
  const [colourHint, setColourHint] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const requested = STEPS.some((entry) => entry.id === searchParams.get("step")) ? searchParams.get("step") : "photo";
  const problem = validate(form, { multiSize: true, rules: suggestions.rules });
  const step = requested === "review" && problem ? "details" : requested;
  const stepIndex = STEPS.findIndex((entry) => entry.id === step);
  const flowRef = useRef(null);

  useEffect(() => {
    const flow = flowRef.current;
    if (flow && flow.getBoundingClientRect().top < 0) flow.scrollIntoView({ block: "start" });
  }, [step]);

  async function onPhoto(dataUrl, meta) {
    setPhoto(dataUrl);
    setPhotoMeta(meta && meta.original ? meta : null);
    setColourHint(null);
    if (!dataUrl) return;
    try {
      const hint = await colourFromImage(dataUrl);
      setColourHint(hint);
      setForm((current) => (current.color.trim() ? current : { ...current, color: hint.name, colorHex: hint.hex }));
    } catch {
      /* ignore colour sample failures */
    }
  }

  function goTo(next) {
    setError("");
    setSearchParams(next === "photo" ? {} : { step: next }, { replace: next === requested });
  }

  function toReview(event) {
    event.preventDefault();
    if (problem) {
      setError(problem);
      return;
    }
    goTo("review");
  }

  async function save() {
    setSaving(true);
    setError("");
    const sizes = selectedSizes(form);
    const base = toPayload(form);
    const created = [];
    let sharedStyleId = "";
    try {
      for (const size of sizes) {
        const body = { ...base, size };
        if (sharedStyleId) body.styleId = sharedStyleId;
        const { item } = await api("/api/inventory", {
          method: "POST",
          body,
        });
        if (!sharedStyleId) sharedStyleId = item.styleId || item.id;
        if (photo) {
          try {
            const body = { image: photo, replace: true };
            if (photoMeta?.original) body.original = photoMeta.original;
            await api(`/api/inventory/${item.id}/image`, { method: "POST", body });
          } catch {
            /* photo optional per variant */
          }
        }
        created.push(item);
      }
    } catch (err) {
      setError(err.message);
      setSaving(false);
      return;
    }
    const ids = created.map((item) => item.id).join(",");
    const notice =
      created.length === 1
        ? `${created[0].name} saved with barcode ${created[0].barcode}.`
        : `${created.length} sizes saved (${created.map((item) => item.size).join(", ")}). Each has its own barcode.`;
    navigate(owner ? `/admin/barcodes?ids=${encodeURIComponent(ids)}` : "/admin/inventory", {
      replace: true,
      state: { notice },
    });
  }

  return (
    <div className="inv-flow" ref={flowRef}>
      <div className="inv-flow-head">
        <div>
          <Link className="inv-back" to="/admin/inventory">
            ← Inventory
          </Link>
          <h2>Add item</h2>
        </div>
      </div>

      <ol className="inv-steps">
        {STEPS.map((entry, index) => (
          <li
            key={entry.id}
            className={index < stepIndex ? "is-done" : index === stepIndex ? "is-current" : ""}
            aria-current={index === stepIndex ? "step" : undefined}
          >
            <button type="button" disabled={index >= stepIndex} onClick={() => goTo(entry.id)}>
              <span>{index + 1}</span>
              {entry.label}
            </button>
          </li>
        ))}
      </ol>

      {step === "photo" && (
        <section>
          <ItemPhoto
            src={photo}
            onChange={onPhoto}
            onRemove={() => {
              setPhoto("");
              setPhotoMeta(null);
              setColourHint(null);
            }}
            note="Shoot the piece flat or on a hanger against a plain background. Colour is suggested from the photo."
          />
          {colourHint && (
            <p className="notice inv-colour-inline">
              <span className="inv-swatch" style={{ background: colourHint.hex }} aria-hidden />
              Suggested colour: <strong>{colourHint.name}</strong> — you can change it on the next step.
            </p>
          )}
          <ActionBar error={error}>
            <Link className="btn line" to="/admin/inventory">
              Cancel
            </Link>
            <button type="button" className="btn solid" onClick={() => goTo("details")}>
              {photo ? "Next: details" : "Skip photo"}
            </button>
          </ActionBar>
        </section>
      )}

      {step === "details" && (
        <form onSubmit={toReview} noValidate>
          <div className="panel">
            <ItemFields
              multiSize
              colourHint={colourHint}
              form={form}
              onChange={(next) => {
                setForm(next);
                setError("");
              }}
              suggestions={suggestions}
            />
          </div>
          <ActionBar error={error}>
            <button type="button" className="btn line" onClick={() => goTo("photo")}>
              Back
            </button>
            <button type="submit" className="btn solid">
              Review
            </button>
          </ActionBar>
        </form>
      )}

      {step === "review" && (
        <section>
          <ItemPreview form={form} photo={photo} />
          <ActionBar error={error}>
            <button type="button" className="btn line" onClick={() => goTo("details")}>
              Edit details
            </button>
            <button type="button" className="btn solid" disabled={saving} onClick={save}>
              {saving
                ? "Saving…"
                : selectedSizes(form).length > 1
                  ? `Save ${selectedSizes(form).length} sizes`
                  : "Save item"}
            </button>
          </ActionBar>
        </section>
      )}
    </div>
  );
}

function AddSizesPanel({ item, onCreated }) {
  const [picked, setPicked] = useState([]);
  const [custom, setCustom] = useState("");
  const [stock, setStock] = useState(String(item.stock ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggle(size) {
    setPicked((current) => (current.includes(size) ? current.filter((entry) => entry !== size) : [...current, size]));
  }

  async function createSizes(event) {
    event.preventDefault();
    const sizes = [...picked];
    const extra = custom.trim();
    if (extra && !sizes.includes(extra)) sizes.push(extra);
    if (!sizes.length) {
      setError("Select one or more sizes.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api(`/api/inventory/${item.id}/sizes`, {
        method: "POST",
        body: { sizes, stock: stock === "" ? item.stock : Number(stock) },
      });
      setPicked([]);
      setCustom("");
      onCreated(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel inv-add-sizes">
      <h3>Add more sizes</h3>
      <p className="muted">
        Keeps the same photo, name, colour, price and category. Each size gets its own barcode and stock — no need to re-photograph.
      </p>
      <div className="size-row inv-size-picks" role="group" aria-label="Additional sizes">
        {sizesForCategory(item.category).map((size) => (
          <button
            key={size}
            type="button"
            className={picked.includes(size) || item.size === size ? "on" : ""}
            disabled={item.size === size}
            aria-pressed={picked.includes(size)}
            onClick={() => toggle(size)}
          >
            {size}
          </button>
        ))}
      </div>
      <div className="inv-custom-size">
        <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Custom size" maxLength={20} />
        <label>
          Stock each
          <input type="number" min="0" step="1" value={stock} onChange={(e) => setStock(e.target.value)} />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <button type="button" className="btn solid" disabled={busy} onClick={createSizes}>
        {busy ? "Creating…" : "Create sizes + barcodes"}
      </button>
    </section>
  );
}

function EditItem({ id }) {
  const navigate = useNavigate();
  const location = useLocation();
  const suggestions = useSuggestions();
  const [item, setItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [photo, setPhoto] = useState("");
  const [photoMeta, setPhotoMeta] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [restoringOriginal, setRestoringOriginal] = useState(false);
  const [barcodeSvg, setBarcodeSvg] = useState("");
  const [siblings, setSiblings] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice || "");
  const [error, setError] = useState(location.state?.error || "");
  const [saving, setSaving] = useState(false);
  const barcode = item?.barcode;

  function loadItem() {
    return api(`/api/inventory/${id}`)
      .then((data) => {
        setItem(data.item);
        setForm(toForm(data.item));
        return data.item;
      })
      .then((current) =>
        api("/api/inventory").then((list) => {
          setSiblings(
            list.items.filter(
              (entry) =>
                entry.id !== current.id &&
                entry.name === current.name &&
                entry.color === current.color &&
                entry.category === current.category
            )
          );
        })
      )
      .catch((err) => setLoadError(err.message));
  }

  useEffect(() => {
    loadItem();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!barcode) return;
    fetchBarcodes([id])
      .then((data) => setBarcodeSvg(data.items[0]?.svg || ""))
      .catch(() => setBarcodeSvg(""));
  }, [id, barcode]);

  if (loadError) {
    return (
      <div>
        <p className="error">{loadError}</p>
        <Link to="/admin/inventory">Back to inventory</Link>
      </div>
    );
  }
  if (!item) return <Loading />;

  const patch = changedFields(item, form);
  const dirty = Object.keys(patch).length > 0 || Boolean(photo) || removePhoto;
  const shownPhoto = photo || (removePhoto ? "" : item.image);
  const level = stockLevel(item.stock);

  async function save(event) {
    event.preventDefault();
    const problem = validate(form, { rules: suggestions.rules });
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");

    const body = { ...patch };
    // Guards absolute stock edits against POS sales that landed while this form was open.
    if (body.stock !== undefined) body.baseVersion = item.version;
    if (removePhoto && !photo) body.image = "";

    if (Object.keys(body).length) {
      try {
        const data = await api(`/api/inventory/${id}`, { method: "PATCH", body });
        setItem(data.item);
        setForm(toForm(data.item));
        setRemovePhoto(false);
      } catch (err) {
        const fresh = err.status === 409 ? await api(`/api/inventory/${id}`).catch(() => null) : null;
        if (fresh) {
          setItem(fresh.item);
          setForm((current) => ({ ...current, stock: String(fresh.item.stock) }));
          setError(`Stock changed to ${fresh.item.stock} while you were editing (probably a POS sale). Check the count and save again.`);
        } else {
          setError(err.message);
        }
        setSaving(false);
        return;
      }
    }

    if (photo) {
      try {
        const body = { image: photo, replace: true, preserveOriginal: true };
        if (photoMeta?.original) body.original = photoMeta.original;
        const data = await api(`/api/inventory/${id}/image`, { method: "POST", body });
        setItem(data.item);
        setPhoto("");
        setPhotoMeta(null);
      } catch (err) {
        setError(`Details saved, but the photo didn't upload: ${err.message}`);
        setSaving(false);
        return;
      }
    }

    setNotice("Changes saved.");
    setSaving(false);
  }

  async function restoreOriginal() {
    if (!window.confirm("Restore the original photo for this item? The beautified shop image will be replaced.")) return;
    setRestoringOriginal(true);
    setError("");
    try {
      const data = await api(`/api/inventory/${id}/images/restore-originals`, { method: "POST", body: {} });
      setItem(data.item);
      setPhoto("");
      setPhotoMeta(null);
      setRemovePhoto(false);
      setNotice("Original photo restored.");
    } catch (err) {
      setError(err.message || "Could not restore the original photo.");
    } finally {
      setRestoringOriginal(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete ${item.name} (${item.barcode})? It will be removed from inventory and the POS.`)) return;
    setError("");
    try {
      await api(`/api/inventory/${id}`, { method: "DELETE" });
      navigate("/admin/inventory", { replace: true, state: { notice: `${item.name} deleted.` } });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="inv-edit" onSubmit={save} noValidate>
      <div className="inv-flow-head">
        <div>
          <Link className="inv-back" to="/admin/inventory">
            ← Inventory
          </Link>
          <h2>{item.name}</h2>
          <span className={`inv-stock is-${level}`}>{stockText(item.stock)}</span>
        </div>
        <Link className="btn line" to="/admin/inventory/new">
          Add another
        </Link>
      </div>

      {notice && <p className="notice">{notice}</p>}

      <div className="inv-edit-grid">
        <aside className="inv-edit-side">
          <ItemPhoto
            src={shownPhoto}
            images={
              photo
                ? [photo, ...((item.images && item.images.length ? item.images : item.image ? [item.image] : []))]
                : removePhoto
                  ? []
                  : item.images && item.images.length
                    ? item.images
                    : item.image
                      ? [item.image]
                      : []
            }
            onChange={(dataUrl, meta) => {
              setPhoto(dataUrl);
              setPhotoMeta(meta && meta.original ? meta : null);
              setRemovePhoto(false);
            }}
            onAdd={async (dataUrl, meta) => {
              setError("");
              try {
                const empty = !(item.images && item.images.length) && !item.image;
                const body = empty
                  ? { image: dataUrl, replace: true, original: meta?.original, preserveOriginal: true }
                  : { image: dataUrl };
                const data = await api(empty ? `/api/inventory/${id}/image` : `/api/inventory/${id}/images`, {
                  method: "POST",
                  body,
                });
                setItem(data.item);
                setPhoto("");
                setPhotoMeta(null);
                setRemovePhoto(false);
                setNotice("Photo added.");
                if (!form.color.trim()) {
                  try {
                    const hint = await colourFromImage(dataUrl);
                    setForm((current) => ({ ...current, color: hint.name, colorHex: hint.hex }));
                  } catch {
                    /* ignore */
                  }
                }
              } catch (err) {
                setError(err.message || "Could not upload photo.");
                throw err;
              }
            }}
            onRemoveAt={async (index) => {
              setError("");
              try {
                const data = await api(`/api/inventory/${id}/images/${index}`, { method: "DELETE" });
                setItem(data.item);
                setPhoto("");
                setPhotoMeta(null);
                setNotice("Photo removed.");
              } catch (err) {
                setError(err.message || "Could not remove photo.");
              }
            }}
            canRestoreOriginal={hasStoredOriginals(item)}
            restoringOriginal={restoringOriginal}
            onRestoreOriginal={restoreOriginal}
            note="Add up to 8 angles. The first photo is the main shop image. Use Original / Beautified before adding a new shot."
          />
          <section className="inv-barcode-card">
            <p className="kicker">Barcode</p>
            {barcodeSvg ? <img src={barcodeSrc(barcodeSvg)} alt={`Barcode ${item.barcode}`} /> : <code>{item.barcode}</code>}
            <p className="muted inv-barcode-code">{item.barcode}</p>
            <dl className="inv-facts">
              <div>
                <dt>SKU</dt>
                <dd>{item.sku}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{prettyDate(item.updatedAt)}</dd>
              </div>
            </dl>
            <Link className="btn solid" to={`/admin/barcodes?ids=${encodeURIComponent(item.id)}`}>
              Create / print barcode label
            </Link>
            {siblings.length > 0 && (
              <div className="inv-siblings">
                <p className="kicker">Other sizes</p>
                <ul>
                  {siblings.map((sibling) => (
                    <li key={sibling.id}>
                      <Link to={`/admin/inventory/${sibling.id}`}>
                        {sibling.size || "—"} · {sibling.barcode}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </aside>
        <div className="inv-edit-main">
          <div className="panel">
            <ItemFields form={form} onChange={setForm} suggestions={suggestions} />
          </div>
          <AddSizesPanel
            item={item}
            onCreated={(result) => {
              const ids = result.created.map((entry) => entry.id).join(",");
              setNotice(
                `Created ${result.created.length} size${result.created.length === 1 ? "" : "s"}: ${result.created
                  .map((entry) => entry.size)
                  .join(", ")}. Same photo reused.`
              );
              loadItem();
              if (ids) navigate(`/admin/barcodes?ids=${encodeURIComponent(ids)}`, { state: { notice: "Print labels for the new sizes." } });
            }}
          />
        </div>
      </div>

      <ActionBar error={error}>
        <button type="button" className="text-link inv-danger" onClick={remove}>
          Delete item
        </button>
        <button type="submit" className="btn solid" disabled={!dirty || saving}>
          {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
        </button>
      </ActionBar>
    </form>
  );
}
