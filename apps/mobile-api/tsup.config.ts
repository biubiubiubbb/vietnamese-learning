import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  outDir: 'dist',
  clean: true,
  // tsup 默认会去掉 `node:` 前缀，导致 node:sqlite 变成裸 `sqlite`，生产启动失败。
  removeNodeProtocol: false,
  // @viet/shared 的 exports 指向 .ts 源，必须一并打包，否则 `node dist/index.js` 无法加载
  noExternal: ['@viet/shared'],
});
