import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ApiError,
  authForms,
  businessSchema,
  chatMessageSchema,
  enquirySchema,
  filterSchema,
  financeSchema,
  listingFormSchema,
  parseForm,
  profileSchema,
} from "@autocars/core";
import { buildApp } from "../src/app";

const enquiry = {
  name: " Test Buyer ",
  email: " BUYER@example.com ",
  phone: "0872650918",
  message: "Can I come see the car this weekend?",
  consent: true,
};
const phoneHelp = "Enter a valid phone number, for example 0872650918.";

test("contact forms share South African phone validation and readable field messages", () => {
  for (const phone of [
    "0872650918",
    "087 265 0918",
    "+27 87 265 0918",
    "0027872650918",
    "0115550100",
  ]) {
    const parsed = parseForm(enquirySchema, { ...enquiry, phone });
    assert.equal(parsed.name, "Test Buyer");
    assert.equal(parsed.email, "buyer@example.com");
    assert.equal(parsed.phone, phone);
  }
  for (const phone of [
    "",
    "087265091",
    "08726509188",
    "1234567890",
    "087ABC0918",
    "0000000000",
    "----------",
  ]) {
    assert.throws(
      () => parseForm(enquirySchema, { ...enquiry, phone }),
      (error) =>
        error instanceof ApiError && error.fieldErrors.phone === phoneHelp,
    );
  }
  assert.throws(
    () =>
      parseForm(enquirySchema, {
        ...enquiry,
        email: "broken",
        message: "hi",
        consent: false,
      }),
    (error) =>
      error instanceof ApiError &&
      ["email", "message", "consent"].every((key) =>
        Boolean(error.fieldErrors[key]),
      ) &&
      !/syntax|regex|invalid string|pattern/i.test(error.message),
  );
  assert.equal(parseForm(profileSchema, { phone: "" }).phone, "");
  assert.throws(() => parseForm(profileSchema, { phone: "..." }), /0872650918/);
  assert.throws(
    () =>
      parseForm(businessSchema, {
        businessName: "Test Motors",
        contactName: "Jane Smith",
        phone: "bad",
        province: "Gauteng",
        city: "Pretoria",
        website: "ftp://example.com",
        contactConsent: false,
      }),
    (error) =>
      error instanceof ApiError &&
      error.fieldErrors.phone === phoneHelp &&
      !!error.fieldErrors.website &&
      !!error.fieldErrors.contactConsent,
  );
});

test("listing, sign-in, search, chat and finance enforce valid input boundaries", () => {
  const listing = {
    make: "Toyota",
    model: "Corolla",
    year: "2020",
    price: "120000",
    mileage: "0",
    bodyType: "Sedan",
    fuel: "Petrol",
    transmission: "Manual",
    province: "Gauteng",
    city: "Pretoria",
    description: "Well-maintained vehicle with full service records.",
    images: ["/uploads/fd74a7f2-9883-4836-9b44-ffc5f2d6a930.webp"],
    sellerName: "Test Seller",
    phone: "0872650918",
  };
  assert.equal(parseForm(listingFormSchema, listing).mileage, 0);
  for (const [field, value] of [
    ["price", "1e5"],
    ["mileage", ""],
    ["year", "2020.5"],
    ["images", []],
    ["description", "too short"],
  ] as const) {
    assert.throws(
      () => parseForm(listingFormSchema, { ...listing, [field]: value }),
      (error) => error instanceof ApiError && !!error.fieldErrors[field],
    );
  }
  assert.throws(
    () =>
      parseForm(authForms.login, { email: "user@example.com", password: "" }),
    /Enter your password/,
  );
  assert.throws(
    () => parseForm(authForms.reset, { token: "invalid", password: "short" }),
    /at least 12 characters/,
  );
  assert.throws(
    () => parseForm(chatMessageSchema, { body: "   " }),
    /Enter a message/,
  );
  assert.throws(
    () => parseForm(chatMessageSchema, { body: "a".repeat(2001) }),
    /2,000 characters/,
  );
  assert.throws(
    () => parseForm(filterSchema, { minPrice: "200000", maxPrice: "100000" }),
    /maximum price/,
  );
  assert.throws(
    () => parseForm(filterSchema, { maxMileage: "10.5" }),
    /whole number/,
  );
  assert.equal(
    parseForm(filterSchema, { greatValue: "", q: " Corolla " }).q,
    "Corolla",
  );
  const finance = {
    price: "120000",
    deposit: "",
    rate: "11,75",
    months: "72",
    balloon: "",
  };
  assert.equal(parseForm(financeSchema, finance).rate, 11.75);
  assert.throws(
    () => parseForm(financeSchema, { ...finance, deposit: "120001" }),
    /deposit no higher/,
  );
  assert.throws(
    () => parseForm(financeSchema, { ...finance, rate: "-1" }),
    /annual interest rate/,
  );
});

test("malformed JSON produces a friendly response instead of parser details", async () => {
  const { app } = await buildApp({ dataDir: ":memory:", logger: false });
  try {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "content-type": "application/json" },
      payload: '{"email":',
    });
    assert.equal(res.statusCode, 400);
    assert.equal(
      res.json().message,
      "We couldn’t read the information sent. Please try again.",
    );
  } finally {
    await app.close();
  }
});
