'use strict';
const assert = require('assert').strict;
const fs = require('fs');
const vm = require('vm');
const ts = require('typescript');

const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2018, esModuleInterop: true},
}).outputText;
const pluginCode = compile('src/ReactionsPlugin.ts');
const emojiCode = compile('src/utils/emoji.ts');
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(config = {}) {
  const posts = new Map(), events = new Map(), requests = [], errors = [];
  const topic = {
    getAttribute: key => ({'data-topic-id': '4', 'data-forum-id': '2', 'data-cat-id': '1'})[key],
    querySelectorAll: () => Array.from(posts.values()),
    contains: post => posts.get(post.id) === post,
  };
  const document = {
    location: {pathname: '/viewtopic.php'}, readyState: 'loading',
    getElementById: id => id === 'pun-viewtopic' ? topic : posts.get(id),
    querySelectorAll: topic.querySelectorAll,
    createElement: () => ({classList: {add() {}}, remove() {}}),
    addEventListener: (name, handler) => events.set(name, handler),
  };
  function add(id, selector = '.post-body') {
    const panels = [];
    const target = {
      contains: root => panels.includes(root),
      querySelector: () => panels[0],
      append: root => panels.push(root),
    };
    posts.set(id, {id, querySelector: name => name === selector ? target : null});
    return panels;
  }
  function fire(name) {
    if (events.has(name)) events.get(name)({type: name});
  }
  const jQuery = () => jQuery.fn;
  jQuery.fn = {on: (names, handler) => names.split(' ').forEach(name => events.set(name, handler))};
  const window = {BoardID: 42, jQuery, addEventListener: document.addEventListener};

  // Exercise the real configuration and filter. Stand in for MyBB, React DOM and Core.
  const emoji = {};
  vm.runInNewContext(emojiCode, {exports: emoji, require});
  const modules = {
    './api': {reactionsIndex: (board, ids) => new Promise((resolve, reject) => {
      requests.push({board, ids: Array.from(ids), resolve, reject});
    })},
    './utils/logger': {info() {}, debug() {}, error: (...args) => errors.push(args)},
    './utils/emoji': emoji,
    './ReactionsContainer': () => null,
    'react-dom': {
      render(tree, root) { root.props = tree.props.children.props; },
      unmountComponentAtNode(root) { root.unmounted = true; },
    },
  };
  const plugin = {};
  vm.runInNewContext(pluginCode, {exports: plugin, require: id => modules[id] || require(id), window, document, process});
  plugin.default.setConfig(config);
  function ready() {
    document.readyState = 'interactive';
    fire('DOMContentLoaded');
  }
  return {add, fire, ready, requests, errors, posts, plugin: plugin.default};
}

async function check() {
  const f = fixture();
  const original = f.add('p46');
  f.ready();
  await flush();
  assert.deepEqual(f.requests[0].ids, [46]);
  f.requests[0].resolve([{postId: 46, reactions: []}]);
  await flush();
  assert.equal(original.length, 1);
  const added = f.add('p47');
  f.fire('pun_post');
  await flush();
  assert.equal(f.requests.length, 2, 'pun_post must load the new AJAX reply without a reload');
  assert.deepEqual(f.requests[1].ids, [47]);
  assert.equal(f.requests[1].board, 42);
  f.fire('pun_post');
  f.fire('pun_main_ready');
  await flush();
  assert.equal(f.requests.length, 2, 'a pending post must not be loaded twice');
  f.requests[1].resolve([{postId: 47, reactions: []}]);
  await flush();
  assert.equal(added.length, 1);
  assert.equal(original.length, 1);
  console.log('PASS AJAX reply and overlapping events');

  const custom = fixture({elemSelector: '.post-content', includeCategories: ['foods'],
    customEmojis: [{id: '_cat', url: 'https://example.invalid/cat.png'}], limitReactionsNumber: 1});
  custom.ready();
  await flush();
  custom.add('p48', '.post-content');
  custom.add('p49', '.post-content');
  custom.add('p50');
  custom.add('preview', '.post-content');
  custom.fire('pun_main_ready');
  await flush();
  assert.deepEqual(custom.requests[0].ids, [48, 49]);
  const replacement = custom.add('p48', '.post-content');
  custom.posts.delete('p49');
  custom.requests[0].resolve([48, 49].map(postId => ({
    postId, reactions: ['apple', 'grin', '_cat', '_missing'].map(reactionCode => ({reactionCode})),
  })));
  await flush();
  assert.equal(replacement.length, 1);
  assert.deepEqual(replacement[0].props.reactions.map(r => r.reactionCode), ['apple', '_cat']);
  const edited = custom.add('p48', '.post-content');
  custom.fire('pun_edit');
  await flush();
  assert.equal(edited.length, 1);
  assert.equal(edited[0], replacement[0], 'editing must preserve the mounted React panel');
  custom.plugin.init();
  custom.fire('pun_edit');
  await flush();
  assert.equal(custom.plugin.config.limitReactionsNumber, 1);
  assert.equal(custom.requests.length, 1);
  assert.equal(edited.length, 1);
  custom.posts.delete('p48');
  custom.fire('pun_main_ready');
  await flush();
  assert(edited[0].unmounted);
  assert.deepEqual(custom.errors, []);
  console.log('PASS batch, configuration, replacement during load, edit and removal');

  for (const config of [{disable: true}, {excludeTopicIds: [4]}, {includeForumIds: [3]},
    {excludeForumCategoryIds: [1]}]) {
    const blocked = fixture(config);
    blocked.ready();
    blocked.add('p51');
    blocked.fire('pun_post');
    await flush();
    assert.equal(blocked.requests.length, 0);
    assert.deepEqual(blocked.errors, []);
  }
  console.log('PASS disabled plugin and excluded topics, forums and categories');

  const retry = fixture();
  const panels = retry.add('p52');
  retry.ready();
  await flush();
  retry.requests[0].reject(new Error('offline'));
  await flush();
  assert.equal(retry.errors.length, 1);
  retry.fire('pun_main_ready');
  await flush();
  assert.deepEqual(retry.requests[1].ids, [52]);
  retry.requests[1].resolve([{postId: 52, reactions: []}]);
  await flush();
  assert.equal(panels.length, 1);
  console.log('PASS retry after failed lookup');
}

check().catch(error => { console.error(error); process.exitCode = 1; });
