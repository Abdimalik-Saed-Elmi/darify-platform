"use client"

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

export function safeRandomId(prefix = ""): string {
  const g = globalThis as unknown as { crypto?: Crypto }
  const c = g.crypto

  // #region agent log
  fetch('http://127.0.0.1:7918/ingest/93c5907d-7703-4ed9-a754-d7cb0f77bfb9',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'9faade'},body:JSON.stringify({sessionId:'9faade',runId:'pre-fix',hypothesisId:'H1',location:'frontend/lib/safe-random-id.ts:13',message:'safeRandomId called',data:{hasCrypto:!!c,hasRandomUUID:!!(c as any)?.randomUUID,hasGetRandomValues:!!c?.getRandomValues,isSecureContext:typeof (globalThis as any).isSecureContext === 'boolean' ? (globalThis as any).isSecureContext : null,prefixLen:prefix.length},timestamp:Date.now()})}).catch(()=>{});
  // #endregion agent log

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

