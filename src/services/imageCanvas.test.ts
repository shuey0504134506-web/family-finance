import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadImage, resizeImageCanvas } from './imageCanvas';

afterEach(() => vi.unstubAllGlobals());
describe('shared image operations', () => {
  it.each([[2000, 1000, 256, 256, 128], [100, 200, 256, 100, 200], [1, 10000, 100, 1, 100]])('resizes %i × %i without stretching or upscaling', (width, height, limit, w, h) => {
    const ctx = {};
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    vi.stubGlobal('document', { createElement: () => canvas });
    expect(resizeImageCanvas({ naturalWidth: width, naturalHeight: height } as HTMLImageElement, limit)).toEqual({ canvas, ctx, w, h });
    expect(canvas.width).toBe(w);
    expect(canvas.height).toBe(h);
  });
  it.each([true, false])('releases the temporary image URL after loading (success=%s)', async success => {
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: revoke });
    vi.stubGlobal('Image', class {
      onload?: () => void;
      onerror?: () => void;
      set src(src: string) { if (src !== "blob:test") throw new Error("url"); if (success) this.onload?.(); else this.onerror?.(); }
    });
    const result = loadImage(new File(['test'], 'test.png'));
    if (success) await expect(result).resolves.toBeDefined();
    else await expect(result).rejects.toThrow('image');
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test');
  });
});
