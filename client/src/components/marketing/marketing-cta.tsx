import { ArrowRight, BadgeCheck, Check } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { trackCta } from "@/lib/marketing";

/**
 * The sign-up band at the end of a marketing page. It carries
 * `id="closing-cta"` so the phone sticky CTA knows to hide when it is visible.
 */
export function MarketingCta({
  title = "Put your market day in order.",
  body = "Bills your customers can pay without an account, and stock you can trust across every shop you own.",
}: {
  title?: string;
  body?: string;
}) {
  return (
    <section id="closing-cta" className="bg-surface-subtle">
      <div className="mx-auto w-full max-w-6xl px-4 py-16 text-center sm:px-6">
        <BadgeCheck className="mx-auto size-8 text-mainGreen" />
        <h2 className="mx-auto mt-4 max-w-xl font-heading text-heading font-semibold tracking-tight text-mainBlack sm:text-display">
          {title}
        </h2>
        <p className="mx-auto mt-3 max-w-md text-body-lg text-softGray">
          {body}
        </p>
        <ButtonLink
          to="/auth/register"
          onClick={() => trackCta("closing")}
          className="mt-6 min-h-11 rounded-full bg-primary px-6 text-primary-foreground hover:bg-primary/90"
        >
          Create your free account
          <ArrowRight className="size-4" />
        </ButtonLink>
        <p className="mt-3 text-micro text-softGray">
          <Check className="mr-1 inline size-3" />
          7 days free · no card · cancel any time
        </p>
      </div>
    </section>
  );
}
