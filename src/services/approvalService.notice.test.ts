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

it('reads bounded survey options and the saved choice from the current account snapshot', () => {
  const id = '0123456789abcdefghij';
  const other = 'abcdefghij0123456789';
  const content = { poll: { question: ' Choose ', options: [' First ', ' Second '] } };
  fixture.payload = { status: 'approved', noticeVotes: { [id]: 0, [other]: 12 },
    noticeHistory: [
      { id, text: 'Announcement', content },
      { id: other, text: 'Second announcement', content },
      { id: 'legacy', text: 'Announcement without a supported poll ID', content },
    ],
  };
  const [a, b, c] = read().notices;
  expect(a.survey).toEqual({ id, question: 'Choose', options: ['First', 'Second'], choice: 0 });
  expect(b.survey).toEqual({ id: other, question: 'Choose', options: ['First', 'Second'] });
  expect(c.survey).toBeUndefined();
  expect(c.text).toContain('Announcement');
});

it('keeps readable notice text when survey options repeat or exceed the limit', () => {
  const id = '0123456789abcdefghij';
  for (const options of [['A', ' A '], ['A'], Array.from({ length: 7 }, (_, i) => String(i))]) {
    fixture.payload = { status: 'approved', notice: { id, text: 'Readable',
      content: { buttons: [{ label: 'Help', target: '/help' }], poll: { question: 'Pick one', options } } } };
    expect(read().notice).toMatchObject({ id, text: 'Readable', links: [{ label: 'Help', target: '/help' }] });
    expect(read().notice.survey).toBeUndefined();
  }
});
