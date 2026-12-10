import type { ProductVariantAxis } from "@/types";

export type VariantAxisDraft = {
  name: string;
  valuesText: string;
};

export const parseAxisDrafts = (
  drafts: VariantAxisDraft[],
): ProductVariantAxis[] =>
  drafts
    .map((draft) => ({
      name: draft.name.trim(),
      values: Array.from(
        new Set(
          draft.valuesText
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ),
    }))
    .filter((axis) => axis.name.length > 0 && axis.values.length > 0);

export const buildVariantCombinations = (axes: ProductVariantAxis[]) => {
  let combinations: Array<Record<string, string>> = [{}];
  for (const axis of axes) {
    combinations = combinations.flatMap((combination) =>
      axis.values.map((value) => ({ ...combination, [axis.name]: value })),
    );
  }
  return combinations.map((options) => ({
    key: axes.map((axis) => `${axis.name}:${options[axis.name]}`).join("|"),
    options,
  }));
};
