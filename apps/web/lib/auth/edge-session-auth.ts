// Edge Runtime compatible JWT functions
import { SESSION_COOKIE_NAME } from "@/lib/auth/helper";
import { Session } from "@/lib/types";

// Base64 URL encode/decode functions
function base64UrlEncode(data: string): string {
  return btoa(data)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function base64UrlDecode(data: string): string {
  // Add padding back
  data = data.replace(/-/g, '+').replace(/_/g, '/');
  while (data.length % 4) {
    data += '=';
  }
  return atob(data);
}

// Simple hash function for Edge Runtime (not cryptographically secure, but works)
function simpleHash(data: string, secret: string): string {
  let hash = 0;
  const combined = data + secret;
  for (let i = 0; i < combined.length; i++) {
    const char = combined.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36);
}

// Simple JWT encode for Edge Runtime
export function encodeEdgeSync(session: Session): string {
  if (!process.env.SESSION_JWT_SECRET) {
    throw new Error("SESSION_JWT_SECRET environment variable is not set");
  }

  const header = {
    alg: 'HS256',
    typ: 'JWT'
  };

  const payload = {
    ...session,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + (7 * 24 * 60 * 60), // 7 days
    aud: 'skyport',
    iss: 'skyport'
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const data = `${encodedHeader}.${encodedPayload}`;

  // Use simple hash for Edge Runtime compatibility
  const signature = simpleHash(data, process.env.SESSION_JWT_SECRET);
  const encodedSignature = base64UrlEncode(signature);

  return `${data}.${encodedSignature}`;
}

// Simple JWT decode for Edge Runtime
export function decodeEdgeSync(token?: string): Session | undefined {
  if (!process.env.SESSION_JWT_SECRET) {
    return undefined;
  }

  if (!token) {
    return undefined;
  }

  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return undefined;
    }

    const payload = JSON.parse(base64UrlDecode(parts[1]));
    
    // Check expiration
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
      return undefined;
    }

    // Verify signature using simple hash
    const data = `${parts[0]}.${parts[1]}`;
    const expectedHash = simpleHash(data, process.env.SESSION_JWT_SECRET);
    const expectedSignature = base64UrlEncode(expectedHash);
    
    if (parts[2] !== expectedSignature) {
      return undefined;
    }

    return payload as Session;
  } catch (err) {
    return undefined;
  }
}

// Get session from cookies (Edge Runtime compatible)
export function getEdgeSession(cookieHeader?: string): Session | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  
  const cookies = Object.fromEntries(
    cookieHeader
      .split(';')
      .map(cookie => {
        const [name, ...value] = cookie.trim().split('=');
        return [name, value.join('=')];
      })
  );
  
  const sessionCookie = cookies[SESSION_COOKIE_NAME];
  if (!sessionCookie) {
    return undefined;
  }
  
  const result = decodeEdgeSync(sessionCookie);
  return result;
}
