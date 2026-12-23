import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT, freePort, removeTempDir, startProcess, stopAll, tempDir, waitForHttp } from './lib.mjs';
import { Cdp, Page, createSiteServer, launchChrome } from './lib-browser.mjs';

async function main() {
  const dataDir = tempDir('smoke-admin');
  const profileDir = tempDir('smoke-admin-chrome');
  const apiPort = await freePort();
  const sitePort = await freePort();
  const debugPort = await freePort();
  const api = startProcess('api', process.execPath, ['apps/api/dist/index.js'], {
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(apiPort), ADMIN_PASSWORD: 'smoke-admin-pass-123', TRUST_PROXY: 'false' },
  });
  const site = createSiteServer(apiPort, ROOT);
  let chrome;
  let cdp;
  let page;
  const base = `http://127.0.0.1:${sitePort}`;
  const screenshot = async (name) => {
    if (!process.env.ADMIN_SCREENSHOT_DIR) return;
    await fs.mkdir(process.env.ADMIN_SCREENSHOT_DIR, { recursive: true });
    const result = await page.send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(process.env.ADMIN_SCREENSHOT_DIR, name), Buffer.from(result.data, 'base64'));
  };
  try {
    await new Promise((resolve) => site.listen(sitePort, '127.0.0.1', resolve));
    await waitForHttp(`http://127.0.0.1:${apiPort}/api/config`, { proc: api, label: 'api' });
    chrome = await launchChrome({ userDataDir: profileDir, port: debugPort });
    cdp = await Cdp.connect(chrome.wsUrl);
    page = await Page.create(cdp);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await page.navigate(`${base}/admin/#/admin/login`);
    await page.waitFor('document.body.innerText.includes("越语学堂 · 内容中后台")');
    await screenshot('login-desktop.png');
    await page.typeInto('input[placeholder="请输入密码"]', 'smoke-admin-pass-123');
    await page.clickText('登录');
    await page.waitFor('document.querySelectorAll(".admin-stat").length === 4', { label: '真实管理员登录与总览' });
    assert.equal(await page.count('.admin-nav a'), 9);
    assert.equal(await page.evaluate('getComputedStyle(document.body).backgroundColor'), 'rgb(247, 240, 226)');
    await screenshot('dashboard-desktop.png');
    console.log('  ok  admin 真实登录、总览与米纸工作台');

    await page.clickText('重新生成音频');
    await page.waitFor('document.body.innerText.includes("重新生成全部音频")');
    assert.equal(await page.evaluate('document.querySelector(".admin-modal-backdrop")?.parentElement === document.body'), true);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.waitFor('!document.querySelector(".admin-modal")', { label: 'Esc 关闭生成确认' });
    assert.equal(await page.evaluate('document.activeElement?.textContent?.includes("重新生成音频")'), true, '关闭弹窗应恢复触发按钮焦点');
    console.log('  ok  全量音频操作确认、Portal、Esc 与焦点恢复');

    for (const route of ['customers', 'units', 'sentences', 'pronunciation', 'audio', 'config', 'trash']) {
      await page.evaluate(`document.querySelector('a[href="#/admin/${route}"]').click()`);
      await page.waitFor(`location.hash === "#/admin/${route}" && !document.querySelector(".admin-skeleton")`, { label: `${route} 加载` });
      assert.ok((await page.text()).length > 20, `${route} 应有真实内容`);
    }
    await page.evaluate('document.querySelector(\'a[href="#/admin/vocab"]\').click()');
    await page.waitFor('document.querySelectorAll(".admin-table tbody tr").length > 10', { label: '词条列表' });
    assert.ok((await page.text()).includes('共 315 条'), '词条总数应从接口加载');
    await screenshot('vocab-desktop.png');
    await page.evaluate('document.querySelector(".admin-row-clickable").click()');
    await page.waitFor('document.querySelector(".admin-modal")?.textContent.includes("编辑词条")', { label: '词条编辑弹窗' });
    assert.equal(await page.evaluate('document.activeElement?.closest(".admin-modal") !== null'), true, '打开弹窗应移入焦点');
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.waitFor('!document.querySelector(".admin-modal")');
    console.log('  ok  九项导航、内容列表、词条编辑与键盘操作');

    await page.evaluate('document.querySelector(\'a[href="#/admin"]\').click()');
    await page.waitFor('document.querySelectorAll(".admin-stat").length === 4');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await page.waitFor('document.querySelector(".admin-menu-toggle")?.getBoundingClientRect().width > 0');
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, '总览手机端不应横向溢出');
    await page.evaluate('document.querySelector(".admin-menu-toggle").focus(); document.querySelector(".admin-menu-toggle").click()');
    await page.waitFor('document.querySelector(".admin-shell.menu-open")');
    await page.waitFor('document.activeElement === document.querySelector(".admin-side-close")', { label: '手机导航打开后聚焦关闭按钮' });
    assert.equal(await page.evaluate('document.querySelector(".admin-main").inert'), true, '抽屉打开时主工作区不可交互');
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 8 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
    assert.equal(await page.evaluate('document.activeElement?.closest(".admin-side") !== null'), true, 'Tab 焦点应约束在导航内');
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.waitFor('!document.querySelector(".menu-open") && document.querySelector(".admin-side").getBoundingClientRect().right <= 0', { label: 'Esc 完整关闭手机导航' });
    assert.equal(await page.evaluate('document.activeElement === document.querySelector(".admin-menu-toggle")'), true);
    await page.evaluate('document.querySelector(".admin-menu-toggle").focus(); document.querySelector(".admin-menu-toggle").click()');
    await page.waitFor('document.querySelector(".admin-shell.menu-open")');
    await screenshot('navigation-mobile.png');
    await page.evaluate('document.querySelector(\'a[href="#/admin/vocab"]\').click()');
    await page.waitFor('location.hash === "#/admin/vocab" && !document.querySelector(".menu-open") && document.querySelector(".admin-table-wrap")');
    assert.equal(await page.evaluate('document.querySelector(".admin-side").getBoundingClientRect().right <= 0'), true, '关闭手机菜单后侧栏应完全离开视口');
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, '词条页手机端不应横向溢出');
    assert.equal(await page.evaluate('document.querySelector(".admin-table-wrap")?.scrollWidth > document.querySelector(".admin-table-wrap")?.clientWidth'), true, '后台表格保留横向滚动');
    await screenshot('vocab-mobile.png');
    console.log('  ok  390px 手机抽屉导航、无页面溢出、表格横向滚动');
    console.log('admin smoke 通过');
  } finally {
    await page?.close();
    cdp?.close();
    chrome?.stop();
    stopAll([api]);
    await new Promise((resolve) => site.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 200));
    removeTempDir(dataDir);
    removeTempDir(profileDir);
  }
}

await main().catch((error) => {
  console.error(error);
  process.exit(1);
});
