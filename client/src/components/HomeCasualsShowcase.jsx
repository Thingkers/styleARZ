import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { money } from "../format";
import { defaultSize } from "../commerce";
import { useShop } from "../context/ShopContext";
import { Loading, Modal } from "./ui";

const FALLBACK_IMG = "/images/studio-table.jpg";
const SLIDER_PER_PAGE = 4;
const GRID_PER_PAGE = 8;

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

  const shownIdx = hovered && photoIdx === 0 && gallery.length > 1 ? 1 : Math.min(photoIdx, gallery.length - 1);
  const src = gallery[shownIdx] || FALLBACK_IMG;
  const colors = Array.isArray(product.colors) ? product.colors : [];
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];

  return (
    <article
      className="home-casual-card"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setPhotoIdx(0);
      }}
    >
      <div className="home-casual-stage">
        {product.featured && <em className="home-casual-badge">Featured</em>}

        <button
          type="button"
          className={`icon-btn wish home-casual-wish ${saved ? "on" : ""}`}
          aria-label={saved ? "Remove from wishlist" : "Save to wishlist"}
          onClick={() => toggleWish(product.id)}
        >
          {saved ? "♥" : "♡"}
        </button>

        {/* Circular frame masks unpolished backgrounds; clicking opens the full uncropped image in Quick View. */}
        <button
          type="button"
          className="home-casual-circle"
          onClick={() => onQuickView(product)}
          aria-label={`Quick view ${product.name}`}
        >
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
          <span className="home-casual-circle-hint">Quick view</span>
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
                  event.stopPropagation();
                  setPhotoIdx(index);
                }}
              />
            ))}
          </div>
        )}
      </div>

      <div className="home-casual-body">
        <span className="home-casual-kicker">
          {product.audience} · {product.category}
        </span>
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

        <button type="button" className="home-casual-qv-btn" onClick={() => onQuickView(product)}>
          Quick view & full photo
        </button>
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
          <div className="qv-full-frame">
            <img
              src={activeImg}
              alt={product.name}
              onError={(event) => {
                event.currentTarget.src = FALLBACK_IMG;
              }}
            />
          </div>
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
              <span className="qv-label">
                Colour: <strong>{color || product.colors[0].name}</strong>
              </span>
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
              Full product page →
            </Link>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Compact page number list with ellipses for long catalogs (e.g. 1 … 4 5 6 … 12). */
function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1]);
  const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push("…");
    out.push(sorted[i]);
  }
  return out;
}

