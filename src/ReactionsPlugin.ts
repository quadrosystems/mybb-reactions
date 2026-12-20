import React from 'react';
import ReactDOM from 'react-dom';
import { LogLevel } from 'consola';

import ReactionsContainer from './ReactionsContainer';
import * as api from './api';
import * as emojiUtils from './utils/emoji';
import logger from './utils/logger';

type NormalCategory = 'people' | 'nature' | 'foods' | 'activity' | 'places' | 'objects' | 'symbols' | 'flags';

export type Config = {
  debug: boolean,
  disable: boolean,
  elemSelector: string,
  includeCategories: NormalCategory[],
  customEmojis: {
    id: string,
    url: string,
    category?: string,
  }[],
  excludeTopicIds: number[] | null,
  includeTopicIds: number[] | null,
  excludeForumIds: number[] | null,
  includeForumIds: number[] | null,
  excludeForumCategoryIds: number[] | null,
  includeForumCategoryIds: number[] | null,
  limitReactionsNumber: number,
}

const ALL_NORMAL_CATEGORIES: NormalCategory[] = ['people', 'nature', 'foods', 'activity', 'places', 'objects', 'symbols', 'flags'];


let config: Config;

const validateConfig = (config: Config) => {
  for (const item of config.customEmojis) {
    if (item.id[0] !== '_') {
      const msg = `Custom emoji id '${item.id}' is invalid. All custom emoji ids must start with '_'.`;
      logger.error(msg);
      return false;
    }
  }

  for (const normalCategory of config.includeCategories) {
    if (!ALL_NORMAL_CATEGORIES.includes(normalCategory)) {
      let msg = `Invalid config field includeCategories=${JSON.stringify(config.includeCategories)}.`
      msg += ` It must be subset of ${JSON.stringify(ALL_NORMAL_CATEGORIES)}.`;
      logger.error(msg);
      return false;
    }
  }

  return true;
}

const DEFAULT_CONFIG: Config = {
  debug: process.env.NODE_ENV === 'development' ? true : false,
  disable: false,
  elemSelector: '.post-body',
  includeCategories: ALL_NORMAL_CATEGORIES,
  customEmojis: [],
  excludeTopicIds: null,
  includeTopicIds: null,
  excludeForumIds: null,
  includeForumIds: null,
  excludeForumCategoryIds: null,
  includeForumCategoryIds: null,
  limitReactionsNumber: 0,
};

const setConfig = (newConfig?: Partial<Config>) => {
  config = {
    ...DEFAULT_CONFIG,
    ...(newConfig || {}),
  };

  if (!validateConfig(config)) {
    return;
  }

  if (config.debug) {
    logger.level = LogLevel.Debug;
  } else {
    logger.level = LogLevel.Info;
  }

  emojiUtils.setConfig(config);

  logger.info(`SET CONFIG:`, config);
  // A manual setConfig can follow the automatic render. Keep React state
  // while applying the new limits, emoji filter and placement.
  if (unsubscribe) {
    roots.forEach(panel => panel.render());
    refresh();
  }
}

const getEnabledTopic = () => {
  const topic = document.getElementById('pun-viewtopic');
  if (!topic || config.disable) {
    return;
  }

  const topicId = parseInt(topic.getAttribute('data-topic-id'), 10);
  logger.debug([
    `Current page's topicId=${topicId};`,
    `config.excludeTopicIds=${config.excludeTopicIds && ('[' + config.excludeTopicIds.join(',') + '];')}`,
    `config.includeTopicIds=${config.includeTopicIds && ('[' + config.includeTopicIds.join(',') + '];')}`,
  ].join(' '));
  if (config.excludeTopicIds && config.includeTopicIds) {
    logger.error(`Options excludeTopicIds and includeTopicIds can't be used simultaneously.`);
    return;
  }
  if (config.excludeTopicIds && config.excludeTopicIds.includes(topicId)) {
    logger.info(`This page's topicId is in config.excludeTopicIds.`);
    return;
  }
  if (config.includeTopicIds && !config.includeTopicIds.includes(topicId)) {
    logger.info(`This page's topicId is not in config.includeTopicIds.`);
    return;
  }

  const forumId = parseInt(topic.getAttribute('data-forum-id'), 10);
  logger.debug([
    `Current page's forumId=${forumId};`,
    `config.excludeForumIds=${config.excludeForumIds && ('[' + config.excludeForumIds.join(',') + '];')}`,
    `config.includeForumIds=${config.includeForumIds && ('[' + config.includeForumIds.join(',') + '];')}`,
  ].join(' '));
  if (config.excludeForumIds && config.includeForumIds) {
    logger.error(`Options excludeForumIds and includeForumIds can't be used simultaneously.`);
    return;
  }
  if (config.excludeForumIds && config.excludeForumIds.includes(forumId)) {
    logger.info(`This page's forumId is in config.excludeForumIds.`);
    return;
  }
  if (config.includeForumIds && !config.includeForumIds.includes(forumId)) {
    logger.info(`This page's forumId is not in config.includeForumIds.`);
    return;
  }

  const forumCategoryId = parseInt(topic.getAttribute('data-cat-id'), 10);
  logger.debug([
    `Current page's forumCategoryId=${forumCategoryId};`,
    `config.excludeForumCategoryIds=${config.excludeForumCategoryIds && ('[' + config.excludeForumCategoryIds.join(',') + '];')}`,
    `config.includeForumCategoryIds=${config.includeForumCategoryIds && ('[' + config.includeForumCategoryIds.join(',') + '];')}`,
  ].join(' '));
  if (config.excludeForumCategoryIds && config.includeForumCategoryIds) {
    logger.error(`Options excludeForumCategoryIds and includeForumCategoryIds can't be used simultaneously.`);
    return;
  }
  if (config.excludeForumCategoryIds && config.excludeForumCategoryIds.includes(forumCategoryId)) {
    logger.info(`This page's forumCategoryId is in config.excludeForumCategoryIds.`);
    return;
  }
  if (config.includeForumCategoryIds && !config.includeForumCategoryIds.includes(forumCategoryId)) {
    logger.info(`This page's forumCategoryId is not in config.includeForumCategoryIds.`);
    return;
  }
  return topic;
};

