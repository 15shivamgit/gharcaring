import { AlertCircle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/** Inline form feedback (guides/03 §9): red-600 + icon for errors, green-700 for success. */
export function FormMessage({
  id,
  tone,
  children,
  className,
}: {
  id?: string;
  tone: "error" | "success";
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = tone === "error" ? AlertCircle : CheckCircle2;
  return (
    <p
      id={id}
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 text-sm",
        tone === "error" ? "text-red-600" : "text-green-700",
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