export default function HomeCasualsShowcase({ products, loading, error }) {
  const [filter, setFilter] = useState("all");
  const [mode, setMode] = useState("slider"); // "slider" | "grid"
  const [page, setPage] = useState(1);
  const [quickProduct, setQuickProduct] = useState(null);
  const trackRef = useRef(null);

  const filterOptions = useMemo(() => {
    const counts = new Map();
    for (const p of products) {
      if (p.category) {
        const prev = counts.get(p.category) || 0;
        counts.set(p.category, prev + 1);
      }
    }
    const audiences = ["Men", "Women", "Children"].filter((aud) => products.some((p) => p.audience === aud));
    const topCats = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([cat]) => cat);
    return [
      { id: "all", label: "All products" },
      ...audiences.map((aud) => ({ id: `aud:${aud}`, label: aud })),
      ...topCats.map((cat) => ({ id: `cat:${cat}`, label: cat })),
    ];
  }, [products]);

  const filtered = useMemo(() => {
    if (filter.startsWith("aud:")) {
      const aud = filter.slice(4);
      return products.filter((p) => p.audience === aud || p.audience === "Unisex");
    }
    if (filter.startsWith("cat:")) {
      const cat = filter.slice(4);
      return products.filter((p) => p.category === cat);
    }
    return products;
  }, [products, filter]);

  const perPage = mode === "slider" ? SLIDER_PER_PAGE : GRID_PER_PAGE;
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
    if (trackRef.current) trackRef.current.scrollTo({ left: 0, behavior: "smooth" });
  }, [filter, mode]);

  const gridItems = useMemo(() => {
    const start = (safePage - 1) * GRID_PER_PAGE;
    return filtered.slice(start, start + GRID_PER_PAGE);
  }, [filtered, safePage]);

  function goToPage(nextPage) {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setPage(clamped);
    if (mode === "slider" && trackRef.current) {
      const track = trackRef.current;
      const targetLeft = (clamped - 1) * track.clientWidth;
      track.scrollTo({ left: targetLeft, behavior: "smooth" });
    }
  }

  function handleTrackScroll() {
    const track = trackRef.current;
    if (!track || !track.clientWidth) return;
    const index = Math.round(track.scrollLeft / track.clientWidth) + 1;
    const clamped = Math.max(1, Math.min(totalPages, index));
    if (clamped !== page) setPage(clamped);
  }

  return (
    <section className="wrap home-casuals reveal" aria-label="Shop the Latest Collection">
      <div className="section-head home-casuals-head">
        <div>
          <p className="kicker">New Arrivals · Shop Online</p>
          <h2>Shop the Latest Collection</h2>
          <p className="home-casuals-sub">
            Ready-to-ship styles from StyleARZ — tap any circle for the full image and quick add.
          </p>
        </div>
        <div className="home-casuals-head-actions">
          <div className="home-view-switch" role="group" aria-label="Layout">
            <button
              type="button"
              className={mode === "slider" ? "is-active" : ""}
              onClick={() => setMode("slider")}
            >
              Slider
            </button>
            <button
              type="button"
              className={mode === "grid" ? "is-active" : ""}
              onClick={() => setMode("grid")}
            >
              Grid
            </button>
          </div>
          <Link to="/shop">Shop all ({products.length})</Link>
        </div>
      </div>

      {!error && products.length > 0 && filterOptions.length > 1 && (
        <div className="home-casuals-bar">
          <div className="home-casuals-filters" role="tablist" aria-label="Filter collection">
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

          {totalPages > 1 && (
            <div className="home-slider-arrows" aria-label="Slide products">
              <button
                type="button"
                className="home-arrow-btn"
                disabled={safePage <= 1}
                onClick={() => goToPage(safePage - 1)}
                aria-label="Previous page"
              >
                ‹
              </button>
              <span className="home-page-readout">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                className="home-arrow-btn"
                disabled={safePage >= totalPages}
                onClick={() => goToPage(safePage + 1)}
                aria-label="Next page"
              >
                ›
              </button>
            </div>
          )}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {!error && loading && <Loading />}
      {!error && !loading && filtered.length === 0 && (
        <p className="muted">No products in this filter yet. Try another category or browse the full shop.</p>
      )}

      {filtered.length > 0 && mode === "slider" && (
        <div
          ref={trackRef}
          className="home-casuals-slider"
          onScroll={handleTrackScroll}
          aria-label="Product slider"
        >
          {filtered.map((product) => (
            <div key={product.id} className="home-casuals-slide">
              <InteractiveCard product={product} onQuickView={setQuickProduct} />
            </div>
          ))}
        </div>
      )}

      {filtered.length > 0 && mode === "grid" && (
        <div className="product-grid home-casuals-grid">
          {gridItems.map((product) => (
            <InteractiveCard key={product.id} product={product} onQuickView={setQuickProduct} />
          ))}
        </div>
      )}

      {!error && !loading && totalPages > 1 && (
        <nav className="home-pagination" aria-label="Collection pages">
          <button
            type="button"
            className="home-page-btn"
            disabled={safePage <= 1}
            onClick={() => goToPage(safePage - 1)}
          >
            ← Prev
          </button>
          <div className="home-page-numbers">
            {pageNumbers(safePage, totalPages).map((entry, idx) =>
              entry === "…" ? (
                <span key={`gap-${idx}`} className="home-page-gap">
                  …
                </span>
              ) : (
                <button
                  key={entry}
                  type="button"
                  className={`home-page-num${entry === safePage ? " is-active" : ""}`}
                  aria-current={entry === safePage ? "page" : undefined}
                  onClick={() => goToPage(entry)}
                >
                  {entry}
                </button>
              )
            )}
          </div>
          <button
            type="button"
            className="home-page-btn"
            disabled={safePage >= totalPages}
            onClick={() => goToPage(safePage + 1)}
          >
            Next →
          </button>
          <span className="home-page-meta">
            Page {safePage} of {totalPages} · {filtered.length} products
          </span>
        </nav>
      )}

      {quickProduct && <QuickViewModal product={quickProduct} onClose={() => setQuickProduct(null)} />}
    </section>
  );
}
