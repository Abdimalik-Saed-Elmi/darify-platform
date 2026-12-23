import { NextRequest, NextResponse } from 'next/server';
import { decodeHtmlEntities } from '@/lib/decode-html-entities';

// Where the pictures of a PDF are kept: these hosts and the names under them.
const TRUSTED_HOSTS = ['digitaloceanspaces.com', 'skynova.dev'];

/** The host itself or a name under it. "digitaloceanspaces.com.evil.test" only contains it. */
function isTrusted(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port } = new URL(address);
  return protocol === 'https:' && !port && TRUSTED_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const imageUrl = searchParams.get('url');

    if (!imageUrl) {
      return NextResponse.json(
        { error: 'URL parameter is required' },
        { status: 400 }
      );
    }

    const decodedUrl = decodeHtmlEntities(imageUrl).trim();

    const isAllowed = isTrusted(decodedUrl);

    if (!isAllowed) {
      return NextResponse.json(
        { error: 'URL domain not allowed' },
        { status: 403 }
      );
    }

    // Fetch the image
    const response = await fetch(decodedUrl, {
      redirect: 'error', // a trusted host must not send this server on to another
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: 'Failed to fetch image' },
        { status: response.status }
      );
    }

    // Anybody can rent space on the storage host: only a picture is passed on, never a page under this site's address.
    const type = response.headers.get('content-type') || 'image/jpeg';
    if (!/^(image\/|application\/octet-stream)/i.test(type)) {
      return NextResponse.json({ error: 'Not an image' }, { status: 415 });
    }

    // Get the image data
    const imageBuffer = await response.arrayBuffer();

    // Return the image with proper headers
    return new NextResponse(imageBuffer, {
      status: 200,
      headers: {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        // An SVG opened by itself is a document: it may run nothing.
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        'Cache-Control': 'public, max-age=31536000, immutable',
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
