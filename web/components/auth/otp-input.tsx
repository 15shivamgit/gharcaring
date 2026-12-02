"use client";

import { forwardRef, useState } from "react";
import { cn } from "@/lib/utils/cn";

type OtpInputProps = {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  label: string;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
};

/**
 * One real <input> drawn as boxes. A single input keeps SMS autofill
 * (`autocomplete="one-time-code"`), paste and screen readers working (guides/03 §9).
 */
export const OtpInput = forwardRef<HTMLInputElement, OtpInputProps>(function OtpInput(
  { value, onChange, onComplete, length = 6, label, invalid, disabled, describedBy },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, length - 1);

  return (
    <div className="relative">
      <input
        ref={ref}
        name="otp"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        enterKeyHint="done"
        pattern="[0-9]*"
        maxLength={length}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        autoFocus
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, "").slice(0, length);
          onChange(next);
          if (next.length === length) onComplete?.(next);
        }}
        // Transparent but on top of the boxes, so taps and long-press paste hit the real input.
        className="absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-0 outline-none selection:bg-transparent"
      />
      <div aria-hidden="true" className="grid grid-cols-6 gap-2">
        {Array.from({ length }, (_, i) => {
          const isActive = focused && i === active;
          return (
            <div
              key={i}
              className={cn(
                "grid h-14 place-items-center rounded-[10px] border-2 bg-surface text-2xl font-semibold text-ink transition-colors",
                invalid ? "border-red-600" : isActive ? "border-navy-700 ring-2 ring-navy-100" : "border-border",
                disabled && "opacity-60",
              )}
            >
              {value[i] ?? (isActive ? <span className="h-6 w-0.5 animate-pulse bg-navy-700" /> : "")}
            </div>
          );
        })}
      </div>
    </div>
  );
});
