import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Can } from './Can';
import { useAuthStore } from '../stores/auth';

describe('Can component (ABAC)', () => {
  afterEach(() => {
    cleanup();
    useAuthStore.setState({ capabilities: [] });
  });

  it('renders children when user has the required module capability', () => {
    useAuthStore.setState({ capabilities: ['policy:read', 'policy:manage'] });
    render(
      <Can cap="policy:manage">
        <button>新增策略</button>
      </Can>,
    );
    expect(screen.getByText('新增策略')).toBeTruthy();
  });

  it('renders fallback when user lacks the required capability', () => {
    useAuthStore.setState({ capabilities: ['policy:read'] });
    render(
      <Can cap="policy:manage" fallback={<span>只读</span>}>
        <button>删除策略</button>
      </Can>,
    );
    expect(screen.queryByText('删除策略')).toBeNull();
    expect(screen.getByText('只读')).toBeTruthy();
  });

  it('supports resource-instance allowed_actions checks', () => {
    render(
      <Can actions={['read', 'approve']} action="approve">
        <button>审批通过</button>
      </Can>,
    );
    expect(screen.getByText('审批通过')).toBeTruthy();

    cleanup();
    render(
      <Can actions={['read']} action="export" fallback={<span>禁止导出</span>}>
        <button>导出单据</button>
      </Can>,
    );
    expect(screen.queryByText('导出单据')).toBeNull();
    expect(screen.getByText('禁止导出')).toBeTruthy();
  });
});
