import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'

export async function POST() {
  try {
    const cookieStore = await cookies()
    if (process.env.PACE_DEPLOYMENT === 'home') {
      const { revokeSession } = await import('@/lib/home-auth')
      await revokeSession(cookieStore.get('auth_token')?.value)
    }
    cookieStore.set({
      secure: process.env.PACE_DEPLOYMENT === 'home' && process.env.PACE_HOME_ORIGIN?.startsWith('https://'),
      name: 'auth_token',
      value: '',
      httpOnly: true,
      path: '/',
      expires: new Date(0)
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Logout error:', error)
    return NextResponse.json({ error: '内部服务器错误' }, { status: 500 })
  }
}
