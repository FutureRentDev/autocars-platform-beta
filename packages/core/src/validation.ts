import { z } from "zod";

export const provinces = [
  "Gauteng",
  "Western Cape",
  "KwaZulu-Natal",
  "Eastern Cape",
  "Free State",
  "Limpopo",
  "Mpumalanga",
  "North West",
  "Northern Cape",
] as const;
export const bodyTypes = [
  "SUV",
  "Hatchback",
  "Sedan",
  "Bakkie",
  "Coupé",
  "Convertible",
  "MPV",
  "Van",
  "Wagon",
] as const;
export const fuels = ["Petrol", "Diesel", "Hybrid", "Electric"] as const;
const transmissions = ["Automatic", "Manual"] as const;

const phoneMessage = "Enter a valid phone number, for example 0872650918.";
const validPhone = (value: string) =>
  value.length <= 30 &&
  /^(?:0|\+27|0027)[1-9]\d{8}$/.test(value.replace(/[\s().-]/g, ""));

const phone = z.string(phoneMessage).trim().refine(validPhone, phoneMessage);
const email = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email("Enter a valid email address."))
  .transform((value) => value.toLowerCase());
const currentPassword = z.string().min(1, "Enter your password.").max(128);
const password = z
  .string()
  .min(12, "Use a password with at least 12 characters.")
  .max(128);
const name = z.string().trim().min(2).max(100);
const city = z.string().trim().min(2).max(100);
const province = z.enum(provinces);
const token = z.string().min(20, "Open a valid link from your email.").max(200);

export const enquirySchema = z.object({
  name,
  email,
  phone,
  message: z.string().trim().min(10).max(2000),
  consent: z.literal(
    true,
    "Confirm that we may share your contact details with the seller.",
  ),
});

export const listingSchema = z.object({
  make: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(80),
  variant: z.string().trim().max(120).default(""),
  year: z
    .number()
    .int()
    .min(1900)
    .max(new Date().getFullYear() + 1),
  price: z.number().int().min(1000).max(100000000),
  mileage: z.number().int().min(0).max(3000000),
  bodyType: z.enum(bodyTypes),
  fuel: z.enum(fuels),
  transmission: z.enum(transmissions),
  province,
  city,
  description: z.string().trim().min(30).max(6000),
  images: z
    .array(
      z
        .string()
        .regex(
          /^\/uploads\/[a-f0-9-]+\.webp$/,
          "Choose photos uploaded to your account.",
        ),
    )
    .min(1, "Add at least one photo.")
    .max(12, "Choose up to 12 photos."),
  sellerName: z.string().trim().min(2).max(120),
  phone,
  greatValue: z.boolean().default(false),
});

const wholeNumberInput = z
  .string()
  .trim()
  .regex(/^\d+$/, "Enter a whole number.")
  .transform(Number);
export const listingFormSchema = listingSchema.extend({
  year: wholeNumberInput.pipe(listingSchema.shape.year),
  price: wholeNumberInput.pipe(listingSchema.shape.price),
  mileage: wholeNumberInput.pipe(listingSchema.shape.mileage),
});
export const listingVehicleStep = listingFormSchema.pick({
  make: true,
  model: true,
  variant: true,
  year: true,
  price: true,
  mileage: true,
  bodyType: true,
  fuel: true,
  transmission: true,
});
export const listingPhotosStep = listingFormSchema.pick({
  images: true,
  description: true,
});

export const businessSchema = z.object({
  businessName: z.string().trim().min(2).max(150),
  registrationNumber: z.string().trim().max(80).default(""),
  contactName: name,
  phone,
  province,
  city,
  website: z
    .string()
    .trim()
    .max(250)
    .refine(
      (value) =>
        !value ||
        (z.url().safeParse(value).success && /^https?:\/\//i.test(value)),
      "Enter a website address starting with https:// or leave it blank.",
    )
    .default(""),
  message: z.string().trim().max(2000).default(""),
  contactConsent: z.literal(
    true,
    "Confirm that AutoCars may contact you about this application.",
  ),
});

export const authForms = {
  register: z
    .object({
      name,
      email,
      password,
      consent: z.literal(
        true,
        "Accept the privacy notice and marketplace terms.",
      ),
      accountType: z.enum(["customer", "business"]).default("customer"),
      business: businessSchema.optional(),
    })
    .refine((value) => value.accountType !== "business" || !!value.business, {
      message: "Add your business contact details.",
      path: ["business"],
    }),
  login: z.object({ email, password: currentPassword }),
  forgot: z.object({ email }),
  reset: z.object({ token, password }),
};
export const tokenSchema = z.object({ token });
export const staffInviteSchema = z.object({ name, email }).strict();
export const deleteAccountSchema = z.object({ password: currentPassword });
export const reportReasons = [
  "Harassment or threats",
  "Scam or misleading content",
  "Offensive or inappropriate content",
  "Personal information or impersonation",
  "Other",
] as const;
export const marketplaceConduct =
  "Use AutoCars respectfully. Harassment, threats, hate or sexual content, scams, impersonation, spam, and sharing someone else’s private information are prohibited. AutoCars may remove content and suspend accounts that break these rules.";
export const reportFormSchema = z.object({
  reason: z.enum(reportReasons, "Choose a reason for this report."),
  details: z
    .string()
    .trim()
    .max(500, "Use 500 characters or fewer.")
    .default(""),
});
export const reportSchema = reportFormSchema
  .extend({
    kind: z.enum(["listing", "message", "user"]),
    messageId: z.string().min(1).max(100).optional(),
  })
  .strict();
export const chatMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "Enter a message.")
    .max(2000, "Keep your message to 2,000 characters or fewer."),
});

