import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { trackCta } from "@/lib/marketing";

/**
 * A bottom bar on phones only, so the sign-up action stays reachable while the
 * visitor is deep in the page. It appears after the hero and hides once the
 * closing CTA is on screen, so it never covers the real one. The cookie banner
 * sits above it (z-50 vs z-40) until dismissed.
 */
export function MobileCta() {
  const reduce = useReducedMotion();
  const [show, setShow] = useState(false);

  useEffect(() => {
    let pastHero = false;
    let atClosing = false;
    const update = () => setShow(pastHero && !atClosing);

    const closing = document.querySelector("#closing-cta");
    const observer = closing
      ? new IntersectionObserver(
          ([entry]) => {
            atClosing = entry.isIntersecting;
            update();
          },
          { rootMargin: "0px 0px -30% 0px" },
        )
      : null;
    if (closing) observer?.observe(closing);

    const onScroll = () => {
      pastHero = window.scrollY > 480;
      update();
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, []);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={reduce ? false : { y: 80 }}
          animate={{ y: 0 }}
          exit={reduce ? { opacity: 0 } : { y: 80 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border-soft bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden"
        >
          <ButtonLink
            to="/auth/register"
            onClick={() => trackCta("sticky")}
            className="min-h-11 w-full rounded-full bg-primary px-6 text-primary-foreground hover:bg-primary/90"
          >
            Start free for 7 days
            <ArrowRight className="size-4" />
          </ButtonLink>
          <p className="mt-1.5 text-center text-micro text-softGray">
            7 days free · no card needed
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
