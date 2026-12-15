import { describe, expect, it } from "vitest";
import { isDomainError } from "@vetoflux/errors";
import { Pagination } from "./pagination.value-object.ts";

function detailsOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return isDomainError(error) ? { code: error.code, details: error.details } : error;
  }
  throw new Error("expected a throw");
}

describe("Pagination", () => {
  it("defaults to page 1 of 50", () => {
    const pagination = Pagination.create(undefined, undefined);

    expect(pagination.page).toBe(1);
    expect(pagination.limit).toBe(50);
    expect(pagination.offset).toBe(0);
  });

  it("skips the rows of the pages before this one", () => {
    expect(Pagination.create(3, 20).offset).toBe(40);
  });

  it.each([0, -1, 1.5, 10_001, Number.NaN])("refuses page %s", (page) => {
    expect(detailsOf(() => Pagination.create(page, 10))).toEqual({
      code: "VF_VALIDATION_FAILED",
      details: [{ field: "page", rule: "range" }],
    });
  });

  it.each([0, 101, 2.5, Number.NaN])("refuses limit %s", (limit) => {
    expect(detailsOf(() => Pagination.create(1, limit))).toEqual({
      code: "VF_VALIDATION_FAILED",
      details: [{ field: "limit", rule: "range" }],
    });
  });

  it("accepts the last allowed page and the largest limit", () => {
    expect(Pagination.create(10_000, 100).offset).toBe(999_900);
  });

  it("counts pages, rounding up, and none when there are no items", () => {
    expect(Pagination.create(1, 10).totalPages(0)).toBe(0);
    expect(Pagination.create(1, 10).totalPages(10)).toBe(1);
    expect(Pagination.create(1, 10).totalPages(11)).toBe(2);
  });

  it("describes the page with the total from the repository", () => {
    expect(Pagination.create(2, 10).pageInfo(25)).toEqual({
      page: 2,
      limit: 10,
      totalItems: 25,
      totalPages: 3,
    });
  });
});
