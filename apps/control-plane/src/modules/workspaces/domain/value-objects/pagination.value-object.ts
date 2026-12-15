import { WorkspacesErrors } from "../errors/workspaces.errors.ts";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
// Security: bounds OFFSET, so one request can never make Postgres skip millions of rows.
const MAX_PAGE = 10_000;

/** Where a page sits in its list. */
export interface PageInfo {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

/** Which page of a list to read: `page` counts from 1, `limit` is the page size. */
export class Pagination {
  readonly page: number;
  readonly limit: number;

  private constructor(page: number, limit: number) {
    this.page = page;
    this.limit = limit;
  }

  static create(page: number | undefined, limit: number | undefined): Pagination {
    const checkedPage = page ?? 1;
    const checkedLimit = limit ?? DEFAULT_LIMIT;
    if (!Number.isInteger(checkedPage) || checkedPage < 1 || checkedPage > MAX_PAGE) {
      throw WorkspacesErrors.pageOutOfRange();
    }
    if (!Number.isInteger(checkedLimit) || checkedLimit < 1 || checkedLimit > MAX_LIMIT) {
      throw WorkspacesErrors.limitOutOfRange();
    }
    return new Pagination(checkedPage, checkedLimit);
  }

  /** How many rows the pages before this one hold. */
  get offset(): number {
    return (this.page - 1) * this.limit;
  }

  /** How many pages `totalItems` fill at this page size. */
  totalPages(totalItems: number): number {
    return Math.ceil(totalItems / this.limit);
  }

  pageInfo(totalItems: number): PageInfo {
    return {
      page: this.page,
      limit: this.limit,
      totalItems,
      totalPages: this.totalPages(totalItems),
    };
  }
}
