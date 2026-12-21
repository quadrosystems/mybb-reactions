'use strict';
// Run after npm run build. All forum and Core requests are served locally.
const assert = require('assert').strict;
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    const page = await browser.newPage({serviceWorkers: 'block'});
    page.setDefaultTimeout(5000);
    const writes = [], reads = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let active = false;
    let waitForRead;
    await page.route('**/*', route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/viewtopic.php') {
        const early = new URL(request.url()).search === '?early';
        const scripts = '<script>var BoardID = 10, UserID = 20, GroupID = 4;</script>' +
          '<script src="/plugin.js"></script><script>window.firstPlugin = ReactionsPlugin;' +
          'ReactionsPlugin.setConfig({elemSelector: ".custom"});</script><script src="/plugin.js?again"></script>';
        return route.fulfill({contentType: 'text/html', body: (early ? scripts : '') +
          '<div id="pun-viewtopic"><div id="p40" class="post"><div class="post-body"><div class="custom"></div></div></div></div>'});
      }
      if (path === '/plugin.js') return route.fulfill({path: 'dist/index.js', contentType: 'application/javascript;charset=windows-1251'});
      if (path === '/old.js') return route.fulfill({contentType: 'application/javascript',
        body: 'var ReactionsPlugin = {init() {}, setConfig() {}};'});
      if (path === '/api.php') return route.fulfill({json: {response: [{id: 40, user_id: 30}]}});
      if (path !== '/rusff.php') return route.abort();
      const {method, params} = request.postDataJSON();
      const headers = {'access-control-allow-origin': '*'};
      if (method === 'reactions/index') {
        const users = [{user: {user_id: 20, user_login: 'Alice'}, created_at: 100}];
        reads.push(params.post_ids);
        const result = params.post_ids.map(post_id => ({post_id, reactions: {'+1': users}}));
        if (waitForRead) return waitForRead.then(() => route.fulfill({headers, json: {result}}));
        return route.fulfill({headers, json: {result}});
      }
      writes.push(method);
      return route.fulfill({headers, json: active ? {result: {success: true}} : {error: {code: -32011}}});
    });

    async function open(user, group) {
      await page.goto('https://forum.test/viewtopic.php');
      await page.evaluate(([UserID, GroupID]) => {
        Object.assign(window, {BoardID: 10, UserID, GroupID, UserLogin: 'Alice',
          Rusff: {sets: {reactions: {limitReactionsNumber: 1}}}});
      }, [user, group]);
      await page.addScriptTag({url: '/plugin.js'});
      await page.locator('.reaction-counter').waitFor();
    }

    await open(20, 4);
    const counter = page.locator('.reaction-counter');
    const picker = page.locator('.reaction-picker-button');
    assert.equal(await picker.count(), 0);
    await counter.click();
    const alert = page.locator('.reactions-root [role=alert]');
    assert.match(await alert.innerText(), /Реакции недоступны/);
    assert.equal(await counter.innerText(), '1');
    active = true;
    await counter.click();
    await picker.waitFor();
    assert.equal(await counter.count(), 0);
    assert.equal(await alert.count(), 0);
    await open(31, 4);
    await counter.click();
    await picker.waitFor({state: 'detached'});
    assert.equal(await counter.innerText(), '2');
    await open('1', 3);
    assert.equal(await picker.count(), 0);
    await counter.click();
    assert.deepEqual(writes, ['reactions/delete', 'reactions/delete', 'reactions/add']);
    console.log('PASS LabX limit, rejected change, retry, second participant and read-only guest');

    reads.length = 0;
    await open(20, 4);
    await page.evaluate(() => {
      window.firstPlugin = ReactionsPlugin;
      window.firstPanel = document.querySelector('.reactions-root');
      window.styleCount = document.querySelectorAll('style').length;
    });
    await page.addScriptTag({url: '/plugin.js?manual'});
    assert(await page.evaluate(() => ReactionsPlugin === firstPlugin), 'the second script must reuse the plugin');
    await page.evaluate(() => {
      ReactionsPlugin.setConfig({elemSelector: '.custom', includeCategories: ['foods']});
      ReactionsPlugin.init();
    });
    await page.locator('.custom .reaction-picker-button').waitFor();
    assert.equal(await counter.count(), 0, 'a late filter must apply to the existing panel');
    await page.evaluate(() => ReactionsPlugin.setConfig({elemSelector: '.custom', limitReactionsNumber: 1}));
    await counter.waitFor();
    assert.equal(await picker.count(), 0);
    assert(await page.evaluate(() => document.querySelector('.custom .reactions-root') === firstPanel));

    let release;
    waitForRead = new Promise(resolve => { release = resolve; });
    const pending = page.waitForRequest(request => request.url().endsWith('/rusff.php'));
    await page.evaluate(() => {
      const reply = document.querySelector('#p40').cloneNode(true);
      reply.id = 'p41';
      reply.querySelector('.reactions-root').remove();
      document.querySelector('#pun-viewtopic').append(reply);
      document.dispatchEvent(new Event('pun_post'));
    });
    await pending;
    await page.addScriptTag({url: '/plugin.js?again'});
    await page.evaluate(() => {
      document.dispatchEvent(new Event('pun_main_ready'));
      ReactionsPlugin.init();
    });
    release();
    await page.locator('#p41 .custom .reaction-counter').waitFor();
    await page.evaluate(() => {
      document.querySelector('#p40 .post-body').innerHTML = '<div class="custom"></div>';
      document.dispatchEvent(new Event('pun_edit'));
    });
    assert.equal(await page.locator('.reactions-root').count(), 2);
    assert(await page.evaluate(() => document.querySelector('#p40 .custom .reactions-root') === firstPanel));
    assert(await page.evaluate(() => document.querySelectorAll('style').length === styleCount));
    assert.deepEqual(reads, [[40], [41]]);
    console.log('PASS duplicate scripts after render and during AJAX, manual settings and edit');

    // Older builds replace the global without checking it. Simulate only that side effect.
    await page.addScriptTag({url: '/old.js'});
    await page.evaluate(() => {
      window.manualPlugin = ReactionsPlugin;
      firstPlugin.init();
      document.dispatchEvent(new Event('pun_post'));
    });
    await page.addScriptTag({url: '/plugin.js?after-old'});
    assert(await page.evaluate(() => ReactionsPlugin === manualPlugin));
    assert.equal(await page.locator('.reactions-root').count(), 0);
    assert.deepEqual(reads, [[40], [41]]);
    console.log('PASS manual legacy plugin wins in either load order');

    reads.length = 0;
    waitForRead = null;
    await page.goto('https://forum.test/viewtopic.php?early');
    await page.locator('.custom .reaction-counter').waitFor();
    assert(await page.evaluate(() => ReactionsPlugin === firstPlugin));
    assert.deepEqual(reads, [[40]]);
    assert.deepEqual(errors, []);
    console.log('PASS two scripts before DOMContentLoaded preserve manual settings and read once');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
