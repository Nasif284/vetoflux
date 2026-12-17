export interface PageMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

export interface ApiResponse<T> {
  statusCode: number;
  message: string;
  data?: T;
}

export interface PaginatedApiResponse<T> {
  statusCode: number;
  message: string;
  data: T[];
  meta: PageMeta;
}

export interface ApiErrorBody {
  code: string;
  ruleId: string | null;
  requestId: string;
  retryable: boolean;
  details?: { field: string; rule: string }[];
}

export interface ApiErrorResponse {
  statusCode: number;
  message: string;
  error: ApiErrorBody;
}
