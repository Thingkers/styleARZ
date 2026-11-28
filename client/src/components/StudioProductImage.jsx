import { useEffect, useRef, useState } from "react";
import { analyzeLoadedImage } from "../lib/studioBackdrop";

const DEFAULT_FALLBACK = "/images/studio-table.jpg";

/**
 * Product image renderer that automatically detects white-background product photos
 * and fills the white background with a soft, blurred studio backdrop harmonized to
 * the clothing's own colour palette. Photos with non-white / already-styled backgrounds
 * render untouched.
 */
export default function StudioProductImage({
  src,
  alt = "",
  fallback = DEFAULT_FALLBACK,
  className = "",
  imgClassName = "",
  fit = "contain",
  loading,
  decoding = "async",
}) {
  const imgRef = useRef(null);
  const [resolvedSrc, setResolvedSrc] = useState(src || fallback);
  const [studio, setStudio] = useState(null);

  useEffect(() => {
    setResolvedSrc(src || fallback);
    setStudio(null);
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

  const isTinted = Boolean(studio?.whiteBg && studio?.palette);
  const backdropStyle = isTinted
    ? {
        "--studio-center": studio.palette.center,
        "--studio-mid": studio.palette.mid,
        "--studio-edge": studio.palette.edge,
        "--studio-glow-a": studio.palette.glowA,
        "--studio-glow-b": studio.palette.glowB,
      }
    : undefined;

  return (
    <span
      className={`studio-img-wrap${isTinted ? " is-studio-tinted" : ""}${className ? ` ${className}` : ""}`}
      style={backdropStyle}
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
    </span>
  );
}
