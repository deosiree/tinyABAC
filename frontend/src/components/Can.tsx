import type { ReactNode } from 'react';
import { useAuthStore } from '../stores/auth';

interface CanProps {
  /** 模块级能力判断（来自 /api/me 基于 ABAC 策略计算的 capabilities） */
  cap?: string;
  /** 单条业务资源实例的实时 ABAC 允许操作集合（来自行级决策 allowed_actions） */
  actions?: string[];
  /** 配合 actions 使用的目标动作名，如 approve / export / update / delete */
  action?: string;
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * ABAC 感知权限组件：
 * - 模块级：`<Can cap="policy:manage">...</Can>`
 * - 资源实例级：`<Can actions={doc.allowed_actions} action="approve">...</Can>`
 */
export function Can({ cap, actions, action, fallback = null, children }: CanProps) {
  const capabilities = useAuthStore((s) => s.capabilities);

  if (actions && action) {
    if (!actions.includes(action)) {
      return <>{fallback}</>;
    }
    return <>{children}</>;
  }

  if (cap && !capabilities.includes(cap)) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
