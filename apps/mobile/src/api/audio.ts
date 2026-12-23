export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

/** 音频接口鉴权与登录一致；下载完成后再交给原生播放器，避免 URL header 被忽略。 */
export async function fetchAudioBytes(path: string, request: (path: string, init: RequestInit, options: { raw: boolean }) => Promise<Response>): Promise<Uint8Array> {
  const response = await request(path, { method: 'GET' }, { raw: true });
  return new Uint8Array(await response.arrayBuffer());
}
