import { useEffect, useState, type ChangeEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ImagePlus,
  Minus,
  Package,
  Plus,
  Store,
  Tag,
  Warehouse,
  X,
} from "lucide-react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import ActionBtn from "@/components/ui/actionBtn";
import { FormBox } from "@/components/ui/formbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useUpdateProduct } from "@/features/products/api";
import {
  buildVariantCombinations,
  parseAxisDrafts,
  type VariantAxisDraft,
} from "@/features/products/variants";
import { api } from "@/lib/api";
import { track } from "@/lib/analytics";
import { STORE_CATEGORY_OPTIONS } from "@/lib/constants";
import { formatKobo, queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import {
  createProductSchema,
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_PRICE_BREAKS,
  MAX_PRODUCT_VARIANTS,
  MAX_VARIANT_AXES,
  PRODUCT_SELLING_UNITS,
  variantPayloadSchema,
} from "@/lib/validations";
import type {
  CreateProductRequest,
  CreateProductResponse,
  ProductImage,
  ProductDetail,
  ProductVariant,
  ProductUploadResponse,
  StoreListResponse,
  UpdateProductRequest,
} from "@/types";
import { z } from "zod";

const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024;

type VariantDraft = {
  key: string;
  options: Record<string, string>;
  sku: string;
  retailPrice: string;
  semiWholesalePrice: string;
  bulkImporterPrice: string;
  costPrice: string;
  priceBreaks: Array<{ minimumQuantity: string; unitPrice: string }>;
  stock: Record<string, string>;
  damaged: Record<string, string>;
  bins: Record<string, string>;
  images: ProductImage[];
};

const toKobo = (value: number | string) => Math.round(Number(value) * 100);

const toVariantDraft = (variant: ProductVariant): VariantDraft => ({
  key: variant.key,
  options: variant.options,
  sku: variant.sku ?? "",
  retailPrice: String(variant.prices.retailPriceKobo / 100),
  semiWholesalePrice: variant.prices.semiWholesalePriceKobo
    ? String(variant.prices.semiWholesalePriceKobo / 100)
    : "",
  bulkImporterPrice: variant.prices.bulkImporterPriceKobo
    ? String(variant.prices.bulkImporterPriceKobo / 100)
    : "",
  costPrice:
    variant.costPriceKobo !== undefined
      ? String(variant.costPriceKobo / 100)
      : "",
  priceBreaks: variant.priceBreaks.map((priceBreak) => ({
    minimumQuantity: String(priceBreak.minimumQuantity),
    unitPrice: String(priceBreak.unitPriceKobo / 100),
  })),
  stock: Object.fromEntries(
    variant.stockByLocation.map((stock) => [
      stock.storeId,
      String(stock.quantity),
    ]),
  ),
  damaged: Object.fromEntries(
    variant.stockByLocation.map((stock) => [
      stock.storeId,
      String(stock.damagedQuantity ?? 0),
    ]),
  ),
  bins: Object.fromEntries(
    variant.stockByLocation
      .filter((stock) => stock.binLocation)
      .map((stock) => [stock.storeId, stock.binLocation ?? ""]),
  ),
  images: variant.images,
});
const productFormSchema = createProductSchema
  .omit({ stockByLocation: true })
  .extend({
    // Variants carry their own prices, so the flat retail price is only
    // required when the product has no variants (checked in onSubmit).
    // NaN comes from an emptied number input; the non-variant branch
    // re-validates it with the full request schema.
    retailPrice: z
      .union([createProductSchema.shape.retailPrice, z.nan()])
      .optional(),
  });
type ProductFormInput = z.input<typeof productFormSchema>;
type ProductFormData = z.output<typeof productFormSchema>;

const sellingUnitOptions = PRODUCT_SELLING_UNITS.map((unit) => ({
  id: unit,
  name: unit.charAt(0).toUpperCase() + unit.slice(1),
}));

const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read the selected product photo."));
    };
    reader.onerror = () =>
      reject(new Error("Could not read the selected product photo."));
    reader.readAsDataURL(file);
  });

const uploadProductImages = async (files: File[]) => {
  if (files.length === 0) return [];

  const response = await api.post<ProductUploadResponse["body"]>("/upload", {
    draftId: crypto.randomUUID(),
    files: await Promise.all(files.map(fileToDataUrl)),
  });

  return response.body;
};

type SaveAction = "save" | "saveAndAddAnother";

type ProductFormProps = {
  mode: "dashboard" | "onboarding";
  onComplete: () => void;
  onCancel?: () => void;
  product?: ProductDetail;
};

function StockLocationSkeleton() {
  return (
    <div aria-hidden="true" className="divide-y">
      {Array.from({ length: 2 }, (_, index) => (
        <div className="flex min-h-16 items-center gap-3 py-3" key={index}>
          <Skeleton className="size-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-32 max-w-full" />
            <Skeleton className="h-3 w-24 max-w-full" />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Skeleton className="h-12 w-36 rounded-xl" />
            <Skeleton className="h-12 w-16 rounded-xl" />
          </div>
        </div>
      ))}
      <div className="py-3">
        <Skeleton className="h-11 rounded-xl" />
      </div>
    </div>
  );
}

