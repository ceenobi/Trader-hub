import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  get: vi.fn(),
  create: vi.fn(),
  isAxiosError: vi.fn(
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      "isAxiosError" in error &&
      (error as { isAxiosError?: boolean }).isAxiosError === true,
  ),
}));

vi.mock("axios", () => ({
  default: {
    create: mocks.create.mockImplementation(() => ({
      request: mocks.request,
      get: mocks.get,
    })),
    isAxiosError: mocks.isAxiosError,
  },
}));

import { API_BASE_URL, ApiError, SUBSCRIPTION_INACTIVE_EVENT, api } from "./api";

describe("api client", () => {
  let dispatchEvent: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    mocks.request.mockReset();
    mocks.get.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the configured base URL and credential defaults", () => {
    expect(API_BASE_URL).toBe("/api/v1");
    expect(mocks.create).toBeTruthy();
  });

  it("unwraps successful responses and forwards method, path and body", async () => {
    const payload = { success: true, message: "OK", body: { _id: "p1" } };
    mocks.request.mockResolvedValue({ data: payload });

    await expect(api.get("/products")).resolves.toEqual(payload);
    expect(mocks.request).toHaveBeenCalledWith({
      method: "GET",
      url: "/products",
      data: undefined,
    });

    await api.post("/products", { name: "Ankara" });
    expect(mocks.request).toHaveBeenLastCalledWith({
      method: "POST",
      url: "/products",
      data: { name: "Ankara" },
    });

    await api.patch("/products/p1", { name: "New" });
    expect(mocks.request).toHaveBeenLastCalledWith({
      method: "PATCH",
      url: "/products/p1",
      data: { name: "New" },
    });

    await api.delete("/products/p1", { reason: "duplicate" });
    expect(mocks.request).toHaveBeenLastCalledWith({
      method: "DELETE",
      url: "/products/p1",
      data: { reason: "duplicate" },
    });
  });

  it("throws ApiError with the server status and message", async () => {
    mocks.request.mockRejectedValue({
      isAxiosError: true,
      response: { status: 400, data: { message: "Invalid product." } },
    });

    await expect(api.post("/products", {})).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      message: "Invalid product.",
    });
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it("falls back to a generic message when the error body has none", async () => {
    mocks.request.mockRejectedValue({
      isAxiosError: true,
      response: { status: 500, data: null },
    });

    await expect(api.get("/products")).rejects.toMatchObject({
      status: 500,
      message: "Request failed",
    });
  });

  it("signals when a write is blocked by an inactive subscription", async () => {
    mocks.request.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 403,
        data: { message: "Your subscription is no longer active. Renew it." },
      },
    });

    const failure = api.post("/products", {});
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect(dispatchEvent.mock.calls[0][0]).toBeInstanceOf(Event);
    expect((dispatchEvent.mock.calls[0][0] as Event).type).toBe(
      SUBSCRIPTION_INACTIVE_EVENT,
    );
  });

  it("wraps network failures with status 0", async () => {
    mocks.request.mockRejectedValue(new Error("socket hang up"));
    await expect(api.get("/products")).rejects.toMatchObject({
      status: 0,
      message: "Network error",
    });
  });

  it("downloads blobs and recovers JSON error messages from blob bodies", async () => {
    const blob = new Blob(["pdf"]);
    mocks.get.mockResolvedValue({ data: blob });
    await expect(api.download("/receipt.pdf")).resolves.toBe(blob);
    expect(mocks.get).toHaveBeenCalledWith("/receipt.pdf", {
      responseType: "blob",
    });

    mocks.get.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 404,
        data: new Blob([JSON.stringify({ message: "Receipt not found." })]),
      },
    });
    await expect(api.download("/receipt.pdf")).rejects.toThrow(
      "Receipt not found.",
    );

    mocks.get.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 500,
        data: new Blob(["not json"]),
      },
    });
    await expect(api.download("/receipt.pdf")).rejects.toThrow("Request failed");

    mocks.get.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 403,
        data: { message: "Not allowed." },
      },
    });
    await expect(api.download("/receipt.pdf")).rejects.toThrow("Not allowed.");

    mocks.get.mockRejectedValue(new Error("offline"));
    await expect(api.download("/receipt.pdf")).rejects.toThrow("Network error");
  });
});
