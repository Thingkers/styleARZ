import { QUICK_SIZE_GROUPS } from "./inventoryUtils";

/**
 * Grouped quick-pick size selector (Standard, Waist/Numeric, Kids by age)
 * with an always-open Custom size text input so staff can pick or type any size immediately.
 */
export default function QuickSizePicker({ value = "", onChange, theme = "light" }) {
  const current = String(value || "").trim();

  function pick(chip) {
    onChange(current === chip ? "" : chip);
  }

  return (
    <div className={`ql-size-picker is-${theme}`}>
      <div className="ql-size-picker-head">
        <span>Size</span>
        {current ? (
          <button type="button" className="ql-size-clear" onClick={() => onChange("")}>
            {current} ×
          </button>
        ) : null}
      </div>

      {QUICK_SIZE_GROUPS.map((group) => (
        <div key={group.id} className="ql-size-group">
          <p className="ql-size-group-label">{group.label}</p>
          <div className={`ql-sizes${theme === "light" ? " light" : ""}`} role="group" aria-label={group.label}>
            {group.sizes.map((chip) => (
              <button
                key={chip}
                type="button"
                className={current.toLowerCase() === chip.toLowerCase() ? "on" : ""}
                onClick={() => pick(chip)}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      ))}

      <label className="ql-size-custom">
        <span>Custom size</span>
        <input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Type a size"
          maxLength={20}
        />
      </label>
    </div>
  );
}
