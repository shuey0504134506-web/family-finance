import { describe, expect, it, vi } from 'vitest';
import { subscribeApproval } from './approvalService';

const fixture = vi.hoisted(() => ({
  payload: {} as Record<string, unknown>,
  stop: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({ doc: (_db: unknown, ...path: string[]) => path.join('/') }));
vi.mock('../firebase/config', () => ({ db: {} }));
vi.mock('../firebase/cacheFirst', () => ({
  onSnapshot: (path: string, next: (snap: unknown) => void) => {
    expect(path).toBe('approvals/demo-recipient');
    next({ metadata: { fromCache: false }, exists: () => true, data: () => fixture.payload });
    return fixture.stop;
  },
}));

const read = () => {
  const received = vi.fn();
  expect(subscribeApproval('demo-recipient', received, vi.fn())).toBe(fixture.stop);
  expect(received).toHaveBeenCalledTimes(1);
  return received.mock.calls[0][0];
};

describe('admin notice reading', () => {
  it('keeps latest deduplicated content, its attachment, and validated buttons', () => {
    fixture.payload = { status: 'approved',
      noticeHistory: [{ id: 'older', text: 'Old message' }, { id: 'one', text: 'Earlier copy' }],
      notice: { id: 'one', title: 'Current', text: 'Message', file: { id: 'demo-file', name: 'notice.pdf' },
        content: { buttons: [{ label: ' Budget ', target: 'budget' }, { label: 'Help', target: 'HTTPS://example.test' }],
          poll: { question: 'Later', options: ['A', 'B'] } } },
    };
    const sample = read();
    expect(sample.notices.map((n: { id: string }) => n.id)).toEqual(['older', 'one']);
    expect(sample.notices[0]).toEqual({ id: 'older', title: '', text: 'Old message', file: undefined, createdAt: undefined });
    expect(sample.notices[1]).toMatchObject({
      id: 'one', title: 'Current', text: 'Message', file: { id: 'demo-file', name: 'notice.pdf' },
      links: [{ label: 'Budget', target: 'budget' }, { label: 'Help', target: 'https://example.test/' }],
    });
    expect(sample.notices[1]).not.toHaveProperty('poll');
  });

  it('still displays text and attachments when buttons are not recognized', () => {
    fixture.payload = { status: 'approved',
      notice: { id: 'two', text: 'Readable', file: { id: 'example', name: 'example.pdf' },
        content: { buttons: [{ label: 'Unknown in-app destination', target: '/unrecognized' }] } },
    };
    expect(read().notice).toMatchObject({ id: 'two', text: 'Readable', file: { id: 'example' } });
    expect(read().notice).not.toHaveProperty('links');
  });
});
