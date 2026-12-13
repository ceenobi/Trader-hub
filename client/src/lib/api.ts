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
      const { message } = error.response.data ?? {}
      throw new Error(message || 'Request failed', { cause: error })
    }
    throw new Error('Network error', { cause: error })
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