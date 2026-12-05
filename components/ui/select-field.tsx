import type { SelectHTMLAttributes } from "react";

type Option = { value: string; label: string };

export function SelectField({
  label,
  name,
  options,
  error,
  id,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; name: string; options: Option[]; error?: string }) {
  const selectId = id ?? name;
  return (
    <div className="space-y-1.5">
      <label htmlFor={selectId} className="block text-sm font-medium text-navy-800">
        {label}
      </label>
      <select
        id={selectId}
        name={name}
        aria-invalid={error ? true : undefined}
        className={`block w-full rounded-lg border bg-white px-3 py-2.5 text-[15px] text-navy-900 shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 ${
          error ? "border-red-400" : "border-navy-200"
        }`}
        {...props}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
