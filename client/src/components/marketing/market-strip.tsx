import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useReveal } from "./use-reveal";

/**
 * The market cards from the home page design: Balogun, Alaba, Ariaria, Kantin
 * Kwari and Tejuosho. A snapping horizontal strip on phones, one row of five on
 * desktop.
 *
 * Each image was flattened and converted to WebP (424KB for all five), and the
 * labels are real text, so the photos stay decorative (`alt=""`).
 */
export function MarketStrip() {
  const { containerProps, itemProps } = useReveal();
  const markets = [
    {
      name: "Balogun",
      city: "Lagos",
      image: "/markets/balogun.webp",
      wide: true,
    },
    { name: "Alaba", image: "/markets/alaba.webp" },
    { name: "Ariaria", image: "/markets/ariaria.webp" },
    { name: "Kantin Kwari", image: "/markets/kantin-kwari.webp" },
    { name: "Tejuosho", image: "/markets/tejuosho.webp" },
  ];

  return (
    <motion.div
      {...containerProps}
      className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0 lg:gap-6 lg:overflow-visible lg:pb-0"
    >
      {markets.map((market) => (
        <motion.figure
          {...itemProps}
          key={market.name}
          className={cn(
            "relative h-80 shrink-0 snap-start overflow-hidden rounded-2xl bg-brand-forest lg:h-[480px]",
            market.wide
              ? "w-[78%] sm:w-[46%] lg:w-auto lg:flex-[440]"
              : "w-[58%] sm:w-[32%] lg:w-auto lg:flex-[170]",
          )}
        >
          <img
            src={market.image}
            alt=""
            loading="lazy"
            className="absolute inset-0 size-full object-cover"
          />
          {market.wide ? (
            <figcaption className="absolute inset-x-3 bottom-3 rounded-xl bg-card/95 px-4 py-2.5 backdrop-blur-sm">
              <p className="font-heading text-title font-semibold text-mainBlack">
                {market.name}
              </p>
              <p className="text-caption text-softGray">{market.city}</p>
            </figcaption>
          ) : (
            <figcaption className="absolute inset-0 grid place-items-center">
              <span className="-rotate-90 whitespace-nowrap font-heading text-display-lg font-semibold tracking-tight text-white drop-shadow-lg">
                {market.name}
              </span>
            </figcaption>
          )}
        </motion.figure>
      ))}
    </motion.div>
  );
}
