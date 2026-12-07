import mongoose, { Schema } from "mongoose";
import { CURRENCIES } from "@/lib/money";
import { isDateOnly } from "@/lib/dates";

/** Integer minor units (e.g. cents). */
export const minor = <R extends boolean = true>(required: R = true as R, min: number | undefined = 0) => ({
  type: Number,
  required,
  ...(min !== undefined ? { min } : {}),
  validate: { validator: (v: unknown) => v == null || Number.isSafeInteger(v), message: "Money must be stored as integer minor units" },
});

/** Date-only business date "YYYY-MM-DD". */
export const dateOnly = <R extends boolean = true>(required: R = true as R) => ({
  type: String,
  required,
  validate: {
    validator: (v: unknown) => v == null || isDateOnly(v),
    message: "Expected a YYYY-MM-DD date",
  },
});

export const currency = { type: String, enum: CURRENCIES, required: true, default: "KES" };

export const ownerId = { type: String, required: true, index: true };

/**
 * Saved conversion of a foreign-currency amount to KES. Once saved it is not
 * recalculated; corrections go through an explicit audited action.
 */
export const fxSchema = new Schema(
  {
    rate: { type: String, required: true }, // decimal string, KES per 1 unit
    rateDate: dateOnly(),
    source: { type: String, required: true, maxlength: 200 },
    kesMinor: minor(true, undefined),
  },
  { _id: false },
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function model<S extends Schema<any>>(name: string, schema: S) {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as unknown as mongoose.Model<
    Nullish<mongoose.InferSchemaType<S>>
  >;
}

/** Optional schema paths may hold null in MongoDB; reflect that in types. */
export type Nullish<T> = { [K in keyof T]: undefined extends T[K] ? T[K] | null : T[K] };

export type Doc<S> = S & { _id: mongoose.Types.ObjectId; createdAt: Date; updatedAt: Date };

export type Id = mongoose.Types.ObjectId;
export const ObjectId = Schema.Types.ObjectId;
