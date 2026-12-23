import { defineI18n } from 'fumadocs-core/i18n';

export const i18n = defineI18n({
  defaultLanguage: 'en',
  languages: ['en', 'zh-cn'],
  // English has no prefix. The two route trees in `app/` do this, as a static site has no proxy.
  hideLocale: 'default-locale',
  parser: 'dir',
});
export type Lang = 'en' | 'zh-cn';
export const home = (lang: Lang) => (lang === 'en' ? '/' : '/zh-cn/');
