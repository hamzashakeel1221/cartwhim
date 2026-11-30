import { describe, expect, it } from "vitest";
import {
  optionAxes,
  parseOptionName,
  shortOptionNames,
  stripOptionName,
  variantLabel,
  type Variant,
} from "@/lib/variant-options";

describe("shortOptionNames", () => {
  it("drops the product title HHC puts before each option", () => {
    expect(
      shortOptionNames(["Abaya With Adjustable Belt - Black", "Abaya With Adjustable Belt - Blue"]),
    ).toEqual(["Black", "Blue"]);
  });
  it("keeps shared digits that belong to the option", () => {
    expect(shortOptionNames(["Jeans - 34", "Jeans - 36"])).toEqual(["34", "36"]);
  });
  it("is not fooled by separators inside the title", () => {
    expect(
      shortOptionNames(["Tee (Cotton / Summer) - Red", "Tee (Cotton / Summer) - Green"]),
    ).toEqual(["Red", "Green"]);
  });
  it("uses what follows the last ' - ' for a single option", () => {
    expect(shortOptionNames(["Waterproof Mattress Protector - Blue"])).toEqual(["Blue"]);
    expect(shortOptionNames(["Plain name"])).toEqual(["Plain name"]);
  });
  it("keeps the full names when cutting would make two options the same", () => {
    const names = ["A - x", "A - x"];
    expect(shortOptionNames(names)).toEqual(names);
  });
  it("handles an empty list and squashes spaces", () => {
    expect(shortOptionNames([])).toEqual([]);
    expect(shortOptionNames(["  Cap  -  Red ", "Cap - Black"])).toEqual(["Red", "Black"]);
  });
});

describe("parseOptionName", () => {
  it.each([
    ["Black / XL", { color: "Black", size: "XL" }],
    ["XL", { size: "XL" }],
    ["Large", { size: "Large" }],
    ["free size", { size: "Free size" }],
    ["Color: Red, Size: M", { color: "Red", size: "M" }],
    ["Black-XL", { color: "Black", size: "XL" }],
    ["Off-White", { color: "Off-White" }],
    ["7-8Y", { size: "7-8Y" }],
    ["Leopard / XL", { color: "Leopard", size: "XL" }],
    ["72x78", { size: "72x78" }],
    ["Pack of 3", { size: "Pack of 3" }],
    ["Blue", { color: "Blue" }],
    ["Something else", {}],
    ["", {}],
  ])("%s", (name, want) => {
    expect(parseOptionName(name)).toEqual(want);
  });
});

describe("optionAxes", () => {
  const v = (id: string, color?: string, size?: string): Variant => ({
    id,
    name: id,
    color,
    size,
    price: 100,
    stock: 1,
  });
  it("shows colour and size rows when every combination is one option", () => {
    expect(optionAxes([v("1", "Red", "M"), v("2", "Red", "L"), v("3", "Blue", "M")])).toEqual({
      mode: "axes",
      colors: ["Red", "Blue"],
      sizes: ["M", "L"],
    });
  });
  it("shows just colours when there are no sizes", () => {
    expect(optionAxes([v("1", "Red"), v("2", "Blue")])).toEqual({
      mode: "axes",
      colors: ["Red", "Blue"],
      sizes: [],
    });
  });
  it("falls back to a list when a combination repeats, info is missing, or there is one option", () => {
    expect(optionAxes([v("1", "Red", "M"), v("2", "red", "m")])).toEqual({ mode: "list" });
    expect(optionAxes([v("1"), v("2")])).toEqual({ mode: "list" });
    expect(optionAxes([v("1", "Red")])).toEqual({ mode: "list" });
  });
  it("de-duplicates values ignoring case", () => {
    const axes = optionAxes([v("1", "Red", "M"), v("2", "red", "L")]);
    expect(axes).toEqual({ mode: "axes", colors: ["Red"], sizes: ["M", "L"] });
  });
});

describe("variantLabel and stripOptionName", () => {
  it("labels with colour / size when both are known, else the name", () => {
    expect(variantLabel({ name: "x", color: "Red", size: "M" })).toBe("Red / M");
    expect(variantLabel({ name: "Blue", color: "Blue" })).toBe("Blue");
  });
  it("removes the option name the old import appended", () => {
    expect(stripOptionName("Hoodie (Black / XL)", "Black / XL")).toBe("Hoodie");
    expect(stripOptionName("Hoodie", "Black")).toBe("Hoodie");
    expect(stripOptionName("Hoodie (Black)", undefined)).toBe("Hoodie (Black)");
  });
  it("handles a name the old import cut at 120 characters", () => {
    const base = "x".repeat(110);
    const cut = `${base} (Black / X`.slice(0, 120);
    expect(stripOptionName(cut, "Black / XL")).toBe(base);
  });
});
