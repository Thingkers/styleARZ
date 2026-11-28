import { useEffect, useRef, useState } from "react";
import { analyzeLoadedImage } from "../lib/studioBackdrop";

const DEFAULT_FALLBACK = "/images/studio-table.jpg";
// Click-zoom levels (1 = normal). Each "+" press goes one level deeper.
const ZOOM_LEVELS = [1, 1.8, 2.8, 4];

/**
 * Product image renderer that:
 * 1. Automatically detects white-background product photos and fills the white background
 *    with a soft, blurred studio backdrop harmonized to the clothing's own colour palette.
 * 2. Optionally supports cursor-tracking hover zoom + spotlight (desktop pointers).
 * 3. Shows "+" / "−" buttons: "+" zooms in level by level, "−" appears once zoomed
 *    and zooms back out. While zoomed, moving the cursor (or finger) pans the image.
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
  zoomControls = true,
  clickZoom = false,
  loading,
  decoding = "async",
}) {
  const wrapRef = useRef(null);
  const imgRef = useRef(null);
  const [resolvedSrc, setResolvedSrc] = useState(src || fallback);
  const [studio, setStudio] = useState(null);
  const [hovering, setHovering] = useState(false);
  const [level, setLevel] = useState(0); // index into ZOOM_LEVELS

  const zoomable = Boolean(zoomOnHover);
  const locked = level > 0;

  useEffect(() => {
    setResolvedSrc(src || fallback);
    setStudio(null);
    setHovering(false);
    setLevel(0);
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

  function setOrigin(event) {
    const node = wrapRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
    node.style.setProperty("--zoom-x", `${x.toFixed(2)}%`);
    node.style.setProperty("--zoom-y", `${y.toFixed(2)}%`);
  }

  function handlePointerMove(event) {
    if (!zoomable) return;
    // Touch only pans once the user has zoomed with the buttons.
    if (event.pointerType === "touch" && !locked) return;
    setOrigin(event);
    if (event.pointerType !== "touch" && !hovering) setHovering(true);
  }

  function handlePointerLeave(event) {
    setHovering(false);
    // Mouse out resets any click-zoom back to normal (touch keeps its zoom until "−").
    if (event?.pointerType && event.pointerType !== "touch") setLevel(0);
  }

  function handleClickZoom(event) {
    if (!clickZoom) return;
    if (event.target?.closest?.(".studio-zoom-controls")) return;
    setLevel((current) => Math.min(ZOOM_LEVELS.length - 1, current + 1));
  }

  function stop(event) {
    event.preventDefault();
    event.stopPropagation();
  }

  function zoomIn(event) {
    stop(event);
    setLevel((current) => Math.min(ZOOM_LEVELS.length - 1, current + 1));
  }

  function zoomOut(event) {
    stop(event);
    setLevel((current) => Math.max(0, current - 1));
  }

  function resetZoom(event) {
    stop(event);
    setLevel(0);
  }

  function onKeyActivate(handler) {
    return (event) => {
      if (event.key === "Enter" || event.key === " ") handler(event);
    };
  }

  const isTinted = Boolean(studio?.whiteBg && studio?.palette);
  // Click-zoom mode builds on the hover zoom: each click goes deeper than the hover level.
  const levelScales = clickZoom
    ? [zoomScale, zoomScale * 1.5, zoomScale * 2.1, zoomScale * 2.8].map((value) => Math.min(value, 5.5))
    : ZOOM_LEVELS;
  const activeScale = locked ? levelScales[level] : hovering ? zoomScale : 1;
  const isZooming = zoomable && (locked || hovering);
  const showControls = zoomable && zoomControls;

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
    ...(zoomable ? { "--zoom-scale": String(activeScale) } : {}),
  };

  return (
    <span
      ref={wrapRef}
      className={`studio-img-wrap${isTinted ? " is-studio-tinted" : ""}${zoomable ? " is-zoomable" : ""}${
        isZooming ? " is-zooming" : ""
      }${locked ? " is-locked" : ""}${clickZoom ? " is-click-zoom" : ""}${className ? ` ${className}` : ""}`}
      style={Object.keys(wrapStyle).length ? wrapStyle : undefined}
      onPointerMove={zoomable ? handlePointerMove : undefined}
      onPointerLeave={zoomable ? handlePointerLeave : undefined}
      onClick={zoomable && clickZoom ? handleClickZoom : undefined}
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
        draggable={false}
      />
      {zoomable && <span className="studio-img-spotlight" aria-hidden="true" />}
      {showControls && (
        <span className="studio-zoom-controls" onClick={stop} onPointerDown={(event) => event.stopPropagation()}>
          {locked && (
            <span
              role="button"
              tabIndex={0}
              className="studio-zoom-btn studio-zoom-level"
              aria-label="Reset zoom"
              title="Reset zoom"
              onClick={resetZoom}
              onKeyDown={onKeyActivate(resetZoom)}
            >
              {levelScales[level].toFixed(1).replace(/\.0$/, "")}×
            </span>
          )}
          {locked && (
            <span
              role="button"
              tabIndex={0}
              className="studio-zoom-btn"
              aria-label="Zoom out"
              title="Zoom out"
              onClick={zoomOut}
              onKeyDown={onKeyActivate(zoomOut)}
            >
              −
            </span>
          )}
          <span
            role="button"
            tabIndex={0}
            className={`studio-zoom-btn${level >= ZOOM_LEVELS.length - 1 ? " is-disabled" : ""}`}
            aria-label="Zoom in"
            aria-disabled={level >= ZOOM_LEVELS.length - 1}
            title="Zoom in"
            onClick={zoomIn}
            onKeyDown={onKeyActivate(zoomIn)}
          >
            +
          </span>
        </span>
      )}
    </span>
  );
}
