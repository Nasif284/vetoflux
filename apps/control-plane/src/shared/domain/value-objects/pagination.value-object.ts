import { SharedErrors } from "../errors/shared.errors.ts";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_PAGE = 10_000;

export interface IPageInfo {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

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
      throw SharedErrors.pageOutOfRange();
    }
    if (!Number.isInteger(checkedLimit) || checkedLimit < 1 || checkedLimit > MAX_LIMIT) {
      throw SharedErrors.limitOutOfRange();
    }
    return new Pagination(checkedPage, checkedLimit);
  }

  get offset(): number {
    return (this.page - 1) * this.limit;
  }

  totalPages(totalItems: number): number {
    return Math.ceil(totalItems / this.limit);
  }

  pageInfo(totalItems: number): IPageInfo {
    return {
      page: this.page,
      limit: this.limit,
      totalItems,
      totalPages: this.totalPages(totalItems),
    };
  }
}
