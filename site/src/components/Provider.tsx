'use client';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { ComponentProps, ReactNode } from 'react';
import SearchDialog from './search';

/** The same page in the other language. A full load, as each language has its own root layout. */
function switchTo(lang: string) {
  const path = location.pathname.replace(/^\/zh-cn(?=\/)/, '');
  location.assign((lang === 'en' ? '' : '/' + lang) + path);
}

export function Provider({ i18n, children }: { i18n: NonNullable<ComponentProps<typeof RootProvider>['i18n']>; children: ReactNode }) {
  return <RootProvider i18n={{ ...i18n, onLocaleChange: switchTo }} search={{ SearchDialog }}>{children}</RootProvider>;
}
