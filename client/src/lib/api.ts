import type { ApiSuccessResponse } from '@/types';
import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1'

/** The API path prefix, also used for non-axios transports like EventSource. */
export const API_BASE_URL = BASE_URL

export const axiosClient = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

/** An API failure that keeps the HTTP status alongside the server message. */
export class ApiError extends Error {
  status: number
  details?: unknown
  constructor(message: string, status: number, cause?: unknown, details?: unknown) {
    super(message, { cause })
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

/**
 * Fired when a write is blocked because the tenant's subscription is inactive.
 * The root layout listens for it and shows the dedicated plan-ended route.
 */
export const SUBSCRIPTION_INACTIVE_EVENT = 'ownashop:subscription-inactive'

const isSubscriptionInactive = (status: number, message: string) =>
  status === 403 && /subscription is no longer active/i.test(message)

async function request<TBody = undefined>(
  method: string,
  path: string,
  body?: unknown
): Promise<ApiSuccessResponse<TBody>> {
  try {
    const response = await axiosClient.request({
      method,
      url: path,
      data: body,
    })
    return response.data
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      const data = (error.response.data ?? {}) as {
        message?: string
        details?: unknown
      }
      const text = data.message || 'Request failed'
      const status = error.response.status
      if (isSubscriptionInactive(status, text)) {
        window.dispatchEvent(new Event(SUBSCRIPTION_INACTIVE_EVENT))
      }
      throw new ApiError(text, status, error, data.details)
    }
    throw new ApiError('Network error', 0, error)
  }
}

async function requestBlob(path: string): Promise<Blob> {
  try {
    const response = await axiosClient.get(path, { responseType: 'blob' })
    return response.data as Blob
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      // Error bodies arrive as blobs too; try to recover the JSON message.
      const data: unknown = error.response.data
      let message = 'Request failed'
      if (data instanceof Blob) {
        try {
          const parsed = JSON.parse(await data.text()) as { message?: string }
          message = parsed.message ?? message
        } catch {
          // Keep the generic message.
        }
      } else if (typeof data === 'object' && data && 'message' in data) {
        message = String((data as { message?: unknown }).message ?? message)
      }
      throw new Error(message, { cause: error })
    }
    throw new Error('Network error', { cause: error })
  }
}

export const api = {
  get: <TBody = undefined>(path: string) => request<TBody>('GET', path),
  post: <TBody = undefined>(path: string, body: unknown) => request<TBody>('POST', path, body),
  patch: <TBody = undefined>(path: string, body: unknown) => request<TBody>('PATCH', path, body),
  delete: <TBody = undefined>(path: string, body?: unknown) =>
    request<TBody>('DELETE', path, body),
  download: (path: string) => requestBlob(path),
}