import { NextRequest, NextResponse } from 'next/server';
import { acceptsHomeRequest } from '@/lib/home-origin';

// Public deployment keeps the email flow. Private deployment accepts account
// operations only at its configured origins (including the port).
export function proxy(req: NextRequest) {
  if (process.env.PACE_DEPLOYMENT !== 'home') return NextResponse.next();
  const path = req.nextUrl.pathname;
  if (
    path === '/admin' ||
    path.startsWith('/admin/') ||
    path.startsWith('/api/admin/') ||
    path.startsWith('/api/track/') ||
    path.startsWith('/api/oss/') ||
    ['/api/auth/login', '/api/auth/confirm-login', '/api/auth/send-code'].includes(path)
  ) {
    return NextResponse.json({ error: '家庭版不提供此入口' }, { status: 404 });
  }
  if (
    path.startsWith('/api/auth/') ||
    path.startsWith('/api/sync/') ||
    path === '/api/family' ||
    path === '/api/feedbacks'
  ) {
    if (!acceptsHomeRequest(req)) {
      return NextResponse.json({ error: '请使用家庭登录入口' }, { status: 403 });
    }
  }
  return NextResponse.next();
}
export const config = { matcher: ['/api/:path*', '/admin/:path*'] };
