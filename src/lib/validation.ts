import { z } from "zod";

// Pakistani mobile numbers: 03XXXXXXXXX or +923XXXXXXXXX
export const pkPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine(
    (v) => /^(\+92|0092|92|0)3\d{9}$/.test(v),
    "Enter a valid mobile number, e.g. 0300 1234567",
  );

export const checkoutSchema = z.object({
  name: z.string().trim().min(3, "Please enter your full name").max(80),
  phone: pkPhone,
  email: z.string().trim().pipe(z.email("Enter a valid email")).optional().or(z.literal("")),
  city: z.string({ error: "Please choose your city" }).trim().min(2, "Please choose your city"),
  address: z
    .string()
    .trim()
    .min(10, "Please enter your full address with house and street")
    .max(300),
  notes: z.string().trim().max(300).optional(),
  // variant: the id of the size / colour option chosen on the product page (products with options only).
  items: z
    .array(
      z.object({
        slug: z.string(),
        qty: z.number().int().min(1).max(50),
        variant: z.string().max(40).optional(),
      }),
    )
    .min(1, "Your cart is empty")
    .max(50),
  // Transaction ID of the advance payment (only asked from customers who returned an order before).
  advanceRef: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9-]{6,30}$/,
      "Enter the transaction ID from your JazzCash, Easypaisa or bank receipt",
    )
    .optional()
    .or(z.literal("")),
});

export type CheckoutInput = z.input<typeof checkoutSchema>;

const password = z.string().min(8, "Use at least 8 characters").max(100);

export const registerSchema = z.object({
  name: z.string().trim().min(3, "Please enter your full name").max(80),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email")),
  phone: pkPhone,
  password,
});

export const loginSchema = z.object({
  login: z.string().trim().min(3, "Enter your email or mobile number"),
  password: z.string().min(1, "Enter your password"),
});

export const profileSchema = z.object({
  name: z.string().trim().min(3, "Please enter your full name").max(80),
  phone: pkPhone,
  city: z.string().trim().max(60).optional().or(z.literal("")),
  address: z.string().trim().max(300).optional().or(z.literal("")),
});

const optionalMoney = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.coerce.number().int().min(0).max(10_000_000).nullable(),
);

export const productInputSchema = z.object({
  name: z.string().trim().min(3, "Enter the product name").max(120),
  category: z.string().trim().min(1, "Choose a category"),
  supplier: z.string().trim().min(1, "Choose a supplier"),
  supplierSku: z.string().trim().max(60).optional(),
  cost: optionalMoney,
  price: z.coerce
    .number({ error: "Enter the price" })
    .int()
    .min(1, "Enter the price")
    .max(10_000_000),
  compareAt: optionalMoney,
  stock: z.coerce.number({ error: "Enter the stock" }).int().min(0).max(100_000),
  description: z
    .string()
    .trim()
    .min(10, "Write a short description (at least 10 characters)")
    .max(3000),
  highlights: z.array(z.string().trim().min(1).max(120)).max(8),
  tags: z.array(z.enum(["trending", "deal", "new"])).max(3),
  scroll3d: z.boolean(),
  published: z.boolean(),
  needsCustomization: z.boolean().optional(),
  shortlisted: z.boolean().optional(),
});

// ───────────── shared pieces for API routes, server actions and URL parameters ─────────────

/** A product slug (lowercase letters, digits, dashes; a few old HHC list slugs also have "_"). */
export const slugSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9_-]{1,300}$/, "Unknown product");
/** IDs made with crypto.randomUUID() (photos, videos, reviews, review photos). */
export const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
/** Order numbers like CW-7KQ2MX (newOrderId), case-insensitive. */
export const orderIdSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^CW-[A-Z0-9]{4,12}$/, "Enter the order number, e.g. CW-7KQ2MX");

/** /track-order?id=&phone= */
export const trackOrderSchema = z.object({ id: orderIdSchema, phone: pkPhone });

/** POST /api/reviews (multipart form fields; the photos are checked separately). */
export const reviewInputSchema = z.object({
  slug: slugSchema,
  rating: z.coerce
    .number({ error: "Choose a star rating." })
    .int("Choose a star rating.")
    .min(1, "Choose a star rating.")
    .max(5, "Choose a star rating."),
  comment: z
    .string()
    .trim()
    .min(3, "Write a comment (up to 2000 characters).")
    .max(2000, "Write a comment (up to 2000 characters)."),
});

/** POST /admin/api/hhc/bulk */
export const bulkImportSchema = z.object({ slug: slugSchema });

/** GET /admin/api/hhc/search?q=&page=&sort= */
export const hhcSearchSchema = z.object({
  q: z.string().trim().max(80).catch(""),
  page: z.coerce.number().int().min(1).max(500).catch(1),
  sort: z.enum(["price", "new"]).optional().catch(undefined),
});

/** GET /admin/api/media/upscale?limit=&after= */
export const upscaleQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).catch(50),
  after: z.string().max(80).catch(""),
});

/** Admin server actions (forms on /admin pages). */
export const orderStatusSchema = z.enum([
  "placed",
  "confirmed",
  "dispatched",
  "delivered",
  "returned",
  "cancelled",
]);
export const adminOrderStatusForm = z.object({ id: orderIdSchema, status: orderStatusSchema });
export const adminOrderForm = z.object({
  id: orderIdSchema,
  city: z.string().trim().max(60).optional(),
});
export const adminAdvanceForm = z.object({
  id: orderIdSchema,
  decision: z.enum(["paid", "rejected"]),
});
export const adminReviewStatusForm = z.object({
  id: uuidSchema,
  status: z.enum(["pending", "approved", "rejected"]),
  slug: slugSchema.optional().catch(undefined),
});
export const adminReviewDeleteForm = z.object({
  id: uuidSchema,
  slug: slugSchema.optional().catch(undefined),
});
// The textarea has maxLength 500, but browsers send line breaks as \r\n, so cut rather than reject.
export const advanceAccountsForm = z.object({
  accounts: z.string().transform((s) => s.trim().slice(0, 500)),
});

/** FormData → plain object of its text fields (files are left out), for schema.safeParse. */
export function formFields(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** URLSearchParams → plain object (first value of each key). */
export function queryFields(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) if (!(k in out)) out[k] = v;
  return out;
}
