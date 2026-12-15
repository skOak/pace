import { hardResetDatabase } from '@/lib/db';
import { Database, RefreshCcw, ShieldAlert, HardDrive } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function DbErrorScreen() {
  const handleReset = async () => {
    if (confirm('警告：此操作将永久清空本机所有的 Pace 任务数据且不可恢复！只有在您彻底卡死无法使用时才建议执行。是否继续？')) {
      try {
        await hardResetDatabase();
        window.location.reload();
      } catch {
        alert('格式化失败，请前往系统设置彻底清空浏览器网站数据。');
      }
    }
  };

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-6 text-center animate-rise">
      <div className="flex size-20 items-center justify-center rounded-3xl bg-destructive-soft text-destructive ring-1 ring-destructive/15">
        <ShieldAlert className="size-9" aria-hidden="true" />
      </div>
      <h1 className="mt-6 font-display text-2xl font-extrabold text-foreground">本地数据库暂时没准备好</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        Safari 的底层数据库引擎可能遇到了死锁或文件损坏。先试着
        <strong className="mx-1 text-foreground">彻底结束浏览器后台进程</strong>
        再重新打开；如果仍然不行，可以尝试下方自救操作。
      </p>

      <div className="mt-8 flex w-full max-w-xs flex-col gap-3">
        <Button onClick={() => window.location.reload()} size="lg" className="w-full rounded-2xl">
          <RefreshCcw className="size-4" aria-hidden="true" /> 刷新重试
        </Button>
        <Button onClick={handleReset} variant="destructive-soft" size="lg" className="w-full rounded-2xl">
          <Database className="size-4" aria-hidden="true" /> 强制全盘格式化自救
        </Button>
      </div>

      <p className="mt-6 flex items-center gap-1.5 text-[11px] text-muted-foreground/70">
        <HardDrive className="size-3.5" aria-hidden="true" />
        数据始终保存在你的设备本地，不会被上传
      </p>
    </div>
  );
}