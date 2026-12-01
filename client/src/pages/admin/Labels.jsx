import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { money, prettyDateTime } from "../../format";
import { Empty, Loading, Modal } from "../../components/ui";
import { CATEGORIES, allowedAudiencesForCategory, barcodeSrc, categoryName } from "./inventoryUtils";
import CategoryField from "./CategoryField";
import QuickSizePicker from "./QuickSizePicker";
import { labelOrientation, printAlignmentTest, printQuickLabels, resolveLabelPreset } from "./printLabels";
import { loadPrinterSettings, paperFromJob } from "./printerSettings";
import LabelPaperPicker from "./LabelPaperPicker";
import PrinterSetupHelp from "./PrinterSetupHelp";

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function DraftThumb({ src, label }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span>{label || "QL"}</span>;
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

function LabelFace({ label, shape, turned }) {
  return (
    <article className={`ql-label is-${shape || "wide"}${turned ? " is-turned" : ""}`}>
      <div className="ql-label-face">
      <header>
        <span className="ql-brand-text">STYLEARZ</span>
        <strong>{money(label.price)}</strong>
      </header>
      {label.name ? <p className="ql-label-name">{label.name}</p> : null}
      <p className="ql-label-size">{[label.size, label.barcode].filter(Boolean).join(" · ") || "—"}</p>
      <img className="ql-label-barcode" src={barcodeSrc(label.svg)} alt={`Barcode ${label.barcode}`} />
      </div>
    </article>
  );
}

function emptyEdit(item) {
  return {
    name: item?.name || "",
    price: item ? String(item.price) : "",
    category: item?.category || "",
    size: item?.size || "",
    stock: item ? String(item.stock || 1) : "1",
    note: item?.note || "",
  };
}

export default function Labels() {
  const [items, setItems] = useState(null);
  const [status, setStatus] = useState("draft");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [rangeAnchor, setRangeAnchor] = useState(null);
  const [labels, setLabels] = useState({});
  const [categoryList, setCategoryList] = useState(CATEGORIES);

  async function addCategory(name) {
    const data = await api("/api/inventory/categories", { method: "POST", body: { name } });
    const names = (data.categories || []).map(categoryName).filter(Boolean);
    if (names.length) setCategoryList(names);
    return categoryName(data.category) || name;
  }
  const [presetId, setPresetId] = useState(() => localStorage.getItem("sa-ql-preset-v2") || "t-38x25");
  const [orientation, setOrientation] = useState(() => localStorage.getItem("sa-ql-orient") || "landscape");
  const [topGap, setTopGap] = useState(() => localStorage.getItem("sa-ql-gap") || "2.5");
  const [shopJob, setShopJob] = useState(null);
  const [custom, setCustom] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sa-ql-custom-size") || "null");
      if (saved && saved.w && saved.h) return { w: String(saved.w), h: String(saved.h) };
    } catch {
      /* ignore */
    }
    return { w: "38", h: "25" };
  });
  const [copies, setCopies] = useState("1");
  const [perPiece, setPerPiece] = useState(() => localStorage.getItem("sa-ql-per-piece") !== "0");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [editForm, setEditForm] = useState(emptyEdit());
  const sheetRef = useRef(null);
  const [convertItem, setConvertItem] = useState(null);
  const [convertForm, setConvertForm] = useState({
    name: "",
    category: "Shirt",
    audience: "Unisex",
    color: "",
    stock: "1",
    listed: true,
  });

  const shopPaper = paperFromJob(shopJob);
  const preset = presetId === "shop" && shopPaper ? shopPaper : resolveLabelPreset(presetId, custom);
  const printOrientation = preset.id === "shop" ? "landscape" : orientation;
  const printGap = preset.id === "shop" ? preset.topGap : topGap;
  const orient = labelOrientation(preset, printOrientation);
  useEffect(() => {
    // Shop categories added under Admin → Categories show up here without a code change.
    api("/api/inventory/categories")
      .then((data) => {
        const names = (data.categories || []).map(categoryName).filter(Boolean);
        if (names.length) setCategoryList(names);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    localStorage.setItem("sa-ql-preset-v2", presetId);
  }, [presetId]);
  useEffect(() => {
    localStorage.setItem("sa-ql-custom-size", JSON.stringify(custom));
  }, [custom]);
  useEffect(() => {
    localStorage.setItem("sa-ql-orient", orientation);
  }, [orientation]);
  useEffect(() => {
    localStorage.setItem("sa-ql-per-piece", perPiece ? "1" : "0");
  }, [perPiece]);
  useEffect(() => {
    localStorage.setItem("sa-ql-gap", topGap);
  }, [topGap]);
  useEffect(() => {
    loadPrinterSettings()
      .then((printer) => {
        setShopJob(printer.label);
        setPresetId("shop");
      })
      .catch(() => {});
  }, []);
  const shape = preset.kind === "thermal" ? orient.shape : preset.shape || (preset.h > preset.w ? "tall" : "wide");

  function load() {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (query.trim()) params.set("q", query.trim());
    return api(`/api/labels?${params}`)
      .then((data) => setItems(data.items))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    setItems(null);
    load();
  }, [status]);

  const searchedOnce = useRef(false);
  useEffect(() => {
    // The status effect already loads on mount; only re-query when the search text changes.
    if (!searchedOnce.current) {
      searchedOnce.current = true;
      return undefined;
    }
    const timer = window.setTimeout(() => {
      load();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const order = useMemo(() => items || [], [items]);

  const sheet = useMemo(() => {
    const copiesEach = Math.min(20, Math.max(1, Math.floor(Number(copies)) || 1));
    const rows = [];
    order.forEach((item) => {
      if (!selected.has(item.id)) return;
      const label = labels[item.id];
      if (!label) return;
      const face = {
        ...label,
        name: label.name || item.name || "",
      };
      const pieces = perPiece ? Math.min(200, Math.max(1, Number(item.stock) || 1)) : copiesEach;
      for (let copy = 0; copy < pieces; copy += 1) {
        rows.push({ key: `${item.id}-${copy}`, label: face });
      }
    });
    return rows;
  }, [order, selected, labels, copies, perPiece]);

  useEffect(() => {
    const ids = [...selected].filter((id) => !labels[id]);
    if (!ids.length) return undefined;
    let cancelled = false;
    api("/api/labels/barcodes/batch", { method: "POST", body: { ids } })
      .then((data) => {
        if (cancelled) return;
        setLabels((current) => {
          const next = { ...current };
          data.items.forEach((entry) => {
            next[entry.id] = entry;
          });
          return next;
        });
        if (data.missing.length) {
          setSelected((current) => new Set([...current].filter((id) => !data.missing.includes(id))));
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, labels]);

  function toggle(id, index, event) {
    setSelected((current) => {
      const next = new Set(current);
      if (event?.shiftKey && rangeAnchor != null) {
        const from = Math.min(rangeAnchor, index);
        const to = Math.max(rangeAnchor, index);
        for (let i = from; i <= to; i += 1) next.add(order[i].id);
        return next;
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setRangeAnchor(index);
  }

  function selectRange() {
    if (selected.size < 1) {
      setError("Tap the first item, then Fill range after tapping the last — or Shift-click.");
      return;
    }
    const indexes = order.map((item, index) => (selected.has(item.id) ? index : -1)).filter((i) => i >= 0);
    if (!indexes.length) return;
    const from = Math.min(...indexes);
    const to = Math.max(...indexes);
    setSelected(new Set(order.slice(from, to + 1).map((item) => item.id)));
    setNotice(`Selected ${to - from + 1} labels in range.`);
  }

  function selectToday() {
    const day = todayIso();
    const ids = order.filter((item) => String(item.createdAt || "").slice(0, 10) === day).map((item) => item.id);
    setSelected(new Set(ids));
    setNotice(ids.length ? `Selected ${ids.length} from today.` : "No labels from today in this list.");
  }

  async function removeSelected() {
    if (!selected.size) return;
    if (!window.confirm(`Delete ${selected.size} quick label${selected.size === 1 ? "" : "s"}?`)) return;
    setBusy(true);
    setError("");
    try {
      for (const id of selected) {
        await api(`/api/labels/${id}`, { method: "DELETE" });
      }
      setSelected(new Set());
      setNotice("Deleted.");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function openEdit(item) {
    setEditItem(item);
    setEditForm(emptyEdit(item));
    setError("");
  }

  function openConvert(target) {
    const list = (Array.isArray(target) ? target : [target]).filter((item) => item && item.status === "draft");
    if (!list.length) return;
    const first = list[0];
    setConvertItem(list);
    setConvertForm({
      name: list.length === 1 ? first.name || "" : "",
      category: first.category || "Shirt",
      audience: "Unisex",
      color: "",
      stock: list.length === 1 ? String(first.stock || 1) : "1",
      listed: true,
    });
    setError("");
  }

  const audienceOptions = allowedAudiencesForCategory(convertForm.category);

  useEffect(() => {
    if (!audienceOptions.includes(convertForm.audience)) {
      setConvertForm((current) => ({ ...current, audience: audienceOptions[0] || "Unisex" }));
    }
  }, [convertForm.category, convertForm.audience, audienceOptions]);

  async function saveEdit(event) {
    event.preventDefault();
    if (!editItem) return;
    const amount = Number(editForm.price);
    if (!Number.isFinite(amount) || amount < 0) {
      setError("Enter a valid price.");
      return;
    }
    const size = String(editForm.size || "").trim();
    setBusy(true);
    setError("");
    try {
      const data = await api(`/api/labels/${editItem.id}`, {
        method: "PATCH",
        body: {
          name: editForm.name.trim(),
          price: amount,
          category: editForm.category,
          size,
          stock: Math.max(1, Math.floor(Number(editForm.stock)) || 1),
          note: editForm.note.trim(),
        },
      });
      setLabels((current) => {
        const next = { ...current };
        delete next[editItem.id];
        return next;
      });
      setEditItem(null);
      setNotice(`Updated ${data.item.barcode}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function convertOne(event) {
    event.preventDefault();
    const list = Array.isArray(convertItem) ? convertItem : convertItem ? [convertItem] : [];
    if (!list.length) return;
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/labels/convert", {
        method: "POST",
        body: {
          ids: list.map((entry) => entry.id),
          name: convertForm.name,
          category: convertForm.category,
          keepDraftCategory: list.length > 1,
          audience: convertForm.audience,
          color: convertForm.color,
          stock: Number(convertForm.stock) || 1,
          listed: Boolean(convertForm.listed),
        },
      });
      setConvertItem(null);
      const convertedIds = new Set((result.created || []).map((entry) => entry.draft?.id).filter(Boolean));
      setSelected((current) => new Set([...current].filter((id) => !convertedIds.has(id))));
      if (result.createdCount === 1 && result.created[0]?.item) {
        setNotice(`Converted ${result.created[0].item.name} · barcode ${result.created[0].item.barcode}.`);
      } else {
        const skippedNote = result.skippedCount ? ` (${result.skippedCount} skipped)` : "";
        setNotice(`Converted ${result.createdCount} labels to inventory${skippedNote}.`);
      }
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!items) return error ? <p className="error">{error}</p> : <Loading />;

  const draftCount = items.filter((item) => item.status === "draft").length;
  const selectedDrafts = order.filter((item) => selected.has(item.id) && item.status === "draft");
  const convertList = Array.isArray(convertItem) ? convertItem : convertItem ? [convertItem] : [];
  const convertSingle = convertList.length === 1 ? convertList[0] : null;
  const hasUnnamedInBatch = convertList.length > 1 && convertList.some((entry) => !String(entry.name || "").trim());

  return (
    <div className={`ql-page paper-${preset.kind} preset-${preset.id} shape-${shape}`}>
      <div className="ql-toolbar no-print">
        <div>
          <h2>Quick Labels</h2>
          <p className="muted">Capture on phone, edit details anytime, print a batch, convert one or all selected to inventory.</p>
        </div>
        <div className="ql-toolbar-actions">
          <Link className="btn solid" to="/admin/labels/capture">
            Capture on phone
          </Link>
        </div>
      </div>

      {notice && <p className="notice no-print">{notice}</p>}
      {error && !editItem && !convertItem && <p className="error no-print">{error}</p>}

      {!(items.length === 0 && status === "draft") && (
        <section className="label-print-bar no-print" aria-label="Print settings">
          <div className="label-print-controls">
            <LabelPaperPicker
              presetId={presetId}
              onPresetChange={setPresetId}
              custom={custom}
              onCustomChange={setCustom}
              preset={preset}
              orientation={orientation}
              onOrientationChange={setOrientation}
              topGap={topGap}
              onTopGapChange={setTopGap}
              shopJob={shopJob}
            />
            <label className="inv-check">
              <input type="checkbox" checked={perPiece} onChange={(event) => setPerPiece(event.target.checked)} />
              One label per piece (uses Number of items)
            </label>
            {!perPiece && (
              <label>
                Copies of each label
                <input
                  type="number"
                  min="1"
                  max="20"
                  inputMode="numeric"
                  value={copies}
                  onChange={(event) => setCopies(event.target.value)}
                />
              </label>
            )}
            <div className="label-print-actions">
              <button
                type="button"
                className="btn solid"
                disabled={!sheet.length}
                onClick={() => printQuickLabels(sheetRef.current, preset, `StyleARZ Labels (${sheet.length})`, printOrientation, printGap)}
              >
                Print {sheet.length || selected.size} label{sheet.length === 1 ? "" : "s"}
              </button>
              <button type="button" className="text-link" onClick={() => printAlignmentTest(preset, printOrientation, printGap)}>
                Print alignment test
              </button>
            </div>
          </div>
          <PrinterSetupHelp preset={preset} />
        </section>
      )}

      {items.length === 0 && status === "draft" ? (
        <Empty
          title="No quick labels yet"
          text="Open Capture on your phone, photograph each garment (or tap Skip photo), enter a price (name optional), and save."
          action={
            <Link className="btn solid" to="/admin/labels/capture">
              Start capture
            </Link>
          }
        />
      ) : (
        <div className="ql-layout">
          <section className="ql-list-panel no-print">
            <div className="ql-filters">
              <label>
                Show
                <select
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value);
                    setSelected(new Set());
                  }}
                >
                  <option value="draft">Drafts ({status === "draft" ? items.length : draftCount || "…"})</option>
                  <option value="converted">Converted</option>
                  <option value="">All</option>
                </select>
              </label>
              <label>
                Search
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Name, barcode, size"
                  autoComplete="off"
                />
              </label>
            </div>
            <div className="ql-bulk">
              <button type="button" className="text-link" onClick={() => setSelected(new Set(order.map((item) => item.id)))}>
                Select all
              </button>
              <button type="button" className="text-link" onClick={selectToday}>
                Select today
              </button>
              <button type="button" className="text-link" onClick={selectRange} disabled={selected.size < 2}>
                Fill range
              </button>
              <button type="button" className="text-link" onClick={() => setSelected(new Set())} disabled={!selected.size}>
                Clear
              </button>
            </div>
            <ul className="ql-choices">
              {order.map((item, index) => {
                const on = selected.has(item.id);
                return (
                  <li key={item.id}>
                    <div className={`ql-choice-row ${on ? "on" : ""}`}>
                      <label>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(event) => toggle(item.id, index, event.nativeEvent)}
                        />
                        <span className="inv-thumb" aria-hidden>
                          <DraftThumb src={item.image} label={(item.name || item.barcode || "QL").slice(0, 2)} />
                        </span>
                        <span className="ql-choice-text">
                          <strong>{item.name || item.barcode}</strong>
                          <small className="muted">
                            {[item.name ? item.barcode : null, item.size, prettyDateTime(item.createdAt), item.status === "converted" ? "in inventory" : null]
                              .filter(Boolean)
                              .join(" · ")}
                            {(item.stock || 1) > 1 ? ` · ×${item.stock} pcs` : ""}
                          </small>
                        </span>
                        <span className="ql-choice-price">{money(item.price)}</span>
                      </label>
                      {item.status === "draft" && (
                        <div className="ql-choice-actions">
                          <button type="button" className="text-link" onClick={() => openEdit(item)}>
                            Edit
                          </button>
                          <button type="button" className="text-link" onClick={() => openConvert(item)}>
                            Convert
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="ql-options">
              <button
                type="button"
                className="btn line"
                disabled={!selectedDrafts.length || busy}
                onClick={() => openConvert(selectedDrafts)}
              >
                {selectedDrafts.length > 1
                  ? `Convert selected (${selectedDrafts.length})`
                  : selectedDrafts.length === 1
                    ? "Convert selected (1)"
                    : "Convert selected"}
              </button>
              <button type="button" className="text-link" disabled={!selected.size || busy} onClick={removeSelected}>
                Delete selected
              </button>
            </div>
          </section>

          <section className="ql-preview">
            <div className="section-head no-print">
              <h2>Print preview</h2>
              <p className="muted">
                {preset.label}
                {shape === "tall" ? " · vertical narrow hang-tag paper" : preset.kind === "thermal" ? " · roll sticker" : " · A4 sheet"}
              </p>
            </div>
            {sheet.length === 0 ? (
              <p className="muted no-print">Select labels to preview on real paper size.</p>
            ) : (
              <div className={`ql-paper-stage kind-${preset.kind} shape-${shape}`} aria-label="Paper print preview">
                <div
                  ref={sheetRef}
                  className="ql-sheet"
                  style={{
                    "--ql-cols": preset.cols || 1,
                    "--ql-rows": preset.rows || 1,
                    "--ql-w": preset.w,
                    "--ql-h": preset.h,
                    "--ql-w-mm": `${preset.w}mm`,
                    "--ql-h-mm": `${preset.h}mm`,
                    "--ql-top": `${Math.min(6, Math.max(0, Number(printGap) || 0))}mm`,
                  }}
                  data-kind={preset.kind}
                  data-shape={shape}
                >
                  {sheet.map(({ key, label }) => (
                    <LabelFace key={key} label={label} shape={shape} turned={orient.turned} />
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {editItem && (
        <Modal title={`Edit ${editItem.barcode}`} className="modal-wide" onClose={() => setEditItem(null)}>
          <form className="ql-edit-layout" onSubmit={saveEdit}>
            <div className="ql-edit-media">
              <div className="ql-edit-photo">
                {editItem.image ? <img src={editItem.image} alt={editForm.name || editItem.barcode} /> : <span className="muted">No photo</span>}
              </div>
              <dl className="ql-edit-meta">
                <div>
                  <dt>Barcode</dt>
                  <dd><code>{editItem.barcode}</code></dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{editItem.status === "converted" ? "Converted to inventory" : "Draft"}</dd>
                </div>
                {editItem.createdAt ? (
                  <div>
                    <dt>Added</dt>
                    <dd>{prettyDateTime(editItem.createdAt)}</dd>
                  </div>
                ) : null}
                {editItem.printedAt ? (
                  <div>
                    <dt>Last printed</dt>
                    <dd>{prettyDateTime(editItem.printedAt)}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Summary</dt>
                  <dd>
                    {[
                      editForm.category || "No category",
                      editForm.size ? `Size ${editForm.size}` : "No size",
                      editForm.price !== "" ? money(Number(editForm.price) || 0) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="ql-edit-fields">
              <label>
                Product name <em className="muted">(optional)</em>
                <input
                  maxLength={120}
                  value={editForm.name}
                  onChange={(event) => setEditForm({ ...editForm, name: event.target.value })}
                  placeholder="Skip if you will name it later"
                />
              </label>
              <label>
                Price (৳)
                <input
                  required
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={editForm.price}
                  onChange={(event) => setEditForm({ ...editForm, price: event.target.value })}
                />
              </label>
              <CategoryField
                label="Category"
                value={editForm.category}
                categories={categoryList}
                onAdd={addCategory}
                emptyLabel="No category yet"
                onChange={(category) => setEditForm((current) => ({ ...current, category }))}
              />
              <QuickSizePicker
                value={editForm.size}
                onChange={(size) => setEditForm((current) => ({ ...current, size }))}
                theme="light"
              />
              <label>
                Number of items
                <input
                  type="number"
                  min="1"
                  max="999"
                  inputMode="numeric"
                  value={editForm.stock}
                  onChange={(event) => setEditForm({ ...editForm, stock: event.target.value })}
                />
              </label>
              <label>
                Note <em className="muted">(optional)</em>
                <input
                  maxLength={120}
                  value={editForm.note}
                  onChange={(event) => setEditForm({ ...editForm, note: event.target.value })}
                />
              </label>
              {error && <p className="error">{error}</p>}
              <div className="ql-form-actions">
                <button type="button" className="btn line" onClick={() => setEditItem(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn solid" disabled={busy}>
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {convertList.length > 0 && (
        <Modal
          title={convertSingle ? "Convert to inventory" : `Convert ${convertList.length} labels to inventory`}
          onClose={() => setConvertItem(null)}
        >
          <form className="ql-convert" onSubmit={convertOne}>
            {convertSingle ? (
              <p className="muted">
                One label · barcode <strong>{convertSingle.barcode}</strong> stays the same.
              </p>
            ) : (
              <p className="muted">
                Converting <strong>{convertList.length} labels</strong>. Each keeps its own name, price, size, photo,
                and barcode.
              </p>
            )}
            {(convertSingle || hasUnnamedInBatch) && (
              <label>
                {convertSingle ? "Product name" : "Default name for unnamed labels"}
                <input
                  required={Boolean(convertSingle)}
                  minLength={convertSingle ? 2 : undefined}
                  maxLength={120}
                  value={convertForm.name}
                  onChange={(event) => setConvertForm({ ...convertForm, name: event.target.value })}
                  placeholder={convertSingle ? "Required for inventory" : "Optional — named labels keep their own"}
                />
              </label>
            )}
            <CategoryField
              label="Category"
              value={convertForm.category}
              categories={categoryList}
              onAdd={addCategory}
              required
              onChange={(category) => setConvertForm((current) => ({ ...current, category }))}
            />
            <label>
              Audience
              <select
                value={convertForm.audience}
                onChange={(event) => setConvertForm({ ...convertForm, audience: event.target.value })}
              >
                {audienceOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Colour <em className="muted">(optional)</em>
              <input
                value={convertForm.color}
                onChange={(event) => setConvertForm({ ...convertForm, color: event.target.value })}
                maxLength={40}
              />
            </label>
            {convertSingle ? (
              <label>
                Stock
                <input
                  type="number"
                  min="0"
                  value={convertForm.stock}
                  onChange={(event) => setConvertForm({ ...convertForm, stock: event.target.value })}
                />
              </label>
            ) : (
              <p className="muted">Each label keeps its own number of items as stock.</p>
            )}
            <label className="inv-check">
              <input
                type="checkbox"
                checked={convertForm.listed}
                onChange={(event) => setConvertForm({ ...convertForm, listed: event.target.checked })}
              />
              List on shop immediately
            </label>
            {error && <p className="error">{error}</p>}
            <div className="ql-form-actions">
              <button type="button" className="btn line" onClick={() => setConvertItem(null)}>
                Cancel
              </button>
              <button type="submit" className="btn solid" disabled={busy}>
                {busy ? "Converting…" : "Convert this piece"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
