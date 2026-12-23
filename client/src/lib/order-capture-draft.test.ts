import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOrderCaptureText,
  loadOrderCaptureText,
  saveOrderCaptureText,
} from "./order-capture-draft";

const STORAGE_KEY = "ownashop.order-capture.v1";

class MemoryStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

describe("order capture draft", () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("returns nothing for missing or malformed storage", () => {
    expect(loadOrderCaptureText("user-1")).toBe("");
    storage.setItem(STORAGE_KEY, "{broken");
    expect(loadOrderCaptureText("user-1")).toBe("");
    storage.setItem(STORAGE_KEY, JSON.stringify({ text: 5 }));
    expect(loadOrderCaptureText("user-1")).toBe("");
  });

  it("round-trips per user and never leaks across users", () => {
    saveOrderCaptureText("user-1", "3 carton indomie for Mama Ngozi");
    expect(loadOrderCaptureText("user-1")).toBe(
      "3 carton indomie for Mama Ngozi",
    );
    expect(loadOrderCaptureText("user-2")).toBe("");
    expect(loadOrderCaptureText(undefined)).toBe("");
  });

  it("ignores an entry older than 30 days and removes it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    saveOrderCaptureText("user-1", "old order");

    vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
    expect(loadOrderCaptureText("user-1")).toBe("");
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("clears the entry when the text is emptied or on sign-out", () => {
    saveOrderCaptureText("user-1", "an order");
    saveOrderCaptureText("user-1", "   ");
    expect(storage.getItem(STORAGE_KEY)).toBeNull();

    saveOrderCaptureText("user-1", "another order");
    clearOrderCaptureText();
    expect(loadOrderCaptureText("user-1")).toBe("");
  });

  it("does not write without a user", () => {
    saveOrderCaptureText(undefined, "an order");
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });
});
