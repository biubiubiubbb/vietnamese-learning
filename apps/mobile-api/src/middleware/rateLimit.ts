/**
 * 按 IP 的滑动窗口限流。计数保存在进程内存里：
 * 多实例部署时每个实例各算各的额度，需要全局额度时要在前面加一层网关或共享存储。
 */
export interface RateLimitDecision {
  limited: boolean;
  retryAfter: number;
}

export function createIpRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const hits = new Map<string, number[]>();

  return function check(ip: string): RateLimitDecision {
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((at) => now - at < windowMs);
    if (recent.length >= limit) {
      const oldest = recent[0];
      return { limited: true, retryAfter: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)) };
    }
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) {
      for (const [key, list] of hits) {
        if (list.every((at) => now - at >= windowMs)) hits.delete(key);
      }
    }
    return { limited: false, retryAfter: 0 };
  };
}
