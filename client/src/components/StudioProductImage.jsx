import { useEffect, useRef, useState } from "react";
import { analyzeLoadedImage } from "../lib/studioBackdrop";

const DEFAULT_FALLBACK = "/images/studio-table.jpg";

/**
 * Product image renderer that:
 * 1. Automatically detects white-background product photos and fills the white background
 *    with a soft, blurred studio backdrop harmonized to the clothing's own colour palette.
 * 2. Optionally supports silky 60fps cursor-tracking zoom + spotlight highlight on hover
 *    (desktop/pointer devices only; touch devices stay unaffected).
 */
export default function StudioProductImage({
  src,
  alt = "",
  fallback = DEFAULT_FALLBACK,
  className = "",
  imgClassName = "",
  fit = "contain",
  zoomOnHover = false,
  zoomScale = 1.65,
  loading,
  decoding = "async",
}) {
  const wrapRef = useRef(null);
  const imgRef = useRef(null);
  const [resolvedSrc, setResolvedSrc] = useState(src || fallback);
  const [studio, setStudio] = useState(null);
  const [zooming, setZooming] = useState(false);

  useEffect(() => {
    setResolvedSrc(src || fallback);
    setStudio(null);
    setZooming(false);
  }, [src, fallback]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setStudio(analyzeLoadedImage(el, resolvedSrc));
    }
  }, [resolvedSrc]);

  function handleLoad(event) {
    setStudio(analyzeLoadedImage(event.currentTarget, resolvedSrc));
  }

  function handleError(event) {
    if (event.currentTarget.dataset.fallback === "1") return;
    event.currentTarget.dataset.fallback = "1";
    setResolvedSrc(fallback);
  }

  function handlePointerMove(event) {
    if (!zoomOnHover || event.pointerType === "touch") return;
    const node = wrapRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
    node.style.setProperty("--zoom-x", `${x.toFixed(2)}%`);
    node.style.setProperty("--zoom-y", `${y.toFixed(2)}%`);
    if (!zooming) setZooming(true);
  }

  function handlePointerLeave() {
    if (!zoomOnHover) return;
    setZooming(false);
  }

  const isTinted = Boolean(studio?.whiteBg && studio?.palette);
  const wrapStyle = {
    ...(isTinted
      ? {
          "--studio-center": studio.palette.center,
          "--studio-mid": studio.palette.mid,
          "--studio-edge": studio.palette.edge,
          "--studio-glow-a": studio.palette.glowA,
          "--studio-glow-b": studio.palette.glowB,
        }
      : {}),
    ...(zoomOnHover ? { "--zoom-scale": String(zoomScale) } : {}),
  };

  return (
    <span
      ref={wrapRef}
      className={`studio-img-wrap${isTinted ? " is-studio-tinted" : ""}${zoomOnHover ? " is-zoomable" : ""}${
        zooming ? " is-zooming" : ""
      }${className ? ` ${className}` : ""}`}
      style={Object.keys(wrapStyle).length ? wrapStyle : undefined}
      onPointerMove={zoomOnHover ? handlePointerMove : undefined}
      onPointerLeave={zoomOnHover ? handlePointerLeave : undefined}
    >
      {isTinted && (
        <img
          src={resolvedSrc}
          alt=""
          aria-hidden="true"
          className="studio-img-blur"
          decoding="async"
        />
      )}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        className={`studio-img-fg${fit === "cover" ? " is-cover" : ""}${imgClassName ? ` ${imgClassName}` : ""}`}
        loading={loading}
        decoding={decoding}
        onLoad={handleLoad}
        onError={handleError}
      />
      {zoomOnHover && <span className="studio-img-spotlight" aria-hidden="true" />}
    </span>
  );
}
