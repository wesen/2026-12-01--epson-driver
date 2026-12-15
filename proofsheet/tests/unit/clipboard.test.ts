import { describe, expect, it } from 'vitest';
import { filesIn, isPng, raw, readPhotos, type ClipItem } from '../../src/main/clipboard';

const item = (data: Record<string, string | Uint8Array>): ClipItem => ({ types: Object.keys(data), getType: async t => new Blob([data[t] as BlobPart]) });

describe('photos on the clipboard', () => {
  it('reads the file names of Linux file managers', () => {
    expect(filesIn('text/uri-list', '# a comment\r\nfile:///home/a/b%20c.jpg\r\nfile:///home/a/%C3%A4.png\r\nhttps://example.com/x.jpg\r\n')).toEqual(['/home/a/b c.jpg', '/home/a/ä.png']);
    expect(filesIn(raw('x-special/gnome-copied-files'), 'copy\nfile:///home/a/b.jpg\nfile:///home/a/c.jpg')).toEqual(['/home/a/b.jpg', '/home/a/c.jpg']);
    expect(filesIn('text/uri-list', 'file://other-host/x.jpg')).toEqual([]);
  });
  it('reads the file names of the Finder', () => {
    const plist = '<?xml version="1.0"?><plist version="1.0"><array><string>/Users/a/B &amp; C.jpg</string><string>/Users/a/d.tif</string></array></plist>';
    expect(filesIn(raw('NSFilenamesPboardType'), plist)).toEqual(['/Users/a/B & C.jpg', '/Users/a/d.tif']);
    expect(filesIn(raw('public.file-url'), 'file:///Users/a/b.jpg')).toEqual(['/Users/a/b.jpg']);
  });
  it('takes files before a picture, and a picture when there are no files', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    expect(await readPhotos([item({ 'image/png': png, 'text/uri-list': 'file:///a/b.png' })])).toEqual({ files: ['/a/b.png'] });
    expect(await readPhotos([item({ 'text/uri-list': 'https://example.com/a.png', 'image/png': png })])).toEqual({ png });
    expect(await readPhotos([item({ 'text/plain': 'hello' })])).toBeNull();
    expect(await readPhotos([])).toBeNull();
    expect(isPng(png)).toBe(true); expect(isPng(png.slice(0, 8))).toBe(false); expect(isPng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toBe(false);
  });
});
