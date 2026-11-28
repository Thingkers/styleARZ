import { useEffect } from "react";

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = !title
      ? "StyleARZ — your personal fashion statement"
      : title.toLowerCase() === "stylearz"
        ? title
        : `${title} · StyleARZ`;
  }, [title]);
}
