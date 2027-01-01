import React from 'react';

export default function PrivacyPolicyPage() {
  if (process.env.PACE_DEPLOYMENT === 'home') {
    return (
      <article className="mx-auto max-w-3xl space-y-5 px-5 py-10 leading-7">
        <h1 className="text-2xl font-bold">家庭私网与数据</h1>
        {process.env.PACE_HOME_ORIGIN?.startsWith('http://') && (
          <p className="rounded-xl bg-sun-soft p-4">本机使用 HTTP 明文传输，家庭网络内的第三方可能读取密码、会话和作业。请使用专用密码，仅在可信网络中访问。</p>
        )}
        <p>访客作业只保存在当前浏览器。登录后按账号使用独立的本机缓存，复制访客作业需要你确认。退出会保留本机数据，在共用设备上请妥善管理浏览器和系统账号。</p>
        <p>家庭服务器在 PostgreSQL 中保存账号、密码的加盐哈希、资料、任务、计时记录、日程、习惯、目标和家庭协作数据。Redis 管理登录会话和频率限制。登录最长持续 90 天。重设密码会使原有会话失效。</p>
        <p>家长创建孩子账号时自动关联。关联期间，家长可查看孩子已同步的任务、资料和笔记、历史计时、日程、习惯、目标、留言和学习洞察，也能协助安排计划。孩子可自己录入、计时、自查并完成作业，实际签字由家长另行确认。</p>
        <p>家庭管理员可查看成员名单和关联关系，为每位家长分配孩子。孩子也可以用一次性配对码关联已有家长账号。多位家长共享同一份学习记录、积分和愿望。服务器保存家长的操作记录，孩子和已关联的家长可在「最近动态」查看操作人、时间及内容。</p>
        <p>家长可解除自己的关联，管理员可调整任意关联。解除后该家长失去对孩子学习数据的访问权限。孩子账号、学习记录、积分、愿望和待接收的作业都会保留。各浏览器已经保存的本机缓存仍会保留。</p>
        <p>确认识别时，选中区域会按界面显示的方式发送到 Mac 或腾讯云。Mac 模式不会自动切换到腾讯云。家庭共享清单不含作业照片。手动录入和粘贴无需上传图片。</p>
      </article>
    );
  }
  return (
    <div className="max-w-3xl mx-auto py-12 px-6">
      <h1 className="text-3xl font-bold mb-8 text-gray-900 text-center">用户隐私协议</h1>
      
      <div className="prose prose-slate max-w-none text-gray-700 space-y-6">
        <p className="font-medium">生效日期：2026年04月</p>
        
        <p>感谢您使用 Pace。我们非常重视您的隐私，并承诺在提供服务的同时保护您的个人数据。本《隐私条款》概述了当您访问和使用本应用时，我们如何收集、使用和保护您的信息。</p>

        <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4 border-b pb-2">1. 我们收集什么信息？</h2>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>账户识别信息：</strong> 当您注册或登录时，我们可能要求您提供手机号以验证您的身份。为了实现离线数据接管至云端，我们会记录您的设备身份。</li>
          <li><strong>应用内产生的数据：</strong> 所有在您的设备本地生成的任务、习惯打卡、备忘录等数据，在未登录时100%留存本地。当您登录进行跨设备同步时，这部分内容将加密传输至我们的云端数据库。</li>
          <li><strong>作业识别</strong> 确认前会显示识别方式。选中区域经 Pace 服务发送至 Mac 上的 Apple Vision 或腾讯云。Mac 模式不保存图片或识别结果，也不会自动切换到腾讯云。登录后使用腾讯云时，Pace 会缓存识别文字并记录调用次数。家庭清单不包含照片。手动输入或粘贴文字无需调用 OCR。</li>
          <li><strong>家庭协作</strong> 双方通过配对码关联后，书桌会向家长共享当天的作业标题、预估和实际用时、状态及协助请求。家庭服务还保存双方昵称关联、待接收作业、计时默认值、积分和愿望。任一方解除关联时会清除共享清单，已接收的个人作业仍保留。</li>
          <li><strong>安全及防护追踪信息：</strong> 为保障服务处于安全的网络环境，预防防刷量及接口滥用（如 OCR 次数控制），当我们侦测到登录动作发生时，系统将记录并更新您的客户端 IP 地址、所使用的浏览器标识符 (User-Agent)、首次激活时间和最近一次使用时间。</li>
        </ul>

        <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4 border-b pb-2">2. 我们如何使用这些信息？</h2>
        <p>我们保证，所有收集的信息仅用于以下核心目的：</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>为您提供稳定跨设备同步的 Pace 任务管理服务。</li>
          <li>系统日志分析、服务器容量预估与故障排查。</li>
          <li>拦截恶意请求、防止机器人或代理集群滥用稀缺计算资源的请求拦截处理。</li>
        </ul>

        <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4 border-b pb-2">3. 数据的安全保障</h2>
        <p>我们采用行业标准的加密手段（包括全站强制 HTTPS/TLS 链路层加密）、基于验证码登录分发的短时效 JSON Web Token 进行身份隔离，并在数据库层设置防渗漏的安全策略。任何人员均不会无故访问包含隐秘身份的私人日志。</p>

        <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4 border-b pb-2">4. 您的知情同意权与数据消除控制权</h2>
        <p>如您在弹窗和登录页面点击获取验证码或确认按钮，即代表您已知晓本政策细节并授权设备被系统托管接管。<br/>作为数据完整所有权者，如果您不再使用 Pace，您可以随时在应用内执行「恢复出厂设置清空」，您的所有结构化离线索引数据库将瞬间被销毁。</p>

        <div className="bg-gray-50 border p-4 rounded-lg mt-8 text-sm">
          <p className="mb-0">如果您对我们的隐私实践或安全策略有任何进一步问题，请联系系统管理员排查处理。</p>
        </div>
      </div>
    </div>
  );
}
