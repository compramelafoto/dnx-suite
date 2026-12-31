"use client";

import { photographerNewsConsentLabel } from "@/lib/email-marketing/photographer-news-consent";
import { cn } from "@/lib/utils";

type Props = {
  photographerName: string | null | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
};

/** Casilla opcional y SIN marcar de entrada: permiso para novedades de este fotógrafo. */
export default function PhotographerNewsConsentCheckbox({
  photographerName,
  checked,
  onChange,
  disabled = false,
  className,
}: Props) {
  return (
    <label className={cn("flex items-start gap-2.5 cursor-pointer", className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#d1d5db] text-[#c27b3d] focus:ring-2 focus:ring-[#c27b3d]"
      />
      <span className="text-sm leading-snug text-[#6b7280]">
        {photographerNewsConsentLabel(photographerName)}{" "}
        <span className="text-[#9ca3af]">(opcional)</span>
      </span>
    </label>
  );
}