export default function ProductForm({
  mode,
  onComplete,
  onCancel,
  product,
}: ProductFormProps) {
  const isEditing = product !== undefined;
  // Existing products keep their category even when it predates the shared
  // list, so editing never silently drops or changes it.
  const categoryOptions: Array<{ id: string; name: string }> =
    product &&
    !STORE_CATEGORY_OPTIONS.some((option) => option.id === product.category)
      ? [
          { id: product.category, name: product.category },
          ...STORE_CATEGORY_OPTIONS,
        ]
      : STORE_CATEGORY_OPTIONS;
  const [stockQuantities, setStockQuantities] = useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      product?.stockByLocation.map((stock) => [
        stock.storeId,
        String(stock.quantity),
      ]) ?? [],
    ),
  );
  const [damagedQuantities, setDamagedQuantities] = useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      product?.stockByLocation.map((stock) => [
        stock.storeId,
        String(stock.damagedQuantity ?? 0),
      ]) ?? [],
    ),
  );
  const [binLocations, setBinLocations] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        product?.stockByLocation
          .filter((stock) => stock.binLocation)
          .map((stock) => [stock.storeId, stock.binLocation ?? ""]) ?? [],
      ),
  );
  const [reorderPoints, setReorderPoints] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        product?.reorderPoints?.map((point) => [
          point.storeId,
          String(point.value),
        ]) ?? [],
      ),
  );
  const [existingImages, setExistingImages] = useState<ProductImage[]>(
    product?.images ?? [],
  );
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [isUpdating, setIsUpdating] = useState(false);
  const [saveAction, setSaveAction] = useState<SaveAction>("save");
  const [hasVariants, setHasVariants] = useState(product?.hasVariants ?? false);
  const [axisDrafts, setAxisDrafts] = useState<VariantAxisDraft[]>(() =>
    product?.variantAxes.length
      ? product.variantAxes.map((axis) => ({
          name: axis.name,
          valuesText: axis.values.join(", "),
        }))
      : [{ name: "", valuesText: "" }],
  );
  const [variantDrafts, setVariantDrafts] = useState<VariantDraft[]>(() =>
    product?.variants.map(toVariantDraft) ?? [],
  );
  const [variantFiles, setVariantFiles] = useState<Record<string, File[]>>({});
  const [variantPreviews, setVariantPreviews] = useState<
    Record<string, string[]>
  >({});
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ProductFormInput, undefined, ProductFormData>({
    resolver: zodResolver(productFormSchema),
    mode: "onChange",
    defaultValues: product
      ? {
          name: product.name,
          category: product.category,
          sellingUnit: product.sellingUnit,
          retailPrice: product.prices.retailPriceKobo / 100,
          semiWholesalePrice:
            product.prices.semiWholesalePriceKobo / 100,
          bulkImporterPrice: product.prices.bulkImporterPriceKobo / 100,
          costPrice:
            product.costPriceKobo !== undefined
              ? product.costPriceKobo / 100
              : undefined,
          priceBreaks: product.priceBreaks.map((priceBreak) => ({
            minimumQuantity: priceBreak.minimumQuantity,
            unitPrice: priceBreak.unitPriceKobo / 100,
          })),
        }
      : { priceBreaks: [] },
  });
  const {
    fields: priceBreakFields,
    append: appendPriceBreak,
    remove: removePriceBreak,
  } = useFieldArray({ control, name: "priceBreaks" });
  const [name, category, sellingUnit, retailPrice] = useWatch({
    control,
    name: ["name", "category", "sellingUnit", "retailPrice"],
  });
  const storesQuery = useQuery({
    queryKey: ["tenant-stores"],
    queryFn: () => api.get<StoreListResponse["body"]>("/stores"),
  });
  const sessionQuery = useQuery(getSessionQuery());
  // Cost and margin are owner/manager information; the server omits them for staff.
  const canSeeCost = sessionQuery.data?.tenantRole !== "staff";
  const stores = storesQuery.data?.body ?? [];
  const updateProductMutation = useUpdateProduct();

  useEffect(
    () => () => imagePreviews.forEach((preview) => URL.revokeObjectURL(preview)),
    [imagePreviews],
  );
  useEffect(
    () => () =>
      Object.values(variantPreviews)
        .flat()
        .forEach((preview) => URL.revokeObjectURL(preview)),
    [variantPreviews],
  );

  const createProductMutation = useMutation({
    mutationFn: async ({
      data,
      files,
    }: {
      data: CreateProductRequest;
      files: File[];
      action: SaveAction;
    }) => {
      const images = await uploadProductImages(files);

      return api.post<CreateProductResponse["body"]>("/products", {
        ...data,
        images,
      });
    },
    onSuccess: (response, variables) => {
      if (!response.success) {
        toast.error(response.message);
        return;
      }

      toast.success(response.message);
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      track("product_created", {
        hasVariants,
        hasCost: variables.data.costPriceKobo !== undefined,
      });
      if (variables.action === "saveAndAddAnother") {
        reset({ priceBreaks: [] });
        setStockQuantities({});
        setDamagedQuantities({});
        setExistingImages([]);
        setSelectedFiles([]);
        setImagePreviews([]);
        setSaveAction("save");
        return;
      }

      onComplete();
    },
    onError: (error) => toast.error(error.message),
  });
  const isSaving =
    createProductMutation.isPending ||
    updateProductMutation.isPending ||
    isUpdating;

  const onSubmit = async (data: ProductFormData) => {
    if (isSaving) return;
    if (hasInvalidReorderPoint) {
      toast.error("Reorder points must be whole numbers of zero or more.");
      return;
    }

    if (hasVariants) {
      const axes = parseAxisDrafts(axisDrafts);
      const allFiles = variantDrafts.flatMap(
        (variant) => variantFiles[variant.key] ?? [],
      );
      setIsUpdating(true);
      try {
        const uploaded = allFiles.length > 0 ? await uploadProductImages(allFiles) : [];
        let cursor = 0;
        const variants = variantDrafts.map((variant) => {
          const fileCount = (variantFiles[variant.key] ?? []).length;
          const images = [
            ...variant.images,
            ...uploaded.slice(cursor, cursor + fileCount),
          ].map((image, position) => ({ ...image, position }));
          cursor += fileCount;

          return {
            key: variant.key,
            options: variant.options,
            ...(variant.sku.trim() ? { sku: variant.sku.trim() } : {}),
            prices: {
              retailPriceKobo: toKobo(variant.retailPrice),
              semiWholesalePriceKobo: variant.semiWholesalePrice
                ? toKobo(variant.semiWholesalePrice)
                : undefined,
              bulkImporterPriceKobo: variant.bulkImporterPrice
                ? toKobo(variant.bulkImporterPrice)
                : undefined,
            },
            ...(variant.costPrice
              ? { costPriceKobo: toKobo(variant.costPrice) }
              : {}),
            priceBreaks: variant.priceBreaks.map((priceBreak) => ({
              minimumQuantity: Number(priceBreak.minimumQuantity),
              unitPriceKobo: toKobo(priceBreak.unitPrice),
            })),
            stockByLocation: stores.flatMap((store) => {
              const quantity = Number(variant.stock[store._id] ?? 0);
              const damagedQuantity = Number(variant.damaged[store._id] ?? 0);
              const binLocation = variant.bins[store._id]?.trim();
              return [
                {
                  storeId: store._id,
                  quantity,
                  condition: "new" as const,
                  ...(binLocation && { binLocation }),
                },
                ...(damagedQuantity > 0
                  ? [
                      {
                        storeId: store._id,
                        quantity: damagedQuantity,
                        condition: "damaged" as const,
                      },
                    ]
                  : []),
              ];
            }),
            images,
          };
        });

        const parsedVariants = variantPayloadSchema.safeParse({
          variantAxes: axes,
          variants,
        });
        if (!parsedVariants.success) {
          toast.error(
            parsedVariants.error.issues[0]?.message ??
              "Check your variants and try again.",
          );
          return;
        }

        const payload: CreateProductRequest = {
          name: data.name,
          category: data.category,
          sellingUnit: data.sellingUnit,
          variantAxes: parsedVariants.data.variantAxes,
          variants: parsedVariants.data.variants,
          reorderPoints: reorderPointPayload,
          ...(data.costPrice !== undefined && {
            costPriceKobo: toKobo(data.costPrice),
          }),
        };

        if (product) {
          const response = await updateProductMutation.mutateAsync({
            productId: product._id,
            data: payload as UpdateProductRequest,
          });
          toast.success(response.message);
        } else {
          const response = await api.post<CreateProductResponse["body"]>(
            "/products",
            payload,
          );
          toast.success(response.message);
          void queryClient.invalidateQueries({ queryKey: ["products"] });
        }
        onComplete();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not save product.",
        );
      } finally {
        setIsUpdating(false);
      }
      return;
    }

    const stockByLocation = stores.flatMap((store) => {
      const quantity = Number(stockQuantities[store._id] ?? 0);
      const damagedQuantity = Number(damagedQuantities[store._id] ?? 0);
      const binLocation = binLocations[store._id]?.trim();
      return [
        {
          storeId: store._id,
          quantity,
          condition: "new" as const,
          ...(binLocation && { binLocation }),
        },
        ...(damagedQuantity > 0
          ? [
              {
                storeId: store._id,
                quantity: damagedQuantity,
                condition: "damaged" as const,
              },
            ]
          : []),
      ];
    });
    const parsedRequest = createProductSchema.safeParse({
      ...data,
      stockByLocation,
    });

    if (!parsedRequest.success) {
      setSaveAction("save");
      toast.error(
        parsedRequest.error.issues[0]?.message ??
          "Check the product details and try again.",
      );
      return;
    }

    const {
      retailPrice: retail,
      semiWholesalePrice,
      bulkImporterPrice,
      costPrice,
      priceBreaks,
      ...productDetails
    } = parsedRequest.data;
    const action = saveAction;
    setSaveAction("save");

    const productData: CreateProductRequest = {
      ...productDetails,
      prices: {
        retailPriceKobo: toKobo(retail),
        semiWholesalePriceKobo:
          semiWholesalePrice === undefined
            ? undefined
            : toKobo(semiWholesalePrice),
        bulkImporterPriceKobo:
          bulkImporterPrice === undefined
            ? undefined
            : toKobo(bulkImporterPrice),
      },
      ...(costPrice !== undefined && {
        costPriceKobo: toKobo(costPrice),
      }),
      priceBreaks: priceBreaks.map((priceBreak) => ({
        minimumQuantity: priceBreak.minimumQuantity,
        unitPriceKobo: toKobo(priceBreak.unitPrice),
      })),
      stockByLocation: parsedRequest.data.stockByLocation,
      reorderPoints: reorderPointPayload,
    };

    if (product) {
      const imagesChanged =
        selectedFiles.length > 0 ||
        existingImages.length !== product.images.length ||
        existingImages.some(
          (image, index) => image.publicId !== product.images[index]?.publicId,
        );

      setIsUpdating(true);
      try {
        const uploadedImages = await uploadProductImages(selectedFiles);
        const images = [...existingImages, ...uploadedImages].map(
          (image, position) => ({ ...image, position }),
        );
        const updateData: UpdateProductRequest = {
          ...productData,
          ...(imagesChanged ? { images } : {}),
        };
        const response = await updateProductMutation.mutateAsync({
          productId: product._id,
          data: updateData,
        });

        toast.success(response.message);
        onComplete();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not update product.",
        );
      } finally {
        setIsUpdating(false);
      }
      return;
    }

    createProductMutation.mutate({
      data: productData,
      files: selectedFiles,
      action,
    });
  };

  const skipProductSetup = () => {
    toast.success("You can add products later.");
    onComplete();
  };

  const onSelectImages = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";

    const nextFiles = isEditing ? [...selectedFiles, ...files] : files;
    if (existingImages.length + nextFiles.length > MAX_PRODUCT_IMAGES) {
      const remainingImages = MAX_PRODUCT_IMAGES - existingImages.length;
      toast.error(
        `Keep up to ${MAX_PRODUCT_IMAGES} photos total. You can add ${remainingImages} more.`,
      );
      return;
    }
    if (
      files.some(
        (file) =>
          !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
          file.size === 0 ||
          file.size > MAX_PRODUCT_IMAGE_SIZE,
      )
    ) {
      toast.error("Choose JPEG, PNG, or WebP photos up to 5 MB each.");
      return;
    }

    setSelectedFiles(nextFiles);
    setImagePreviews(nextFiles.map((file) => URL.createObjectURL(file)));
  };

  const removeSelectedImage = (indexToRemove: number) => {
    const nextFiles = selectedFiles.filter(
      (_, index) => index !== indexToRemove,
    );
    setSelectedFiles(nextFiles);
    setImagePreviews(nextFiles.map((file) => URL.createObjectURL(file)));
  };

  const generateVariants = () => {
    if (axisDrafts.length > MAX_VARIANT_AXES) {
      toast.error(`Add at most ${MAX_VARIANT_AXES} variant options.`);
      return;
    }
    const axes = parseAxisDrafts(axisDrafts);
    if (axes.length === 0) {
      toast.error("Add an option name and at least one value.");
      return;
    }
    const combinations = buildVariantCombinations(axes);
    if (combinations.length > MAX_PRODUCT_VARIANTS) {
      toast.error(
        `Those options create ${combinations.length} variants. Keep it under ${MAX_PRODUCT_VARIANTS}.`,
      );
      return;
    }

    setVariantDrafts((current) => {
      const byKey = new Map(current.map((variant) => [variant.key, variant]));
      return combinations.map((combination) =>
        byKey.get(combination.key) ?? {
          key: combination.key,
          options: combination.options,
          sku: "",
          retailPrice: "",
          semiWholesalePrice: "",
          bulkImporterPrice: "",
          costPrice: "",
          priceBreaks: [],
          stock: {},
          damaged: {},
          bins: {},
          images: [],
        },
      );
    });
    setVariantFiles({});
    setVariantPreviews({});
    toast.success(`${combinations.length} variants generated.`);
  };

  const updateVariant = (key: string, patch: Partial<VariantDraft>) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key ? { ...variant, ...patch } : variant,
      ),
    );

  const updateVariantPriceBreak = (
    key: string,
    index: number,
    patch: Partial<{ minimumQuantity: string; unitPrice: string }>,
  ) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key
          ? {
              ...variant,
              priceBreaks: variant.priceBreaks.map((priceBreak, itemIndex) =>
                itemIndex === index ? { ...priceBreak, ...patch } : priceBreak,
              ),
            }
          : variant,
      ),
    );

  const addVariantPriceBreak = (key: string) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key
          ? {
              ...variant,
              priceBreaks: [
                ...variant.priceBreaks,
                { minimumQuantity: "6", unitPrice: "" },
              ],
            }
          : variant,
      ),
    );

  const removeVariantPriceBreak = (key: string, index: number) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key
          ? {
              ...variant,
              priceBreaks: variant.priceBreaks.filter(
                (_, itemIndex) => itemIndex !== index,
              ),
            }
          : variant,
      ),
    );

  const updateVariantStock = (key: string, storeId: string, value: string) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key
          ? { ...variant, stock: { ...variant.stock, [storeId]: value } }
          : variant,
      ),
    );

  const updateVariantDamaged = (key: string, storeId: string, value: string) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key
          ? { ...variant, damaged: { ...variant.damaged, [storeId]: value } }
          : variant,
      ),
    );

  const updateVariantBin = (key: string, storeId: string, value: string) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key
          ? { ...variant, bins: { ...variant.bins, [storeId]: value } }
          : variant,
      ),
    );

  const onSelectVariantImages = (
    key: string,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0) return;

    const variant = variantDrafts.find((item) => item.key === key);
    const currentCount =
      (variant?.images.length ?? 0) + (variantFiles[key]?.length ?? 0);
    if (currentCount + files.length > MAX_PRODUCT_IMAGES) {
      toast.error(`Keep up to ${MAX_PRODUCT_IMAGES} photos per variant.`);
      return;
    }
    if (
      files.some(
        (file) =>
          !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
          file.size === 0 ||
          file.size > MAX_PRODUCT_IMAGE_SIZE,
      )
    ) {
      toast.error("Choose JPEG, PNG, or WebP photos up to 5 MB each.");
      return;
    }

    setVariantFiles((current) => ({
      ...current,
      [key]: [...(current[key] ?? []), ...files],
    }));
    setVariantPreviews((current) => ({
      ...current,
      [key]: [
        ...(current[key] ?? []),
        ...files.map((file) => URL.createObjectURL(file)),
      ],
    }));
  };

  const removeVariantImage = (key: string, index: number) => {
    setVariantFiles((current) => ({
      ...current,
      [key]: (current[key] ?? []).filter((_, itemIndex) => itemIndex !== index),
    }));
    setVariantPreviews((current) => ({
      ...current,
      [key]: (current[key] ?? []).filter((_, itemIndex) => itemIndex !== index),
    }));
  };

  const removeExistingVariantImage = (key: string, publicId: string) =>
    setVariantDrafts((current) =>
      current.map((variant) =>
        variant.key === key
          ? {
              ...variant,
              images: variant.images.filter(
                (image) => image.publicId !== publicId,
              ),
            }
          : variant,
      ),
    );

  const unitTitle = sellingUnit
    ? sellingUnit.charAt(0).toUpperCase() + sellingUnit.slice(1)
    : "unit";
  const totalStock = stores.reduce(
    (total, store) => total + Number(stockQuantities[store._id] ?? 0),
    0,
  );
  const totalDamaged = stores.reduce(
    (total, store) => total + Number(damagedQuantities[store._id] ?? 0),
    0,
  );
  const firstVariant = variantDrafts[0];
  const previewPrice = hasVariants
    ? firstVariant?.retailPrice
      ? formatKobo(toKobo(firstVariant.retailPrice))
      : null
    : typeof retailPrice === "number" && Number.isFinite(retailPrice)
      ? formatKobo(Math.round(retailPrice * 100))
      : null;
  const isDashboard = mode === "dashboard";
  const imageCount = existingImages.length + selectedFiles.length;
  const reorderPointPayload = stores.flatMap((store) => {
    const value = reorderPoints[store._id];
    if (value === undefined || value === "") return [];
    return [{ storeId: store._id, value: Number(value) }];
  });
  const hasInvalidReorderPoint = stores.some((store) => {
    const value = reorderPoints[store._id];
    if (value === undefined || value === "") return false;
    const parsed = Number(value);
    return !Number.isInteger(parsed) || parsed < 0;
  });
  const previewImage = hasVariants
    ? (firstVariant?.images[0]?.url ??
      variantPreviews[firstVariant?.key ?? ""]?.[0])
    : (existingImages[0]?.url ?? imagePreviews[0]);

  return (
    <>
      {!isDashboard && (
        <>
          <h1 className="text-display leading-tight font-semibold lg:text-display-lg">
            Add your best seller
          </h1>
          <p className="mt-2 text-body-lg font-medium text-ink-500 lg:text-title">
            Add a product with the prices and opening stock for your locations.
          </p>
        </>
      )}

      <form
        className="mt-6"
        noValidate
        onSubmit={handleSubmit(onSubmit, () => setSaveAction("save"))}
      >
        <div
          className={
            isDashboard
              ? "grid gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(18rem,0.9fr)]"
              : "space-y-5"
          }
        >
          <div className="space-y-5">
            <section className="space-y-5 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
              <h2 className="text-base font-semibold text-mainBlack">
                Product details
              </h2>
              <div
                className={
                  hasVariants
                    ? ""
                    : "grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]"
                }
              >
                {!hasVariants && (
                <div>
                  <label
                    className="mb-2 block text-sm font-medium text-mainBlack"
                    htmlFor={`${mode}-product-photos`}
                  >
                    Product photo
                  </label>
                  <label
                    className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-softGray/40 bg-surface-subtle text-sm font-medium text-mainBlack transition-colors focus-within:border-mainGreen focus-within:ring-2 focus-within:ring-mainGreen/30 ${
                      imageCount >= MAX_PRODUCT_IMAGES || isSaving
                        ? "cursor-not-allowed opacity-60"
                        : "cursor-pointer hover:border-mainGreen"
                    }`}
                    htmlFor={`${mode}-product-photos`}
                  >
                    <ImagePlus aria-hidden="true" className="size-6" />
                    Add photo
                    <input
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={imageCount >= MAX_PRODUCT_IMAGES || isSaving}
                      id={`${mode}-product-photos`}
                      multiple
                      onChange={onSelectImages}
                      type="file"
                    />
                  </label>
                  <p className="mt-1 text-center text-xs text-softGray">
                    {imageCount} of {MAX_PRODUCT_IMAGES} photos
                  </p>
                </div>
                )}
                <FormBox
                  label="Product name"
                  type="text"
                  placeholder="e.g. Super Wax Ankara"
                  id={`${mode}-product-name`}
                  register={register}
                  errors={errors.name}
                  name="name"
                />
              </div>

              {!hasVariants &&
                (existingImages.length > 0 || imagePreviews.length > 0) && (
                <div className="flex flex-wrap gap-3">
                  {existingImages.map((image, index) => (
                    <div className="relative" key={image.publicId}>
                      <img
                        alt={`Product photo ${index + 1}`}
                        className="size-16 rounded-xl border object-cover"
                        src={image.url}
                      />
                      <Button
                        aria-label={`Remove product photo ${index + 1}`}
                        className="absolute -right-2 -top-2 size-11 rounded-full border bg-card shadow-sm"
                        disabled={isSaving}
                        onClick={() =>
                          setExistingImages((current) =>
                            current.filter(
                              (existingImage) =>
                                existingImage.publicId !== image.publicId,
                            ),
                          )
                        }
                        type="button"
                        variant="outline"
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                  {imagePreviews.map((preview, index) => (
                    <div className="relative" key={preview}>
                      <img
                        alt={`New product photo ${existingImages.length + index + 1}`}
                        className="size-16 rounded-xl border object-cover"
                        src={preview}
                      />
                      <Button
                        aria-label={`Remove new product photo ${index + 1}`}
                        className="absolute -right-2 -top-2 size-11 rounded-full border bg-card shadow-sm"
                        disabled={isSaving}
                        onClick={() => removeSelectedImage(index)}
                        type="button"
                        variant="outline"
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
                )}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormBox
                  label="Sold by"
                  type="select"
                  inputType="select"
                  placeholder="Choose a selling unit"
                  id={`${mode}-product-unit`}
                  register={register}
                  control={control}
                  options={sellingUnitOptions}
                  errors={errors.sellingUnit}
                  name="sellingUnit"
                />
                <FormBox
                  control={control}
                  errors={errors.category}
                  id={`${mode}-product-category`}
                  inputType="select"
                  label="Category"
                  name="category"
                  options={categoryOptions}
                  placeholder="Choose a category"
                  register={register}
                  type="select"
                />
              </div>
            </section>

            <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:items-start sm:justify-between">
                <div>
                  <h2 className="font-semibold text-mainBlack">Variants</h2>
                  <p className="mt-1 text-sm text-softGray">
                    Sell the same product in different options. Each option has
                    its own price, stock, and photos.
                  </p>
                </div>
                <label className="flex shrink-0 items-center gap-2 text-sm font-medium text-mainBlack">
                  <input
                    checked={hasVariants}
                    className="size-4 accent-mainGreen"
                    disabled={isSaving}
                    onChange={(event) =>
                      setHasVariants(event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  This product has variants
                </label>
              </div>

              {hasVariants && (
                <div className="space-y-5">
                  <div className="space-y-3 rounded-2xl bg-surface-subtle p-4">
                    {axisDrafts.map((axis, index) => (
                      <div
                        className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end"
                        key={index}
                      >
                        <div>
                          <Label
                            className="mb-1.5"
                            htmlFor={`axis-${index}-name`}
                          >
                            Option name
                          </Label>
                          <Input
                            aria-label={`Variant option ${index + 1} name`}
                            className="h-11 rounded-xl border-border-soft bg-card"
                            disabled={isSaving}
                            id={`axis-${index}-name`}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setAxisDrafts((current) =>
                                current.map((item, itemIndex) =>
                                  itemIndex === index
                                    ? { ...item, name: value }
                                    : item,
                                ),
                              );
                            }}
                            placeholder="Size"
                            value={axis.name}
                          />
                        </div>
                        <div>
                          <Label
                            className="mb-1.5"
                            htmlFor={`axis-${index}-values`}
                          >
                            Values (comma separated)
                          </Label>
                          <Input
                            aria-label={`Variant option ${index + 1} values`}
                            className="h-11 rounded-xl border-border-soft bg-card"
                            disabled={isSaving}
                            id={`axis-${index}-values`}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setAxisDrafts((current) =>
                                current.map((item, itemIndex) =>
                                  itemIndex === index
                                    ? { ...item, valuesText: value }
                                    : item,
                                ),
                              );
                            }}
                            placeholder="Small, Large"
                            value={axis.valuesText}
                          />
                        </div>
                        <Button
                          aria-label={`Remove variant option ${index + 1}`}
                          className="size-11"
                          disabled={isSaving || axisDrafts.length === 1}
                          onClick={() =>
                            setAxisDrafts((current) =>
                              current.filter((_, itemIndex) => itemIndex !== index),
                            )
                          }
                          type="button"
                          variant="outline"
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        className="rounded-full"
                        disabled={isSaving || axisDrafts.length >= MAX_VARIANT_AXES}
                        onClick={() =>
                          setAxisDrafts((current) => [
                            ...current,
                            { name: "", valuesText: "" },
                          ])
                        }
                        type="button"
                        variant="outline"
                      >
                        Add option <Plus aria-hidden="true" />
                      </Button>
                      <Button
                        className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                        disabled={isSaving}
                        onClick={generateVariants}
                        type="button"
                      >
                        Generate variants
                      </Button>
                    </div>
                    <p className="text-xs text-softGray">
                      Up to {MAX_VARIANT_AXES} options, 10 values each, and {MAX_PRODUCT_VARIANTS} variants.
                    </p>
                  </div>

                  {variantDrafts.length === 0 ? (
                    <p className="text-sm text-softGray">
                      Add option values, then generate the variants.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {variantDrafts.map((variant, variantIndex) => (
                        <article
                          className="space-y-4 rounded-2xl border border-border-soft p-4"
                          key={variant.key}
                        >
                          <div>
                            <p className="font-semibold text-mainBlack">
                              {Object.values(variant.options).join(" / ") ||
                                "Default"}
                            </p>
                            <p className="text-xs text-softGray">{variant.key}</p>
                          </div>

                          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                            <div>
                              <Label
                                className="mb-1.5"
                                htmlFor={`variant-${variantIndex}-retail`}
                              >
                                Retail (₦)
                              </Label>
                              <Input
                                aria-label={`Retail price for ${variant.key}`}
                                className="h-11 rounded-xl border-border-soft bg-card"
                                id={`variant-${variantIndex}-retail`}
                                inputMode="decimal"
                                onChange={(event) =>
                                  updateVariant(variant.key, {
                                    retailPrice: event.currentTarget.value,
                                  })
                                }
                                placeholder="10,000"
                                type="number"
                                value={variant.retailPrice}
                              />
                            </div>
                            <div>
                              <Label
                                className="mb-1.5"
                                htmlFor={`variant-${variantIndex}-semi`}
                              >
                                Semi-wholesale (₦)
                              </Label>
                              <Input
                                aria-label={`Semi-wholesale price for ${variant.key}`}
                                className="h-11 rounded-xl border-border-soft bg-card"
                                id={`variant-${variantIndex}-semi`}
                                inputMode="decimal"
                                onChange={(event) =>
                                  updateVariant(variant.key, {
                                    semiWholesalePrice:
                                      event.currentTarget.value,
                                  })
                                }
                                placeholder="Same as retail"
                                type="number"
                                value={variant.semiWholesalePrice}
                              />
                            </div>
                            <div>
                              <Label
                                className="mb-1.5"
                                htmlFor={`variant-${variantIndex}-bulk`}
                              >
                                Bulk importer (₦)
                              </Label>
                              <Input
                                aria-label={`Bulk importer price for ${variant.key}`}
                                className="h-11 rounded-xl border-border-soft bg-card"
                                id={`variant-${variantIndex}-bulk`}
                                inputMode="decimal"
                                onChange={(event) =>
                                  updateVariant(variant.key, {
                                    bulkImporterPrice:
                                      event.currentTarget.value,
                                  })
                                }
                                placeholder="Same as retail"
                                type="number"
                                value={variant.bulkImporterPrice}
                              />
                            </div>
                            {canSeeCost && (
                              <div>
                                <Label
                                  className="mb-1.5"
                                  htmlFor={`variant-${variantIndex}-cost`}
                                >
                                  Cost (₦)
                                </Label>
                                <Input
                                  aria-label={`Cost price for ${variant.key}`}
                                  className="h-11 rounded-xl border-border-soft bg-card"
                                  id={`variant-${variantIndex}-cost`}
                                  inputMode="decimal"
                                  onChange={(event) =>
                                    updateVariant(variant.key, {
                                      costPrice: event.currentTarget.value,
                                    })
                                  }
                                  placeholder="Uses product cost"
                                  type="number"
                                  value={variant.costPrice}
                                />
                              </div>
                            )}
                          </div>

                          <div>
                            <Label
                              className="mb-1.5"
                              htmlFor={`variant-${variantIndex}-sku`}
                            >
                              SKU (optional)
                            </Label>
                            <Input
                              aria-label={`SKU for ${variant.key}`}
                              className="h-11 rounded-xl border-border-soft bg-card"
                              id={`variant-${variantIndex}-sku`}
                              onChange={(event) =>
                                updateVariant(variant.key, {
                                  sku: event.currentTarget.value,
                                })
                              }
                              placeholder="SKU"
                              type="text"
                              value={variant.sku}
                            />
                          </div>

                          <div className="space-y-2">
                            <p className="text-sm font-medium">Stock by location</p>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {stores.map((store) => (
                                <div
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-soft px-3 py-2 text-sm"
                                  key={store._id}
                                >
                                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                                    <span className="min-w-0 truncate">
                                      {store.store.location}
                                    </span>
                                    <Input
                                      aria-label={`Shelf or bin for ${variant.key} at ${store.store.location}`}
                                      className="h-11 w-24 rounded-lg text-xs"
                                      maxLength={40}
                                      onChange={(event) =>
                                        updateVariantBin(
                                          variant.key,
                                          store._id,
                                          event.currentTarget.value,
                                        )
                                      }
                                      placeholder="Shelf / bin"
                                      type="text"
                                      value={variant.bins[store._id] ?? ""}
                                    />
                                  </div>
                                  <div className="flex shrink-0 items-center gap-2">
                                    <div className="flex items-center gap-1 text-xs text-softGray">
                                      New
                                      <Input
                                        aria-label={`New stock for ${variant.key} at ${store.store.location}`}
                                        className="h-9 w-16 rounded-lg text-right tabular-nums"
                                        min="0"
                                        onChange={(event) =>
                                          updateVariantStock(
                                            variant.key,
                                            store._id,
                                            event.currentTarget.value,
                                          )
                                        }
                                        step="1"
                                        type="number"
                                        value={variant.stock[store._id] ?? "0"}
                                      />
                                    </div>
                                    <div className="flex items-center gap-1 text-xs text-status-low">
                                      Damaged
                                      <Input
                                        aria-label={`Damaged stock for ${variant.key} at ${store.store.location}`}
                                        className="h-9 w-16 rounded-lg text-right tabular-nums"
                                        min="0"
                                        onChange={(event) =>
                                          updateVariantDamaged(
                                            variant.key,
                                            store._id,
                                            event.currentTarget.value,
                                          )
                                        }
                                        step="1"
                                        type="number"
                                        value={
                                          variant.damaged[store._id] ?? "0"
                                        }
                                      />
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <p className="text-sm font-medium">Quantity price breaks</p>
                            {variant.priceBreaks.map((priceBreak, index) => (
                              <div
                                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-end gap-2"
                                key={index}
                              >
                                <div>
                                  <Label
                                    className="mb-1.5"
                                    htmlFor={`variant-${variantIndex}-break-${index}-min`}
                                  >
                                    Minimum quantity
                                  </Label>
                                  <Input
                                    aria-label={`Break quantity ${index + 1} for ${variant.key}`}
                                    className="h-10 rounded-xl"
                                    id={`variant-${variantIndex}-break-${index}-min`}
                                    min="2"
                                    onChange={(event) =>
                                      updateVariantPriceBreak(variant.key, index, {
                                        minimumQuantity: event.currentTarget.value,
                                      })
                                    }
                                    type="number"
                                    value={priceBreak.minimumQuantity}
                                  />
                                </div>
                                <div>
                                  <Label
                                    className="mb-1.5"
                                    htmlFor={`variant-${variantIndex}-break-${index}-price`}
                                  >
                                    Price (₦)
                                  </Label>
                                  <Input
                                    aria-label={`Break price ${index + 1} for ${variant.key}`}
                                    className="h-10 rounded-xl"
                                    id={`variant-${variantIndex}-break-${index}-price`}
                                    inputMode="decimal"
                                    onChange={(event) =>
                                      updateVariantPriceBreak(variant.key, index, {
                                        unitPrice: event.currentTarget.value,
                                      })
                                    }
                                    type="number"
                                    value={priceBreak.unitPrice}
                                  />
                                </div>
                                <Button
                                  aria-label={`Remove price break ${index + 1} for ${variant.key}`}
                                  className="size-10"
                                  onClick={() =>
                                    removeVariantPriceBreak(variant.key, index)
                                  }
                                  type="button"
                                  variant="outline"
                                >
                                  <X aria-hidden="true" />
                                </Button>
                              </div>
                            ))}
                            <Button
                              className="rounded-full"
                              disabled={
                                variant.priceBreaks.length >= MAX_PRODUCT_PRICE_BREAKS
                              }
                              onClick={() => addVariantPriceBreak(variant.key)}
                              type="button"
                              variant="outline"
                            >
                              Add price break <Plus aria-hidden="true" />
                            </Button>
                          </div>

                          <div className="space-y-2">
                            <p className="text-sm font-medium">
                              Photos ({variant.images.length + (variantFiles[variant.key]?.length ?? 0)}/{MAX_PRODUCT_IMAGES})
                            </p>
                            <div className="flex flex-wrap gap-3">
                              {variant.images.map((image) => (
                                <div className="relative" key={image.publicId}>
                                  <img
                                    alt={`${variant.key} photo`}
                                    className="size-16 rounded-xl border object-cover"
                                    src={image.url}
                                  />
                                  <Button
                                    aria-label={`Remove photo for ${variant.key}`}
                                    className="absolute -right-2 -top-2 size-9 rounded-full border bg-card"
                                    onClick={() =>
                                      removeExistingVariantImage(
                                        variant.key,
                                        image.publicId,
                                      )
                                    }
                                    type="button"
                                    variant="outline"
                                  >
                                    <X aria-hidden="true" />
                                  </Button>
                                </div>
                              ))}
                              {(variantPreviews[variant.key] ?? []).map((preview, index) => (
                                <div className="relative" key={preview}>
                                  <img
                                    alt={`New ${variant.key} photo ${index + 1}`}
                                    className="size-16 rounded-xl border object-cover"
                                    src={preview}
                                  />
                                  <Button
                                    aria-label={`Remove new photo ${index + 1} for ${variant.key}`}
                                    className="absolute -right-2 -top-2 size-9 rounded-full border bg-card"
                                    onClick={() => removeVariantImage(variant.key, index)}
                                    type="button"
                                    variant="outline"
                                  >
                                    <X aria-hidden="true" />
                                  </Button>
                                </div>
                              ))}
                              <label className="grid size-16 cursor-pointer place-items-center rounded-xl border-2 border-dashed text-xs font-medium text-softGray">
                                <ImagePlus aria-hidden="true" className="size-5" />
                                <span className="sr-only">Add photos for {variant.key}</span>
                                <input
                                  accept="image/jpeg,image/png,image/webp"
                                  className="sr-only"
                                  multiple
                                  onChange={(event) =>
                                    onSelectVariantImages(variant.key, event)
                                  }
                                  type="file"
                                />
                              </label>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {!hasVariants && (
            <>
            <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
              <div>
                <h2 className="font-semibold text-mainBlack">
                  Prices per {sellingUnit ?? "unit"}
                </h2>
                <p className="mt-1 text-sm text-softGray">
                  Only retail is required. Each customer gets their profile&apos;s price.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <FormBox
                  label="Retail"
                  type="number"
                  placeholder="₦ 10,000"
                  id={`${mode}-retail-price`}
                  register={register}
                  registerOptions={{ valueAsNumber: true }}
                  errors={errors.retailPrice}
                  name="retailPrice"
                />
                <FormBox
                  label="Semi-wholesale"
                  type="number"
                  placeholder="Same as retail"
                  id={`${mode}-semi-wholesale-price`}
                  register={register}
                  registerOptions={{
                    setValueAs: (value) =>
                      value === "" ? undefined : Number(value),
                  }}
                  errors={errors.semiWholesalePrice}
                  name="semiWholesalePrice"
                />
                <FormBox
                  label="Bulk importer"
                  type="number"
                  placeholder="Same as retail"
                  id={`${mode}-bulk-importer-price`}
                  register={register}
                  registerOptions={{
                    setValueAs: (value) =>
                      value === "" ? undefined : Number(value),
                  }}
                  errors={errors.bulkImporterPrice}
                  name="bulkImporterPrice"
                />
              </div>
            </section>

            <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
              <div>
                <h2 className="font-semibold text-mainBlack">
                  Quantity price breaks
                </h2>
                <p className="mt-1 text-sm text-softGray">Optional</p>
              </div>
              <div className="rounded-2xl bg-brand-soft p-3 text-sm text-status-healthy">
                <div className="flex items-start gap-2">
                  <Tag aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <p>
                    Example: 6 or more at ₦8,500 each. The price drops
                    automatically when a customer buys that many.
                  </p>
                </div>
              </div>
              <div className="space-y-3">
                {priceBreakFields.map((priceBreak, index) => (
                  <div
                    key={priceBreak.id}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-end gap-2"
                  >
                    <FormBox
                      label="Minimum quantity"
                      type="number"
                      placeholder="6"
                      id={`${mode}-price-break-quantity-${index}`}
                      register={register}
                      registerOptions={{ valueAsNumber: true }}
                      errors={errors.priceBreaks?.[index]?.minimumQuantity}
                      name={`priceBreaks.${index}.minimumQuantity`}
                    />
                    <FormBox
                      label={`Price per ${sellingUnit ?? "unit"}`}
                      type="number"
                      placeholder="8,500"
                      id={`${mode}-price-break-price-${index}`}
                      register={register}
                      registerOptions={{ valueAsNumber: true }}
                      errors={errors.priceBreaks?.[index]?.unitPrice}
                      name={`priceBreaks.${index}.unitPrice`}
                    />
                    {/* mb-3 offsets the FormBox legend margin so the button lines up with the inputs. */}
                    <Button
                      aria-label={`Remove price break ${index + 1}`}
                      className="mb-3 size-11"
                      onClick={() => removePriceBreak(index)}
                      type="button"
                      variant="outline"
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                className="min-h-11 w-full rounded-full"
                disabled={priceBreakFields.length >= MAX_PRODUCT_PRICE_BREAKS}
                onClick={() =>
                  appendPriceBreak({ minimumQuantity: 6, unitPrice: 0 })
                }
                type="button"
                variant="outline"
              >
                Add a price break <Plus aria-hidden="true" />
              </Button>
              {errors.priceBreaks?.message && (
                <p className="text-sm text-destructive" role="alert">
                  {errors.priceBreaks.message}
                </p>
              )}
            </section>

            <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
              <div>
                <h2 className="font-semibold text-mainBlack">
                  {isEditing ? "Current stock" : "Opening stock"}
                </h2>
                <p className="mt-1 text-sm text-softGray">
                  How many {unitTitle.toLowerCase()}s are at each location?
                </p>
              </div>

              {storesQuery.isPending && <StockLocationSkeleton />}
              {storesQuery.isError && (
                <p className="text-sm text-destructive" role="alert">
                  Could not load your locations. Refresh and try again.
                </p>
              )}
              {!storesQuery.isPending &&
                !storesQuery.isError &&
                stores.length === 0 && (
                  <p className="text-sm text-destructive" role="alert">
                    Add at least one location before saving this product.
                  </p>
                )}

              <div className="divide-y">
                {stores.map((store) => {
                  const LocationIcon =
                    store.store.shop === "warehouse" ? Warehouse : Store;

                  return (
                    <div
                      key={store._id}
                      className="flex min-h-16 flex-wrap items-center gap-3 py-3"
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-mainGreen">
                        <LocationIcon
                          aria-hidden="true"
                          className="size-5"
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-mainBlack">
                          {store.store.location}
                        </p>
                        <p className="text-xs text-softGray">
                          {store.store.shop === "warehouse"
                            ? "Warehouse"
                            : "Shop"}{" "}
                          · {store.businessName}
                        </p>
                      </div>
                      <div className="ml-auto flex shrink-0 items-center gap-2">
                        <div className="flex h-12 items-center gap-1 rounded-xl border border-border-soft p-1">
                          <Button
                            aria-label={`Reduce new stock at ${store.store.location}`}
                            className="size-11"
                            disabled={
                              isSaving ||
                              Number(stockQuantities[store._id] ?? 0) <= 0
                            }
                            onClick={() =>
                              setStockQuantities((current) => ({
                                ...current,
                                [store._id]: String(
                                  Math.max(
                                    0,
                                    Number(current[store._id] ?? 0) - 1,
                                  ),
                                ),
                              }))
                            }
                            type="button"
                            variant="ghost"
                          >
                            <Minus aria-hidden="true" className="size-4" />
                          </Button>
                          <Input
                            aria-label={`${isEditing ? "Current" : "Opening"} new stock at ${store.store.location}`}
                            className="h-11 w-12 rounded-md border-0 bg-transparent text-center text-sm tabular-nums"
                            min="0"
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setStockQuantities((current) => ({
                                ...current,
                                [store._id]: value,
                              }));
                            }}
                            step="1"
                            type="number"
                            value={stockQuantities[store._id] ?? "0"}
                          />
                          <Button
                            aria-label={`Add new stock at ${store.store.location}`}
                            className="size-11 bg-primary text-primary-foreground hover:bg-primary/90"
                            disabled={isSaving}
                            onClick={() =>
                              setStockQuantities((current) => ({
                                ...current,
                                [store._id]: String(
                                  Number(current[store._id] ?? 0) + 1,
                                ),
                              }))
                            }
                            type="button"
                          >
                            <Plus aria-hidden="true" className="size-4" />
                          </Button>
                        </div>
                        <div className="flex flex-col items-center gap-0.5 text-xs text-status-low">
                          Damaged
                          <Input
                            aria-label={`Damaged stock at ${store.store.location}`}
                            className="h-9 w-16 rounded-lg text-center tabular-nums"
                            min="0"
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setDamagedQuantities((current) => ({
                                ...current,
                                [store._id]: value,
                              }));
                            }}
                            step="1"
                            type="number"
                            value={damagedQuantities[store._id] ?? "0"}
                          />
                        </div>
                        <div className="flex flex-col items-center gap-0.5 text-xs text-softGray">
                          Reorder
                          <Input
                            aria-label={`Reorder point at ${store.store.location}`}
                            className="h-9 w-16 rounded-lg text-center tabular-nums"
                            min="0"
                            onChange={(event) =>
                              setReorderPoints((current) => ({
                                ...current,
                                [store._id]: event.currentTarget.value,
                              }))
                            }
                            placeholder={String(store.lowStockThreshold ?? 10)}
                            step="1"
                            type="number"
                            value={reorderPoints[store._id] ?? ""}
                          />
                        </div>
                        <div className="flex flex-col items-center gap-0.5 text-xs text-softGray">
                          Shelf / bin
                          <Input
                            aria-label={`Shelf or bin at ${store.store.location}`}
                            className="h-11 w-24 rounded-lg text-center"
                            maxLength={40}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setBinLocations((current) => ({
                                ...current,
                                [store._id]: value,
                              }));
                            }}
                            placeholder="e.g. A3"
                            type="text"
                            value={binLocations[store._id] ?? ""}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {stores.length > 0 && (
                <div className="flex justify-between rounded-xl bg-amberLight px-4 py-3 text-sm">
                  <span>Total</span>
                  <span className="font-semibold tabular-nums">
                    {totalStock} new
                    {totalDamaged > 0 && ` · ${totalDamaged} damaged`}
                  </span>
                </div>
              )}
            </section>
            </>
            )}

            {canSeeCost && (
              <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
                <div>
                  <h2 className="font-semibold text-mainBlack">
                    Cost and profit
                  </h2>
                  <p className="mt-1 text-sm text-softGray">
                    What this product costs you. Profit is each selling price
                    minus this cost; a variant can override it.
                  </p>
                </div>
                <FormBox
                  label={`Cost per ${sellingUnit ?? "unit"} (₦)`}
                  type="number"
                  placeholder="What it costs you"
                  id={`${mode}-cost-price`}
                  register={register}
                  registerOptions={{
                    setValueAs: (value) =>
                      value === "" ? undefined : Number(value),
                  }}
                  errors={errors.costPrice}
                  name="costPrice"
                />
              </section>
            )}

            {!isDashboard && (
              <div className="flex flex-col-reverse items-center justify-between gap-3 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSaving}
                  className="h-12 w-full rounded-full bg-card text-base text-mainBlack sm:w-36.75"
                  onClick={skipProductSetup}
                >
                  Skip for now
                </Button>
                <ActionBtn
                  className="h-12 w-full rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90 sm:w-43.75"
                  disabled={
                    storesQuery.isPending ||
                    storesQuery.isError ||
                    stores.length === 0 ||
                    (hasVariants && variantDrafts.length === 0)
                  }
                  loading={isSaving}
                  text={
                    isEditing ? "Save changes" : "Add product"
                  }
                  type="submit"
                />
              </div>
            )}
          </div>

          {isDashboard && (
            <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
              <section
                aria-label="Product preview"
                className="overflow-hidden rounded-2xl border border-border-soft bg-card"
              >
                <div className="relative grid aspect-4/3 place-items-center overflow-hidden bg-surface-subtle">
                  {previewImage ? (
                    <img
                      alt=""
                      className="absolute inset-0 size-full object-cover"
                      src={previewImage}
                    />
                  ) : (
                    <Package
                      aria-hidden="true"
                      className="size-10 text-softGray"
                      strokeWidth={1.5}
                    />
                  )}
                </div>
                <div className="min-h-32 bg-ink-950 p-4 text-white dark:bg-chrome">
                  <div className="mb-4 h-2 w-4/5 rounded-full bg-white/90" />
                  <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-title font-semibold">
                        {name || "Product name"}
                      </p>
                      <p className="mt-1 truncate text-body text-white/70">
                        {category || "Fill in the form to see it here"}
                      </p>
                    </div>
                    <p className="shrink-0 text-right text-micro text-white/70">
                      {previewPrice ?? "₦—"}
                      <span className="block">per {sellingUnit || "unit"}</span>
                    </p>
                  </div>
                </div>
              </section>

              <section className="relative isolate overflow-hidden rounded-2xl bg-brand-forest p-5 text-white">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-10 -top-14 -z-10 size-44 rounded-full border border-white/10"
                />
                <h2 className="font-semibold">
                  {isEditing ? "Your product update" : "After you save"}
                </h2>
                <p className="mt-3 text-sm leading-6 text-white/90">
                  {isEditing
                    ? "Your changes will update this product and its stock across your locations."
                    : "It’s ready to sell straight away. Prices fill in on invoices and Ownashop starts watching how fast it sells."}
                </p>
              </section>

              <div className="space-y-3">
                <ActionBtn
                  className="h-12 w-full rounded-full bg-primary text-base text-primary-foreground hover:bg-primary/90"
                  disabled={
                    storesQuery.isPending ||
                    storesQuery.isError ||
                    stores.length === 0 ||
                    (hasVariants && variantDrafts.length === 0)
                  }
                  loading={isSaving}
                  onClick={() => {
                    setSaveAction("save");
                  }}
                  text={isEditing ? "Save changes" : "Save product"}
                  type="submit"
                />
                {isEditing ? (
                  onCancel && (
                    <Button
                      className="h-12 w-full rounded-full border border-mainGreen bg-card text-base text-mainGreen hover:bg-mainGreen/5"
                      disabled={isSaving}
                      onClick={onCancel}
                      type="button"
                      variant="outline"
                    >
                      Cancel
                    </Button>
                  )
                ) : (
                  <ActionBtn
                    className="h-12 w-full rounded-full border border-mainGreen bg-card text-base text-mainGreen hover:bg-mainGreen/5"
                    disabled={
                      storesQuery.isPending ||
                      storesQuery.isError ||
                      stores.length === 0
                    }
                    loading={isSaving}
                    onClick={() => {
                      setSaveAction("saveAndAddAnother");
                    }}
                    text="Save and add another"
                    type="submit"
                    variant="outline"
                  />
                )}
              </div>
            </aside>
          )}
        </div>
      </form>
    </>
  );
}
