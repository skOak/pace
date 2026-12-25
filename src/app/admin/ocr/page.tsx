import { cookies } from 'next/headers'
import { verifyToken } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { OcrConfigPanel } from '@/components/admin/OcrConfigPanel'
import { OcrQuotaPanel } from '@/components/admin/OcrQuotaPanel'
import { ocrPolicy } from '@/lib/ocr-server'

export default async function AdminOcrPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get('auth_token')?.value
  
  if (!token) redirect('/admin/login')
  const payload = await verifyToken(token)
  if (payload?.role !== 'SUPER_ADMIN') redirect('/admin/login')
  const policy = ocrPolicy()

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 w-full">
      <div className="mb-8 border-b border-gray-200 pb-4">
        <h1 className="text-3xl font-bold text-gray-900">OCR 视觉模型网关</h1>
        <p className="text-gray-500 mt-1">
          {!policy ? '识别已暂停，请检查服务端 OCR 环境变量。'
            : policy.provider === 'vision'
              ? '当前使用 Mac 上的 Apple Vision。' + (policy.allowGuests ? '允许访客使用。' : '仅限登录用户。') + '下方腾讯云设置仅在切换到腾讯云后生效。'
              : '当前使用腾讯云 OCR。下方配置适用于已登录用户。'}
        </p>
      </div>
      <div className="flex flex-col gap-6 max-w-4xl">
        <OcrQuotaPanel />
        <OcrConfigPanel />
      </div>
    </div>
  )
}
