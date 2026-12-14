import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { Link } from "react-router";
import { buttonVariants, type ButtonVariants } from "./button-variants";

type ButtonLinkProps = Omit<ComponentProps<typeof Link>, "className"> &
  ButtonVariants & {
    className?: string;
  };

/**
 * A router Link with Button styling. Base UI's Button is for actions and must
 * keep native button semantics, so links use this component instead of its
 * `render` prop.
 */
export function ButtonLink({
  className,
  variant,
  size,
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <Link className={cn(buttonVariants({ variant, size, className }))} {...props}>
      {children}
    </Link>
  );
}
