import './db.js';
import { createApp } from './app.js';
import { assertJwtSecretConfigured } from './jwt.js';

assertJwtSecretConfigured();

const PORT = Number(process.env.PORT ?? 3001);

createApp().listen(PORT, () => {
  console.log(`[mobile-api] 已启动：http://127.0.0.1:${PORT}`);
});
