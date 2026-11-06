import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { decodeHtmlEntities } from '@/lib/decode-html-entities';
import {
  PROXY_IMAGE_MAX_BYTES,
  PROXY_IMAGE_MAX_REDIRECTS,
  checkRedirect,
  isAllowedImageContentType,
  parseExtraHosts,
  proxyImageGate,
} from '@/lib/proxy-image-url';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const imageUrl = searchParams.get('url');
    const extraHosts = parseExtraHosts(process.env.PROXY_IMAGE_ALLOWED_HOSTS);

    // Logged-in users only (same test as the dashboard gate in proxy.ts),
    // and only http(s) URLs on the allowlist (lib/proxy-image-url.ts).
    const session = await auth();
    const gate = proxyImageGate({
      hasSession: !!session,
      hasAuthTokenCookie: !!request.cookies.get('auth_token')?.value,
      rawUrl: imageUrl ? decodeHtmlEntities(imageUrl).trim() : null,
      extraHosts,
    });

    if (!gate.ok) {
      return NextResponse.json({ error: gate.error }, { status: gate.status });
    }

    // Fetch the image; redirects are followed by hand so each hop is re-validated
    let target = gate.url;
    let response = await fetch(target, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
      redirect: 'manual',
    });
    for (let hops = 0; response.status >= 300 && response.status < 400; hops++) {
      const next = checkRedirect(target, response.headers.get('location'), extraHosts);
      if (!next.ok || hops >= PROXY_IMAGE_MAX_REDIRECTS) {
        return NextResponse.json({ error: 'URL domain not allowed' }, { status: 403 });
      }
      target = next.url;
      response = await fetch(target, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
        },
        redirect: 'manual',
      });
    }

    if (!response.ok) {
      return NextResponse.json(
        { error: 'Failed to fetch image' },
        { status: response.status }
      );
    }

    const contentType = response.headers.get('content-type');
    if (!isAllowedImageContentType(contentType)) {
      return NextResponse.json({ error: 'Not an image' }, { status: 415 });
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > PROXY_IMAGE_MAX_BYTES) {
      return NextResponse.json({ error: 'Image too large' }, { status: 413 });
    }

    // Get the image data
    const imageBuffer = await response.arrayBuffer();
    if (imageBuffer.byteLength > PROXY_IMAGE_MAX_BYTES) {
      return NextResponse.json({ error: 'Image too large' }, { status: 413 });
    }

    // Return the image with proper headers. private: the response is now
    // per-user (authenticated), so shared caches must not keep it. nosniff +
    // sandbox CSP: an SVG opened directly can't run script on this origin.
    return new NextResponse(imageBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType as string,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (error) {
    console.error('Error proxying image:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
