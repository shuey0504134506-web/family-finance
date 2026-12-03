import type { Plugin } from 'vite';

/** React's Vite plugin force-includes custom JSX runtimes in prebundling.
 * Keep this app-local runtime in the same module graph as the language store.
 */
export function localeRuntimePlugin(): Plugin {
  return {
    name: 'family-finance-localized-jsx-singleton',
    configResolved(config) {
      const runtime = ['ff-i18n/jsx-runtime', 'ff-i18n/jsx-dev-runtime'];
      config.optimizeDeps.include = config.optimizeDeps.include?.filter(name => !runtime.includes(name));
      config.optimizeDeps.exclude = [...new Set([...(config.optimizeDeps.exclude ?? []), ...runtime])];
    },
  };
}
