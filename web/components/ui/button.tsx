import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * Button variants from guides/03 §6.
 * `cta` = orange with dark text (white on orange fails contrast).
 */
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold whitespace-nowrap transition-[filter,background-color,color] select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        cta: "bg-orange-500 text-on-accent hover:brightness-95 active:brightness-90",
        primary: "bg-navy-700 text-on-strong hover:brightness-90",
        outline: "border border-border bg-surface text-navy-700 hover:bg-navy-50",
        ghost: "text-navy-700 hover:bg-navy-50",
        success: "bg-green-700 text-on-strong hover:brightness-95",
        danger: "bg-red-600 text-on-strong hover:brightness-95",
        light: "bg-navy-50 text-navy-700 hover:bg-navy-100",
      },
      size: {
        default: "h-12 px-5 text-base",
        sm: "h-11 px-4 text-sm",
        lg: "h-14 px-6 text-lg",
        icon: "size-12",
      },
      block: {
        true: "w-full",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, block, type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size, block }), className)}
      {...props}
    />
  );
}
