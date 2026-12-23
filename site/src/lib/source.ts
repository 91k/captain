import { createElement } from 'react';
import { llms, loader } from 'fumadocs-core/source';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { defineDocs } from 'fumadocs-mdx/macro';
import { i18n } from './i18n';

const docs = defineDocs({ dir: 'content/docs', docs: { schema: pageSchema }, meta: { schema: metaSchema } });

const LOGOS: Record<string, string> = { recaptcha: 'recaptcha.svg', geetest: 'geetest.png', cloudflare: 'cloudflare.svg' };

export const source = loader(docs.toFumadocsSource(), {
  baseUrl: '/',
  i18n,
  icon: (name) => (name && LOGOS[name] ? createElement('img', { src: '/logos/' + LOGOS[name], alt: '' }) : undefined),
});

export const docsLlms = llms(source, {
  renderPage: async (page) => `# ${page.data.title} (${page.url})\n\n${await page.data.getText('processed')}`,
  // The files are served under `/llms.mdx`.
  renderUrl: (item) => (/^\/.*\.(md|txt)$/.test(item.url) ? `/llms.mdx${item.url}` : item.url),
});
