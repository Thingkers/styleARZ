import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { money } from "../format";

const SLIDE_MS = 2800;
const FALLBACK_IMG = "/images/studio-table.jpg";

/**
 * Automatic sliding circular preview of online New Arrivals placed right above
 * the "In store now" panel in the hero, with manual Prev/Next controls.
 */
export default function HeroNewArrivalsStrip({ products = [] }) {
  const list = products.slice(0, 12);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState("enter");
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (list.length < 2 || paused) return undefined;
    let exitTimer;
    const timer = window.setInterval(() => {
      setPhase("exit");
      exitTimer = window.setTimeout(() => {
        setIndex((current) => (current + 1) % list.length);
        setPhase("enter");
      }, 340);
    }, SLIDE_MS);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(exitTimer);
    };
  }, [list.length, paused]);

  if (!list.length) return null;

  function step(delta) {
    if (list.length < 2) return;
    setPhase("enter");
    setIndex((current) => (current + delta + list.length) % list.length);
  }

  const current = list[Math.min(index, list.length - 1)];
  const src =
    (Array.isArray(current.images) && current.images[0]) || current.image || FALLBACK_IMG;

  return (
    <div
      className="hero-arrivals-strip"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="hero-arrivals-top">
        <p className="hero-winter-kicker">New Arrivals · Shop Online</p>
        {list.length > 1 && (
          <div className="hero-arrivals-controls">
            <div className="hero-arrivals-dots" aria-hidden="true">
              {list.slice(0, 8).map((item, dotIndex) => (
                <span key={item.id} className={dotIndex === index % Math.min(list.length, 8) ? "is-active" : ""} />
              ))}
            </div>
            <button
              type="button"
              className="hero-arrivals-nav"
              aria-label="Previous new arrival"
              onClick={() => step(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              className="hero-arrivals-nav"
              aria-label="Next new arrival"
              onClick={() => step(1)}
            >
              ›
            </button>
          </div>
        )}
      </div>

      <div className="hero-arrivals-stage">
        <Link
          key={`${current.id}-${phase}`}
          to={`/product/${current.id}`}
          className={`hero-arrivals-slide is-${phase}`}
          aria-label={`New arrival: ${current.name} ${money(current.price)}`}
        >
          <div className="hero-arrivals-circle-wrap">
            <span className="hero-arrivals-price">{money(current.price)}</span>
            <div className="hero-arrivals-circle">
              <img
                src={src}
                alt={current.name}
                loading="eager"
                decoding="async"
                onError={(event) => {
                  if (event.currentTarget.dataset.fallback === "1") return;
                  event.currentTarget.dataset.fallback = "1";
                  event.currentTarget.src = FALLBACK_IMG;
                }}
              />
            </div>
          </div>
          <div className="hero-arrivals-meta">
            <strong>{current.name}</strong>
            <span>
              {current.audience} · {current.category}
            </span>
          </div>
        </Link>
      </div>
    </div>
  );
}
