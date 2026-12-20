import type ReactionsPlugin from './ReactionsPlugin';

// Both the forum and LabX can load this bundle. Check before running either
// the style loader or the module that subscribes to forum events.
const load = (): typeof ReactionsPlugin => {
  const existing = (window as Window & { ReactionsPlugin?: typeof ReactionsPlugin }).ReactionsPlugin;
  if (typeof existing?.init === 'function' && typeof existing.setConfig === 'function') {
    return existing;
  }
  require('./index.scss');
  return require('./ReactionsPlugin').default;
};

export default load();
