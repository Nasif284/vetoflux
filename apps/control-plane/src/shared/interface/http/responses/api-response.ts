/** Position of one page in a list: `page` counts from 1. */
export interface PageMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

/** What a list presenter returns; the envelope interceptor adds `statusCode` and `message`. */
export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

/** Every successful answer; `data` is absent when the route has nothing to return. */
export interface ApiResponse<T> {
  statusCode: number;
  message: string;
  data?: T;
}

/** A successful list answer. */
export interface PaginatedApiResponse<T> {
  statusCode: number;
  message: string;
  data: T[];
  meta: PageMeta;
}

/** The machine-readable part of an error answer. */
export interface ApiErrorBody {
  code: string;
  ruleId: string | null;
  requestId: string;
  retryable: boolean;
  details?: { field: string; rule: string }[];
}

/** Every error answer. */
export interface ApiErrorResponse {
  statusCode: number;
  message: string;
  error: ApiErrorBody;
}
