// zohoDcCategory: extract a product category from a Zoho delivery challan across the
// shapes orgs use (custom_fields[], cf_* keys, plain category), so the DC sync can
// capture it into zoho_delivery_challans.category.
import { describe, it, expect } from "vitest";
import { zohoDcCategory } from "../src/index";

describe("zohoDcCategory", () => {
  it("reads custom_fields whose label/api_name contains 'categor'", () => {
    expect(zohoDcCategory({ custom_fields: [{ label: "Product Category", value: "Pantry" }] })).toBe("Pantry");
    expect(zohoDcCategory({ custom_fields: [{ api_name: "cf_category", value: "Water" }] })).toBe("Water");
    expect(zohoDcCategory({ custom_fields: [{ label: "Notes", value: "x" }, { label: "Category", value_formatted: "Detox" }] })).toBe("Detox");
  });
  it("reads cf_* and plain category keys", () => {
    expect(zohoDcCategory({ cf_category: "Fruit" })).toBe("Fruit");
    expect(zohoDcCategory({ cf_product_category: "Stationary" })).toBe("Stationary");
    expect(zohoDcCategory({ category: "Detox" })).toBe("Detox");
    expect(zohoDcCategory({ category_name: "Pantry" })).toBe("Pantry");
  });
  it("returns '' when no category is present", () => {
    expect(zohoDcCategory({})).toBe("");
    expect(zohoDcCategory(null)).toBe("");
    expect(zohoDcCategory({ custom_fields: [{ label: "Notes", value: "x" }] })).toBe("");
  });
});
