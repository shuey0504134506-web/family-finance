import { MAX_ATTACHMENT_CHARS, MAX_ATTACHMENT_DIM, isAttachmentImage } from '../domain/attachment';

import { loadImage, resizeImageCanvas } from './imageCanvas';

/** מקטין צילום של קבלה או תלוש ל-JPEG קטן (עד 1400 פיקסלים בצלע הארוכה), עד שהוא נכנס במגבלה. */
export async function fileToAttachment(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('type');
  const img = await loadImage(file);
  let dim = MAX_ATTACHMENT_DIM;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { canvas, ctx, w, h } = resizeImageCanvas(img, dim);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const data = canvas.toDataURL('image/jpeg', attempt === 0 ? 0.78 : 0.65);
    if (data.length <= MAX_ATTACHMENT_CHARS && isAttachmentImage(data)) return data;
    dim = Math.round(dim * 0.8);
  }
  throw new Error('size');
}
