export interface IPageMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface IPage<T> {
  data: T[];
  meta: IPageMeta;
}

export interface IApiResponse<T> {
  statusCode: number;
  message: string;
  data?: T;
}

export interface IPaginatedApiResponse<T> {
  statusCode: number;
  message: string;
  data: T[];
  meta: IPageMeta;
}

export interface IApiErrorBody {
  code: string;
  ruleId: string | null;
  requestId: string;
  retryable: boolean;
  details?: { field: string; rule: string }[];
}

export interface IApiErrorResponse {
  statusCode: number;
  message: string;
  error: IApiErrorBody;
}