type Panel = { root: HTMLDivElement, render: () => void };
const roots = new Map<number, Panel>();
const pending = new Set<number>();

const unmount = ({root}: Panel, id: number) => {
  ReactDOM.unmountComponentAtNode(root);
  root.remove();
  roots.delete(id);
};

// On edit MyBB can replace the post contents. Reuse the live React panel
// (including its state and listeners) instead of a copy of its HTML.
const attach = (target: Element, root: HTMLDivElement) => {
  if (root.parentNode === target) return;
  const copy = target.querySelector('.reactions-root');
  if (copy && copy !== root) copy.replaceWith(root);
  else target.append(root);
};

const syncPosts = async () => {
  if (stopIfReplaced()) return;
  const topic = getEnabledTopic();
  const targets = new Map<number, Element>();
  topic?.querySelectorAll('.post[id^="p"]').forEach((post) => {
    if (!/^p[1-9]\d*$/.test(post.id)) return;
    const id = Number(post.id.slice(1));
    if (!Number.isSafeInteger(id) || pending.has(id)) return;
    const target = post.querySelector(config.elemSelector);
    if (target) targets.set(id, target);
  });

  roots.forEach((panel, id) => {
    const target = targets.get(id);
    if (target) {
      attach(target, panel.root);
      targets.delete(id);
    } else {
      unmount(panel, id);
    }
  });

  if (!targets.size) return;

  const postIds = Array.from(targets.keys());
  postIds.forEach(id => pending.add(id));
  try {
    logger.info(`Loading reactions for posts: ${postIds.join(', ')}.`);
    const data = await api.reactionsIndex((window as any).BoardID, postIds);
    if (stopIfReplaced()) return;
    const currentTopic = getEnabledTopic();
    if (!currentTopic) return;

    data.forEach(({ postId, reactions }) => {
      const id = Number(postId);
      if (!targets.has(id) || roots.has(id)) return;
      // An edit may have replaced the target while the request was in flight.
      const post = document.getElementById(`p${id}`);
      if (!post || !currentTopic.contains(post)) return;
      const target = post.querySelector(config.elemSelector);
      if (!target) return;

      const root = document.createElement('div');
      root.className = 'reactions-root';
      const render = () => {
        const panel = React.createElement(ReactionsContainer, {postId: id, reactions});
        ReactDOM.render(React.createElement(React.StrictMode, null, panel), root);
      };
      render();
      roots.set(id, {root, render});
      attach(target, root);
    });
  } finally {
    postIds.forEach(id => pending.delete(id));
  }
};

// Wait for the forum and other handlers to finish updating the post markup.
let scheduled = false;
const refresh = () => {
  if (scheduled) return;
  scheduled = true;
  Promise.resolve().then(() => {
    scheduled = false;
    return syncPosts();
  }).catch(error => logger.error('Не удалось загрузить реакции', error));
};

let unsubscribe: (() => void) | undefined;
let stopped = false;

// Older manual bundles start unconditionally and replace the global export.
// Retire only our own handlers and panels, even if a request is still in flight.
const stopIfReplaced = () => {
  if (stopped) return true;
  const current = forum.ReactionsPlugin;
  if (current === plugin || typeof current?.init !== 'function' || typeof current.setConfig !== 'function') return false;
  stopped = true;
  document.removeEventListener('load', onScriptLoad, true);
  unsubscribe?.();
  unsubscribe = undefined;
  roots.forEach(unmount);
  return true;
};

const onScriptLoad = (event: Event) => {
  if ((event.target as Element)?.tagName === 'SCRIPT') stopIfReplaced();
};

const start = () => {
  if (stopIfReplaced()) return;
  if (!unsubscribe) {
    const events = ['pun_main_ready', 'pun_post', 'pun_edit'];
    const $ = (window as any).jQuery || (window as any).$;
    if (typeof $ === 'function' && $.fn?.on && $.fn.off) {
      const $document = $(document);
      $document.on(events.join(' '), refresh);
      unsubscribe = () => $document.off(events.join(' '), refresh);
    } else {
      events.forEach(event => document.addEventListener(event, refresh));
      unsubscribe = () => events.forEach(event => document.removeEventListener(event, refresh));
    }
    document.addEventListener('load', onScriptLoad, true);
  }
  refresh();
};

const init = async () => {
  if (document.location.pathname !== '/viewtopic.php') return;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
};

const plugin = {
  get config() { return config; },
  init,
  setConfig,
};

// LabX loads the script asynchronously, possibly after DOMContentLoaded.
type ForumSettings = { sets?: { reactions?: Partial<Config> } };
const forum = window as Window & { Rusff?: ForumSettings, RusffCore?: ForumSettings, ReactionsPlugin?: typeof plugin };
setConfig(forum.RusffCore?.sets?.reactions || forum.Rusff?.sets?.reactions);
init();

export { config };

export default plugin;