export const profileSchema = z
  .object({
    name: name.optional(),
    phone: z
      .string()
      .trim()
      .refine(
        (value) => !value || validPhone(value),
        `${phoneMessage} You can also leave it blank.`,
      )
      .optional(),
    city: z.string().trim().max(100).optional(),
    province: z.union([province, z.literal("")]).optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Enter your profile details.",
  );

const wholeNumberFilter = z
  .string()
  .trim()
  .max(12)
  .regex(/^\d*$/, "Enter a whole number or leave this field blank.")
  .optional();
export const filterSchema = z
  .object({
    q: z.string().trim().max(150).optional(),
    make: z.string().trim().max(60).optional(),
    bodyType: z.string().max(30).optional(),
    province: z.string().max(30).optional(),
    fuel: z.string().max(30).optional(),
    transmission: z.string().max(30).optional(),
    minPrice: wholeNumberFilter,
    maxPrice: wholeNumberFilter,
    minYear: wholeNumberFilter,
    maxMileage: wholeNumberFilter,
    greatValue: z.enum(["", "true", "1"]).optional(),
    sort: z
      .enum(["newest", "price-asc", "price-desc", "mileage", "year"])
      .optional(),
    page: z.string().max(6).regex(/^\d*$/).optional(),
  })
  .refine(
    ({ minPrice, maxPrice }) =>
      !minPrice || !maxPrice || Number(minPrice) <= Number(maxPrice),
    {
      path: ["maxPrice"],
      message: "Enter a maximum price at least as high as the minimum price.",
    },
  );
export const searchNameSchema = z.string().trim().min(1).max(100);

const decimalInput = (value: unknown) => {
  if (typeof value !== "string") return value;
  const text = value.trim();
  return /^\d+(?:[.,]\d+)?$/.test(text)
    ? Number(text.replace(",", "."))
    : value;
};
const optionalDecimalInput = (value: unknown) =>
  typeof value === "string" && !value.trim() ? 0 : decimalInput(value);
export const financeSchema = z
  .object({
    price: z.preprocess(decimalInput, z.number().min(1000).max(100000000)),
    deposit: z.preprocess(optionalDecimalInput, z.number().min(0)),
    rate: z.preprocess(decimalInput, z.number().min(0).max(40)),
    months: z.preprocess(decimalInput, z.literal([12, 24, 36, 48, 60, 72, 84])),
    balloon: z.preprocess(optionalDecimalInput, z.number().min(0).max(35)),
  })
  .refine(({ deposit, price }) => deposit <= price, {
    path: ["deposit"],
    message: "Enter a deposit no higher than the vehicle price.",
  });

const fieldLabels: Record<string, string> = {
  q: "search text",
  name: "name",
  email: "email address",
  phone: "phone number",
  make: "make",
  model: "model",
  variant: "variant",
  year: "year",
  price: "asking price",
  mileage: "mileage",
  bodyType: "body type",
  fuel: "fuel type",
  transmission: "transmission",
  province: "province",
  city: "city or town",
  description: "description",
  images: "photos",
  sellerName: "seller name",
  rate: "annual interest rate",
  deposit: "deposit",
  months: "loan term",
  balloon: "balloon percentage",
  password: "password",
  businessName: "business name",
  contactName: "contact person",
  registrationNumber: "registration number",
  website: "website",
  message: "message",
  body: "message",
  status: "status",
  token: "link",
  minPrice: "minimum price",
  maxPrice: "maximum price",
  minYear: "starting year",
  maxMileage: "maximum mileage",
  sort: "sort option",
  reason: "reason",
} as const;

export function validationFeedback(error: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  const messages = new Set<string>();
  for (const issue of error.issues) {
    const path = issue.path.join(".");
    const field = String(issue.path.at(-1) || "");
    const label = fieldLabels[field];
    let message = issue.message;
    if (/^(Invalid |Too (?:small|big):|Unrecognized key)/.test(message)) {
      if (!path || !label)
        message = "Check the information you entered and try again.";
      else if (issue.code === "too_small" || issue.code === "too_big") {
        const amount =
          issue.code === "too_small" ? issue.minimum : issue.maximum;
        const limit = issue.code === "too_small" ? "at least" : "at most";
        message =
          issue.origin === "string"
            ? `Enter ${limit} ${amount} characters for the ${label}.`
            : `Enter a ${label} of ${limit} ${amount}.`;
      } else if (issue.code === "invalid_value") {
        message = `Choose a valid ${label}.`;
      } else {
        message = `Enter a valid ${label}.`;
      }
    }
    if (path && !Object.hasOwn(fieldErrors, path)) fieldErrors[path] = message;
    messages.add(message);
  }
  return {
    fieldErrors,
    message:
      Array.from(messages).join(" ") ||
      "Check the information you entered and try again.",
  };
}
