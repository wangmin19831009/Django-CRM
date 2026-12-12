import { defineConfig } from '@inlang/paraglide-js';

export default defineConfig({
  outdir: './src/lib/paraglide',
  emitTsDeclarations: true,
  strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
  cookieName: 'crm_locale',
  outputStructure: 'locale-modules'
});
