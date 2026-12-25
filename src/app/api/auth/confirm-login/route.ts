import { NextResponse } from 'next/server'
import { verifyToken } from '@/lib/auth'
import { cookies } from 'next/headers'

export async function POST(req: Request) {
  if (process.env.PACE_DEPLOYMENT === 'home') return NextResponse.json({error:'请从家庭入口登录'},{status:404})
  try {
    const { token } = await req.json()
    if (!token) return NextResponse.json({ error: 'Token missing' }, { status: 400 })
    
    const payload = await verifyToken(token, { ignoreSessionLimit: true })
    if (!payload) return NextResponse.json({ error: 'Invalid token' }, { status: 401 })

    if (payload.uid && payload.iat) {
      const { redis } = await import('@/lib/verificationStore')
      if (redis) {
        // Record the newest IAT for this user to supersede all older JWTs
        await redis.setex(`active_session_iat:${payload.uid}`, 30 * 24 * 60 * 60, payload.iat.toString())
      }
    }

    const cookieStore = await cookies()
    cookieStore.set({
      name: 'auth_token',
      value: token,
      httpOnly: true,
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 30 * 24 * 60 * 60 // 30 days
    })

    return NextResponse.json({ success: true })
  } catch(e) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
