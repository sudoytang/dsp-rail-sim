import { useEffect, useRef, useState } from "react";
import { metersToUnit, unitToMeters } from "../simulation/units";
import type { DistanceUnit } from "../simulation/units";

interface NumberFieldProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number | "any";
  disabled?: boolean;
}

function DraftNumber({ value, min, max, step, disabled, onChange }: Omit<NumberFieldProps, "label">) {
  const ref = useRef<HTMLInputElement>(null);
  const [warning, warn] = useState("");
  useEffect(() => {
    if (ref.current) ref.current.value = String(value);
    warn("");
  }, [value]);
  return <>
    <input ref={ref} type="number" required min={min} max={max} step={step} disabled={disabled}
      defaultValue={value} onInput={() => warn("")}
      onKeyDown={event => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Escape") event.currentTarget.value = String(value);
          event.currentTarget.blur();
        }
      }}
      onBlur={({ currentTarget: input }) => {
        const next = input.valueAsNumber;
        if (input.form && !input.validity.valid) {
          warn(input.validationMessage);
          return;
        }
        input.value = String(value);
        if (!Number.isFinite(next) || (min !== undefined && next < min) || (max !== undefined && next > max)) {
          warn("Restored previous value. Enter a number" + (min != null ? " ≥ " + min : "") + (max != null ? " ≤ " + max : ""));
        } else if (next !== value) onChange(next);
      }} />
    {warning && <small role="alert">{warning}</small>}
  </>;
}

export function NumberField({ label, value, onChange, suffix, min, max, step = 1, disabled }: NumberFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="input-with-unit">
        <DraftNumber {...{ value, min, max, step, disabled, onChange }} />
        {suffix && <span>{suffix}</span>}
      </span>
    </label>
  );
}

export function DistanceField({ label, valueM, onChange }: { label: string; valueM: number; onChange: (value: number) => void }) {
  const [unit, setUnit] = useState<DistanceUnit>("AU");
  return (
    <label className="field">
      <span>{label}</span>
      <span className="input-with-unit distance-input">
        <DraftNumber min={0} step="any" value={Number(metersToUnit(valueM, unit).toPrecision(9))}
          onChange={next => onChange(unitToMeters(next, unit))} />
        <select value={unit} onChange={(event) => setUnit(event.target.value as DistanceUnit)} aria-label={`${label} unit`}>
          <option value="m">m</option>
          <option value="AU">AU</option>
          <option value="ly">ly</option>
        </select>
      </span>
    </label>
  );
}
