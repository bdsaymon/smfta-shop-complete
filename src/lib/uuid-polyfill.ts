// http:// (non-secure context) এ crypto.randomUUID পাওয়া যায় না।
// সব জায়গায় নিরাপদে কাজ করার জন্য পলিফিল।
/* eslint-disable @typescript-eslint/no-explicit-any */

const g: any = globalThis as any;

if (typeof g.crypto !== "undefined" && typeof g.crypto.randomUUID !== "function") {
  g.crypto.randomUUID = function randomUUID(): string {
    const bytes = new Uint8Array(16);
    if (typeof g.crypto.getRandomValues === "function") {
      g.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}

export {};