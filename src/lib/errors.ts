/**
 * 把任意抛出的值转成给用户看的单行文案。
 *
 * 直接把 Error 丢进模板串（`String(e)`）会带上 `Error: ` 前缀，
 * 界面上就成了「Error: 连不上后端服务…」，很难读。这里只取 message。
 */
export function errText(e: unknown): string {
  if (e instanceof Error) return e.message || e.name || '未知错误';
  if (typeof e === 'string') return e;
  if (e && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message;
  try {
    return String(e);
  } catch {
    return '未知错误';
  }
}
