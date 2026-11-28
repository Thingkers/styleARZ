import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { isSuperAdmin } from "../../roles";

/**
 * Category picker with a built-in "Add new category" step, so staff never have to leave the form.
 * `categories` is a list of names. `onAdd(name)` saves it and resolves with the stored name.
 */
export default function CategoryField({
  value,
  onChange,
  categories,
  onAdd,
  required = false,
  label = "Category",
  emptyLabel = "Select category",
}) {
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const current = String(value || "").trim();
  const names = (categories || [])
    .map((entry) => (typeof entry === "string" ? entry : entry?.name || ""))
    .map((entry) => String(entry).trim())
    .filter(Boolean);
  const options =
    current && !names.some((entry) => entry.toLowerCase() === current.toLowerCase()) ? [current, ...names] : names;

  function close() {
    setAdding(false);
    setName("");
    setError("");
  }

  async function add() {
    const clean = name.trim();
    if (clean.length < 2) {
      setError("Enter a category name (at least 2 letters).");
      return;
    }
    const existing = options.find((entry) => entry.toLowerCase() === clean.toLowerCase());
    if (existing) {
      onChange(existing);
      close();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await onAdd(clean);
      onChange(created || clean);
      close();
    } catch (err) {
      setError(err.message || "Could not add the category.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cat-field">
      <label>
        {label}
        <select
          value={current}
          required={required}
          onChange={(event) => {
            if (event.target.value === "__new__") {
              setAdding(true);
              return;
            }
            onChange(event.target.value);
          }}
        >
          <option value="">{emptyLabel}</option>
          {options.map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
          {onAdd && <option value="__new__">＋ Add new category…</option>}
        </select>
      </label>
      {adding && (
        <div className="cat-add" role="group" aria-label="Add a category">
          <input
            autoFocus
            value={name}
            maxLength={60}
            placeholder="New category, e.g. Pants"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
              if (event.key === "Escape") close();
            }}
          />
          <button type="button" className="btn solid" disabled={busy} onClick={add}>
            {busy ? "Adding…" : "Add"}
          </button>
          <button type="button" className="btn line" disabled={busy} onClick={close}>
            Cancel
          </button>
          {error && <p className="error cat-add-error">{error}</p>}
          <p className="muted cat-add-note">It will be available in every collection, in Inventory and Quick Labels.</p>
        </div>
      )}
      {isSuperAdmin(user) && (
        <Link to="/admin/categories" className="text-link cat-manage">
          Rename or delete categories
        </Link>
      )}
    </div>
  );
}
