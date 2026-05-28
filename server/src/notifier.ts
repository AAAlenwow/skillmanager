// 系统通知封装 (node-notifier)。失败仅 console.warn, 不抛。
// node-notifier 无内置/官方类型声明, 用 any 动态导入以避免硬依赖类型包。

interface NotifyOptions {
  title: string;
  message: string;
}

export async function notify(opts: NotifyOptions): Promise<void> {
  try {
    // 动态导入, 避免在无类型声明时破坏类型检查。
    const mod: any = await import('node-notifier');
    const notifier = mod.default ?? mod;
    notifier.notify({ title: opts.title, message: opts.message });
  } catch (err) {
    console.warn('[notifier] 系统通知失败:', err instanceof Error ? err.message : err);
  }
}
