import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { money } from "../format";
import { defaultSize } from "../commerce";
import { useShop } from "../context/ShopContext";
import { Loading, Modal } from "./ui";

const FALLBACK_IMG = "/images/studio-table.jpg";

function galleryOf(product) {
  if (Array.isArray(product?.images) && product.images.length) return product.images;
  if (product?.image) return [product.image];
  return [FALLBACK_IMG];
}

function InteractiveCard({ product, onQuickView }) {
  const { wishlist, toggleWish } = useShop();
  const saved = wishlist.includes(product.id);
  const gallery = galleryOf(product);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [hovered, setHovered] = useState(false);

  // When hovering a multi-photo piece without manually picking a dot, reveal the second angle.
  const shownIdx = hovered && photoIdx === 0 && gallery.length > 1 ? 1 : Math.min(photoIdx, gallery.length - 1);
  const src = gallery[shownIdx] || FALLBACK_IMG;
  const colors = Array.isArray(product.colors) ? product.colors : [];
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];

  return (
    <article
      className="product-card home-casual-card"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setPhotoIdx(0);
      }}
    >
      <div className="home-casual-media">
        <Link to={`/product/${product.id}`} className="product-media home-casual-link">
          <img
            src={src}
            alt={product.name}
            loading="lazy"
            decoding="async"
            onError={(event) => {
              if (event.currentTarget.dataset.fallback === "1") return;
              event.currentTarget.dataset.fallback = "1";
              event.currentTarget.src = FALLBACK_IMG;
            }}
          />
          <span className="home-casual-tag">
            {product.audience} · {product.category}
          </span>
        </Link>

        {product.featured && <em className="home-casual-badge">Featured</em>}

        <button
          type="button"
          className={`icon-btn wish home-casual-wish ${saved ? "on" : ""}`}
          aria-label={saved ? "Remove from wishlist" : "Save to wishlist"}
          onClick={() => toggleWish(product.id)}
        >
          {saved ? "♥" : "♡"}
        </button>

        {gallery.length > 1 && (
          <div className="home-casual-dots" aria-label="Switch photo">
            {gallery.slice(0, 4).map((_, index) => (
              <button
                key={index}
                type="button"
                className={index === shownIdx ? "is-active" : ""}
                aria-label={`Photo ${index + 1}`}
                onClick={(event) => {
                  event.preventDefault();
                  setPhotoIdx(index);
                }}
              />
            ))}
          </div>
        )}

        <button
          type="button"
          className="home-casual-quick"
          onClick={() => onQuickView(product)}
        >
          Quick view
        </button>
      </div>

      <div className="home-casual-body">
        <div className="home-casual-row">
          <Link to={`/product/${product.id}`} className="home-casual-name">
            {product.name}
          </Link>
          <strong className="home-casual-price">{money(product.price)}</strong>
        </div>

        <div className="home-casual-details">
          {colors.length > 0 && (
            <div className="home-casual-swatches" aria-label="Colours">
              {colors.slice(0, 5).map((color) => (
                <span
                  key={color.name}
                  className="home-swatch"
                  title={color.name}
                  style={{ background: color.hex || "#4e4e4e" }}
                />
              ))}
              <small>{colors.map((color) => color.name).join(" · ")}</small>
            </div>
          )}

          {sizes.length > 0 && (
            <div className="home-casual-sizes" aria-label="Available sizes">
              {sizes.slice(0, 6).map((size) => {
                const avail =
                  product.sizeStock && product.sizeStock[size] !== undefined
                    ? Number(product.sizeStock[size]) > 0
                    : Number(product.stock || 0) > 0;
                return (
                  <span key={size} className={avail ? "" : "is-out"}>
                    {size}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function QuickViewModal({ product, onClose }) {
  const { addToCart, wishlist, toggleWish, notify } = useShop();
  const gallery = galleryOf(product);
  const [imageIndex, setImageIndex] = useState(0);
  const [color, setColor] = useState(product.colors?.[0]?.name || "");
  const [size, setSize] = useState(defaultSize(product));
  const saved = wishlist.includes(product.id);
  const activeImg = gallery[Math.min(imageIndex, gallery.length - 1)] || FALLBACK_IMG;
  const sizeAvailable =
    product.sizeStock && size && product.sizeStock[size] !== undefined
      ? Number(product.sizeStock[size]) || 0
      : Number(product.stock || 0);

  function handleAdd() {
    try {
      addToCart(product, { size, color, qty: 1 });
      onClose();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <Modal title={product.name} onClose={onClose}>
      <div className="qv-grid">
        <div className="qv-media">
          <img
            src={activeImg}
            alt={product.name}
            onError={(event) => {
              event.currentTarget.src = FALLBACK_IMG;
            }}
          />
          {gallery.length > 1 && (
            <div className="qv-thumbs">
              {gallery.map((src, index) => (
                <button
                  key={`${src}-${index}`}
                  type="button"
                  className={index === imageIndex ? "is-active" : ""}
                  onClick={() => setImageIndex(index)}
                  aria-label={`Photo ${index + 1}`}
                >
                  <img src={src} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="qv-info">
          <p className="kicker">
            {product.audience} · {product.category}
          </p>
          <p className="qv-price">{money(product.price)}</p>
          {product.description && <p className="qv-desc">{product.description}</p>}

          {Array.isArray(product.colors) && product.colors.length > 0 && (
            <div className="qv-group">
              <span className="qv-label">Colour: <strong>{color || product.colors[0].name}</strong></span>
              <div className="qv-swatches">
                {product.colors.map((entry) => (
                  <button
                    key={entry.name}
                    type="button"
                    className={`qv-swatch${color === entry.name ? " is-active" : ""}`}
                    title={entry.name}
                    onClick={() => setColor(entry.name)}
                  >
                    <i style={{ background: entry.hex || "#4e4e4e" }} />
                    <span>{entry.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(product.sizes) && product.sizes.length > 0 && (
            <div className="qv-group">
              <span className="qv-label">Size</span>
              <div className="qv-sizes">
                {product.sizes.map((entry) => {
                  const stock =
                    product.sizeStock && product.sizeStock[entry] !== undefined
                      ? Number(product.sizeStock[entry]) || 0
                      : Number(product.stock || 0);
                  return (
                    <button
                      key={entry}
                      type="button"
                      className={`chip${size === entry ? " is-active" : ""}`}
                      disabled={stock <= 0}
                      onClick={() => setSize(entry)}
                    >
                      {entry}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {Array.isArray(product.details) && product.details.length > 0 && (
            <ul className="qv-bullets">
              {product.details.slice(0, 4).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}

          <div className="qv-actions">
            <button type="button" className="btn solid" disabled={sizeAvailable <= 0} onClick={handleAdd}>
              {sizeAvailable > 0 ? "Add to bag" : "Out of stock"}
            </button>
            <button
              type="button"
              className={`btn line ${saved ? "is-saved" : ""}`}
              onClick={() => toggleWish(product.id)}
            >
              {saved ? "Saved ♥" : "Save ♡"}
            </button>
            <Link className="qv-full-link" to={`/product/${product.id}`} onClick={onClose}>
              Full details →
            </Link>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function HomeCasualsShowcase({ products, loading, error }) {
  const [filter, setFilter] = useState("all");
  const [quickProduct, setQuickProduct] = useState(null);

  const filterOptions = useMemo(() => {
    const counts = new Map();
    for (const p of products) {
      if (p.category) counts.set(`cat:${p.category}`, { id: `cat:${p.category}`, label: p.category, count: (counts.get(`cat:${p.category}`)?.count || 0) + 1 });
    }
    const audiences = ["Men", "Women", "Children"].filter((aud) => products.some((p) => p.audience === aud));
    const topCats = [...counts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
    return [
      { id: "all", label: "All pieces" },
      ...audiences.map((aud) => ({ id: `aud:${aud}`, label: aud })),
      ...topCats.map((entry) => ({ id: entry.id, label: entry.label })),
    ];
  }, [products]);

  const visible = useMemo(() => {
    let list = products;
    if (filter.startsWith("aud:")) {
      const aud = filter.slice(4);
      list = products.filter((p) => p.audience === aud || p.audience === "Unisex");
    } else if (filter.startsWith("cat:")) {
      const cat = filter.slice(4);
      list = products.filter((p) => p.category === cat);
    }
    return list.slice(0, 8);
  }, [products, filter]);

  return (
    <section className="wrap home-casuals reveal" aria-label="Opening pieces from the export floor">
      <div className="section-head home-casuals-head">
        <div>
          <p className="kicker">01 — Casuals</p>
          <h2>Opening pieces from the export floor</h2>
        </div>
        <Link to="/shop">View all</Link>
      </div>

      {!error && products.length > 0 && filterOptions.length > 1 && (
        <div className="home-casuals-filters" role="tablist" aria-label="Filter opening pieces">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={filter === opt.id}
              className={`chip${filter === opt.id ? " is-active" : ""}`}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {!error && loading && <Loading />}
      {!error && !loading && visible.length === 0 && (
        <p className="muted">No pieces in this filter yet. Try another category or view the full shop.</p>
      )}

      {visible.length > 0 && (
        <div className="product-grid home-casuals-grid">
          {visible.map((product) => (
            <InteractiveCard key={product.id} product={product} onQuickView={setQuickProduct} />
          ))}
        </div>
      )}

      {quickProduct && <QuickViewModal product={quickProduct} onClose={() => setQuickProduct(null)} />}
    </section>
  );
}
