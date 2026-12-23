import assert from 'node:assert/strict';
import test from 'node:test';
import { bytesToBase64, fetchAudioBytes } from './audio.ts';

test('短音频字节转为原生播放器可用的 base64，包含中文范围之外的字节', () => {
  assert.equal(bytesToBase64(new Uint8Array([77, 80, 51, 255, 0, 128])), 'TVAz/wCA');
  assert.equal(bytesToBase64(new Uint8Array()), '');
});

test('音频通过鉴权请求读取字节，非音频错误不会被当成可播放内容', async () => {
  const bytes = await fetchAudioBytes('/api/v1/audio/1', async () => new Response(new Uint8Array([1, 2, 3])));
  assert.deepEqual([...bytes], [1, 2, 3]);
  await assert.rejects(fetchAudioBytes('/api/v1/audio/1', async () => { throw new Error('HTTP 401'); }), /401/);
});
