import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@dz/shared';
import type { z } from 'zod';

import { ApiError } from './errors';

export const REQUEST_TIMEOUT_MS = 15_000;

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface ApiRequestOptions<
  TResponse extends z.ZodType,
  TRequest extends z.ZodType = z.ZodUnknown,
> {
  method: Method;
  path: string;
  // Only types the body: the API validates it.
  request?: TRequest;
  body?: z.input<TRequest>;
  response: TResponse;
  // The signal TanStack Query passes to the query function.
  signal?: AbortSignal;
}

// In production the API already validates what it sends (E1-03), so the browser does not pay for
// it twice.
function validatesResponses(): boolean {
  return import.meta.env.DEV || import.meta.env.MODE === 'test';
}

function assertSameOriginPath(path: string) {
  if (path.startsWith('/') && !path.startsWith('//')) return;
  throw new Error(`API path must start with a single "/": ${path}`);
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

function parseResponse<TResponse extends z.ZodType>(
  schema: TResponse,
  data: unknown,
  label: string,
): z.output<TResponse> {
  if (!validatesResponses()) return data as z.output<TResponse>;
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  throw new Error(
    `Response of ${label} does not match its schema. ${describeIssues(parsed.error)}`,
  );
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function send(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    return await fetch(path, {
      ...init,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    // The caller gave up (a query was cancelled): not a failure to report.
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'NETWORK_ERROR');
  }
}

export async function apiRequest<
  TResponse extends z.ZodType,
  TRequest extends z.ZodType = z.ZodUnknown,
>(options: ApiRequestOptions<TResponse, TRequest>): Promise<z.output<TResponse>> {
  const { method, path, body, response: schema, signal } = options;
  assertSameOriginPath(path);
  const label = `${method} ${path}`;

  if (validatesResponses() && options.request && body !== undefined) {
    const parsed = options.request.safeParse(body);
    if (!parsed.success) {
      throw new Error(
        `Body of ${label} does not match its schema. ${describeIssues(parsed.error)}`,
      );
    }
  }

  const headers = new Headers({ Accept: 'application/json' });
  if (method !== 'GET') headers.set(CSRF_HEADER, CSRF_HEADER_VALUE);
  if (body !== undefined) headers.set('Content-Type', 'application/json');

  const response = await send(
    path,
    {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    signal,
  );

  let data: unknown;
  try {
    data = await readJson(response);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'NETWORK_ERROR');
  }

  if (!response.ok) throw ApiError.fromResponseBody(response.status, data);
  // A 2xx that is not JSON (for example an HTML page from a proxy) is not the API answering.
  if (response.status !== 204 && data === undefined) {
    throw new ApiError(response.status, 'SERVICE_UNAVAILABLE');
  }
  return parseResponse(schema, data, label);
}

type ReadOptions<TResponse extends z.ZodType> = Pick<
  ApiRequestOptions<TResponse>,
  'response' | 'signal'
>;
type WriteOptions<TResponse extends z.ZodType, TRequest extends z.ZodType> = Omit<
  ApiRequestOptions<TResponse, TRequest>,
  'method' | 'path'
>;

export function get<TResponse extends z.ZodType>(path: string, options: ReadOptions<TResponse>) {
  return apiRequest({ ...options, method: 'GET', path });
}

export function post<TResponse extends z.ZodType, TRequest extends z.ZodType = z.ZodUnknown>(
  path: string,
  options: WriteOptions<TResponse, TRequest>,
) {
  return apiRequest({ ...options, method: 'POST', path });
}

export function put<TResponse extends z.ZodType, TRequest extends z.ZodType = z.ZodUnknown>(
  path: string,
  options: WriteOptions<TResponse, TRequest>,
) {
  return apiRequest({ ...options, method: 'PUT', path });
}

export function del<TResponse extends z.ZodType, TRequest extends z.ZodType = z.ZodUnknown>(
  path: string,
  options: WriteOptions<TResponse, TRequest>,
) {
  return apiRequest({ ...options, method: 'DELETE', path });
}
