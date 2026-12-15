import {
  useReducedMotion,
  type MotionProps,
  type Variants,
} from "framer-motion";

/**
 * Motion shared by the marketing page.
 *
 * Two rules:
 * - Reveals only run once (`whileInView`, `once: true`), so scrolling back up is
 *   calm instead of replaying every animation.
 * - Everything collapses to a plain render when the user prefers reduced
 *   motion. The project already sets `animation-duration: 0.01ms` globally for
 *   CSS, but Framer Motion animates inline styles, so it needs this check.
 */

export const easeOut = [0.22, 1, 0.36, 1] as const;

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 18 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: easeOut },
  },
};

export const staggerChildren: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } },
};

/**
 * Spread onto a parent and its children:
 *
 *   const { containerProps, itemProps } = useReveal();
 *   <motion.ul {...containerProps}>
 *     <motion.li {...itemProps}>
 *
 * Both objects are empty for reduced-motion users, so nothing animates.
 */
export const useReveal = (): {
  containerProps: MotionProps;
  itemProps: MotionProps;
} => {
  const reduce = useReducedMotion();
  if (reduce) return { containerProps: {}, itemProps: {} };

  return {
    containerProps: {
      variants: staggerChildren,
      initial: "hidden",
      whileInView: "show",
      viewport: { once: true, margin: "-80px" },
    },
    itemProps: { variants: fadeUp },
  };
};
