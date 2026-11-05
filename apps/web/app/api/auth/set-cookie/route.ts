import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();
    
    if (!token) {
      return NextResponse.json({ error: 'Token is required' }, { status: 400 });
    }

    // Session duration in seconds (24 hours)
    const SESSION_DURATION = 24 * 60 * 60;
    // Small buffer to ensure cookie expires after NextAuth session
    const COOKIE_BUFFER = 30; // 30 seconds buffer
    
    // Calculate exact expiration time to match NextAuth JWT with buffer
    const expirationTime = new Date(Date.now() + (SESSION_DURATION + COOKIE_BUFFER) * 1000);
    
    const cookieStore = await cookies();
    cookieStore.set({
      name: "auth_token",
      value: token,
      httpOnly: true,
      path: "/",
      expires: expirationTime, // Expires 30 seconds after NextAuth session
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error setting cookie:', error);
    return NextResponse.json({ error: 'Failed to set cookie' }, { status: 500 });
  }
}
