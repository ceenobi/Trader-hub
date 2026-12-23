import mongoose, { Document, Schema } from "mongoose";

/**
 * A trader-confirmed link between their own words and a product ("milk" ->
 * Peak Milk Powder). Learned only when a reviewed order draft is applied, and
 * checked before fuzzy matching, so each business's vocabulary gets better.
 */
export interface IProductAlias extends Document {
  _id: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  /** Normalized (lowercase, punctuation stripped) form of the trader's words. */
  rawName: string;
  productId: mongoose.Types.ObjectId;
  hits: number;
  createdAt: Date;
  updatedAt: Date;
}

const ProductAliasSchema = new Schema<IProductAlias>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    rawName: { type: String, required: true, trim: true, maxlength: 160 },
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    hits: { type: Number, default: 1, min: 1, required: true },
  },
  { timestamps: true },
);

// One meaning per phrase per business; a later confirmation increases hits.
ProductAliasSchema.index({ tenantId: 1, rawName: 1 }, { unique: true });
ProductAliasSchema.index({ tenantId: 1, productId: 1 });

const existingProductAliasModel = mongoose.models.ProductAlias as
  | mongoose.Model<IProductAlias>
  | undefined;
const productAliasModel =
  existingProductAliasModel ??
  mongoose.model<IProductAlias>(
    "ProductAlias",
    ProductAliasSchema,
    "productaliases",
  );

export default productAliasModel;
