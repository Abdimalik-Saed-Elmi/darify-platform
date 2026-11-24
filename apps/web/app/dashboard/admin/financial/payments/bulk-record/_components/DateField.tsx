"use client";

import { useState } from "react";
import { format, isValid, parse } from "date-fns";
import { CalendarIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type DateFieldProps = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Dark glass style for hero panels */
  variant?: "default" | "dark";
  placeholder?: string;
};

function parseYmd(value: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = parse(value, "yyyy-MM-dd", new Date());
  return isValid(d) ? d : undefined;
}

/** Typeable YYYY-MM-DD input with calendar popover (same pattern as shared date pickers). */
export function DateField({
  value,
  onChange,
  disabled,
  id,
  className,
  variant = "default",
  placeholder = "YYYY-MM-DD",
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const selected = parseYmd(value);
  const isDark = variant === "dark";

  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          const parsed = parseYmd(value);
          if (parsed) onChange(format(parsed, "yyyy-MM-dd"));
        }}
        className={cn(
          "h-9 font-mono text-sm tabular-nums",
          isDark &&
            "border-white/20 bg-white/10 text-white placeholder:text-slate-400 [color-scheme:dark]",
        )}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={disabled}
            className={cn(
              "h-9 w-9 shrink-0",
              isDark &&
                "border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white",
            )}
            aria-label="Open calendar"
          >
            <CalendarIcon className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={(date) => {
              if (date) {
                onChange(format(date, "yyyy-MM-dd"));
                setOpen(false);
              }
            }}
            initialFocus
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
