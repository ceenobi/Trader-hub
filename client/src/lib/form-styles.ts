/**
 * Shared class string for native inputs and selects on dashboard screens.
 * Keeps height, border, radius, and focus treatment identical everywhere while
 * staying compatible with `<label>` wrappers.
 */
export const FIELD_CLASSES =
  "h-11 w-full rounded-xl border border-border-soft bg-white px-3 text-sm text-mainBlack outline-none transition-colors placeholder:text-softGray focus-visible:border-mainGreen focus-visible:ring-2 focus-visible:ring-mainGreen/30 disabled:cursor-not-allowed disabled:opacity-60";
