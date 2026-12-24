import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAndroidBackHandler, isRootRoute } from './androidBack';

describe('isRootRoute', () => {
  it('מסכי שורש', () => {
    for (const hash of ['', '#', '#/', '#/business', '#/household', '#/login', '#/welcome', '#/business.b2']) {
      expect(isRootRoute(hash), hash).toBe(true);
    }
  });

  it('מסכים פנימיים אינם שורש', () => {
    for (const hash of ['#/settings', '#/household/list/income', '#/search', '#/tithes', '#/business/budget', '#/business.b2/budget']) {
      expect(isRootRoute(hash), hash).toBe(false);
    }
  });
});

const platform = vi.hoisted(() => ({
  isNative: vi.fn<() => boolean>(),
  addListener: vi.fn<(event: string, handler: () => void) => Promise<unknown>>(),
  exitApp: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: platform.isNative } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: platform.addListener, exitApp: platform.exitApp } }));

const nativeSelector = 'dialog[open]';
const modalSelector = '[role="dialog"][aria-modal="true"]';

function fakeWindow(hash: string, length: number, dialogs: Record<string, unknown[]> = {}) {
  const back = vi.fn();
  const dispatchEvent = vi.fn();
  const querySelectorAll = vi.fn((selector: string) => dialogs[selector] ?? []);
  vi.stubGlobal('window', { location: { hash }, history: { length, back } });
  vi.stubGlobal('document', { dispatchEvent, querySelectorAll });
  return { back, dispatchEvent, querySelectorAll };
}

function fakeDialog(allowDefault = true) {
  return { dispatchEvent: vi.fn(() => allowDefault), close: vi.fn() };
}

function pressBack() {
  installAndroidBackHandler();
  expect(platform.addListener).toHaveBeenCalledExactlyOnceWith('backButton', expect.any(Function));
  platform.addListener.mock.calls[0]![1]();
}

describe('native Back adapter', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    platform.isNative.mockReturnValue(true);
    platform.addListener.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('does not register a Back listener in a regular browser', () => {
    platform.isNative.mockReturnValue(false);
    installAndroidBackHandler();
    expect(platform.addListener).not.toHaveBeenCalled();
  });

  it('closes the most recent native dialog ahead of custom modals and navigation', () => {
    const earlier = fakeDialog();
    const later = fakeDialog();
    const browser = fakeWindow('#/settings', 2, { [nativeSelector]: [earlier, later], [modalSelector]: [{}] });
    pressBack();
    expect(later.dispatchEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'cancel', cancelable: true }));
    expect(later.close).toHaveBeenCalledOnce();
    expect(earlier.close).not.toHaveBeenCalled();
    expect(browser.dispatchEvent).not.toHaveBeenCalled();
    expect(browser.back).not.toHaveBeenCalled();
    expect(platform.exitApp).not.toHaveBeenCalled();
  });

  it('respects a native dialog preventing cancellation', () => {
    const dialog = fakeDialog(false);
    const browser = fakeWindow('#/settings', 2, { [nativeSelector]: [dialog] });
    pressBack();
    expect(dialog.dispatchEvent).toHaveBeenCalledOnce();
    expect(dialog.close).not.toHaveBeenCalled();
    expect(browser.back).not.toHaveBeenCalled();
    expect(platform.exitApp).not.toHaveBeenCalled();
  });

  it('sends Escape to a custom modal without navigating or closing the app', () => {
    class FakeKeyboardEvent extends Event {
      readonly key: string | undefined;
      constructor(type: string, init: KeyboardEventInit) {
        super(type, init);
        this.key = init.key;
      }
    }
    vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent);
    const browser = fakeWindow('#/settings', 2, { [modalSelector]: [{}] });
    pressBack();
    expect(browser.dispatchEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'keydown', key: 'Escape', bubbles: true, cancelable: true,
    }));
    expect(browser.back).not.toHaveBeenCalled();
    expect(platform.exitApp).not.toHaveBeenCalled();
  });

  it('pops one history entry from a nested screen with history', () => {
    const browser = fakeWindow('#/business.synthetic/budget', 2);
    pressBack();
    expect(browser.back).toHaveBeenCalledOnce();
    expect(platform.exitApp).not.toHaveBeenCalled();
  });

  it.each([
    ['#/business.synthetic?month=2026-12', 3],
    ['#/settings', 1],
  ])('exits from %s with history length %s and no modal', (hash, length) => {
    const browser = fakeWindow(hash, length);
    pressBack();
    expect(browser.back).not.toHaveBeenCalled();
    expect(platform.exitApp).toHaveBeenCalledOnce();
  });
});
