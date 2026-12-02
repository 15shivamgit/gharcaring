import { LogOut } from "lucide-react";
import { signOutAction } from "@/lib/actions/auth";
import { Button, type ButtonProps } from "@/components/ui/button";

/** Sign out (P1-T05). A plain form post: works without JavaScript, ends on the home page. */
export function SignOutButton({
  locale,
  label,
  variant = "outline",
  size,
  block,
  className,
}: {
  locale: string;
  label: string;
} & Pick<ButtonProps, "variant" | "size" | "block" | "className">) {
  return (
    <form action={signOutAction}>
      <input type="hidden" name="locale" value={locale} />
      <Button type="submit" variant={variant} size={size} block={block} className={className}>
        <LogOut aria-hidden="true" />
        {label}
      </Button>
    </form>
  );
}
