"use client"

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

export function safeRandomId(prefix = ""): string {
  const g = globalThis as unknown as { crypto?: Crypto }
  const c = g.crypto

  const randomUUID = (c as any)?.randomUUID as undefined | (() => string)
  if (randomUUID) {
    // Some runtimes require correct `this` binding (otherwise "Illegal invocation")
    return `${prefix}${randomUUID.call(c)}`
  }

  if (c?.getRandomValues) {
    const bytes = new Uint8Array(16)
    // Same binding issue can apply to WebCrypto methods in some environments
    c.getRandomValues.call(c, bytes)
    return `${prefix}${bytesToHex(bytes)}`
  }

  // Last resort (should be rare): not cryptographically strong, but avoids runtime crash
  return `${prefix}${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`
}

