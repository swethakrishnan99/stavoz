import type { Address } from "../types";

const input = "h-11 w-full px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink outline-none focus:border-ink";
const PROVINCES = ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"];

/** An address in parts (name, street, city, province, postal code, country, phone), as carriers want it */
export default function AddressFields({ value, onChange, idPrefix, company = false }: { value: Address; onChange: (a: Address) => void; idPrefix: string; company?: boolean }) {
  const set = (key: keyof Address) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
  const field = (key: keyof Address, label: string, props: Record<string, unknown> = {}, wide = false) => (
    <label className={`flex flex-col gap-1.5 text-sm font-semibold ${wide ? "sm:col-span-2" : ""}`} htmlFor={`${idPrefix}-${key}`}>
      {label}
      <input id={`${idPrefix}-${key}`} value={value[key] ?? ""} onChange={set(key)} className={input} {...props} />
    </label>
  );
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {field("name", "Name", { autoComplete: "name" }, !company)}
      {company && field("company", "Business name (optional)", { autoComplete: "organization" })}
      {field("street1", "Street", { autoComplete: "address-line1" }, true)}
      {field("street2", "Unit or suite (optional)", { autoComplete: "address-line2" }, true)}
      {field("city", "City", { autoComplete: "address-level2" })}
      <label className="flex flex-col gap-1.5 text-sm font-semibold" htmlFor={`${idPrefix}-state`}>
        {value.country === "CA" || !value.country ? "Province" : "State or province"}
        <input id={`${idPrefix}-state`} list={`${idPrefix}-provinces`} value={value.state ?? ""} onChange={set("state")} className={input} autoComplete="address-level1" placeholder="ON" />
        <datalist id={`${idPrefix}-provinces`}>
          {PROVINCES.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </label>
      {field("zip", "Postal code", { autoComplete: "postal-code" })}
      <label className="flex flex-col gap-1.5 text-sm font-semibold" htmlFor={`${idPrefix}-country`}>
        Country
        <select id={`${idPrefix}-country`} value={value.country || "CA"} onChange={set("country")} className={input}>
          <option value="CA">Canada</option>
          <option value="US">United States</option>
        </select>
      </label>
      {field("phone", "Phone", { type: "tel", autoComplete: "tel" }, true)}
    </div>
  );
}
