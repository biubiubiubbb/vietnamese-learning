import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import {
  PASSWORD_HASH_FORMAT,
  hashPassword,
  parsePasswordHash,
  verifyPassword,
} from './password';

function legacyHash(password: string, salt = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

test('新格式写入 scrypt$v1 并可校验，错误密码被拒', () => {
  const stored = hashPassword('correct horse');

  assert.ok(stored.startsWith(`${PASSWORD_HASH_FORMAT}$`));
  assert.equal(stored.split('$').length, 4);
  assert.equal(parsePasswordHash(stored)?.format, 'scrypt-v1');
  assert.equal(verifyPassword('correct horse', stored), true);
  assert.equal(verifyPassword('wrong horse', stored), false);
  assert.equal(verifyPassword('', stored), false);
});

test('旧的冒号格式 salt:hash 仍可校验', () => {
  const salt = '0123456789abcdef0123456789abcdef';
  const stored = `${salt}:${legacyHash('legacy-pass', salt)}`;

  assert.equal(parsePasswordHash(stored)?.format, 'legacy-colon');
  assert.equal(verifyPassword('legacy-pass', stored), true);
  assert.equal(verifyPassword('not-legacy-pass', stored), false);
});

test('旧的 scrypt$salt$hash 格式仍可校验', () => {
  const salt = 'fedcba9876543210fedcba9876543210';
  const stored = `scrypt$${salt}$${legacyHash('mobile-legacy', salt)}`;

  assert.equal(parsePasswordHash(stored)?.format, 'legacy-scrypt');
  assert.equal(verifyPassword('mobile-legacy', stored), true);
  assert.equal(verifyPassword('changed-pass', stored), false);
});

test('畸形哈希在边界解析失败并按校验失败处理', () => {
  for (const stored of ['', 'plain', 'scrypt$onlysalt', 'scrypt$', 'scrypt$v1$$', ':hash', 'salt:', 'a:b:c']) {
    assert.equal(parsePasswordHash(stored), null);
    assert.equal(verifyPassword('anything', stored), false);
  }
});

test('两处旧本地哈希实现已删除，调用方改为引用共享实现', () => {
  const apiAuth = fs.readFileSync(new URL('../../../../apps/api/src/auth.ts', import.meta.url), 'utf8');
  const mobileAuth = fs.readFileSync(
    new URL('../../../../apps/mobile-api/src/modules/auth.ts', import.meta.url),
    'utf8',
  );

  for (const source of [apiAuth, mobileAuth]) {
    assert.doesNotMatch(source, /function\s+(?:hashPassword|verifyPassword)\b/);
    assert.doesNotMatch(source, /\bscryptSync\b/);
    assert.match(source, /@viet\/shared\/server\/password/);
  }
});
