import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DocsBody, DocsDescription, DocsPage, DocsTitle, MarkdownCopyButton, ViewOptionsPopover } from 'fumadocs-ui/layouts/docs/page';
import type { Lang } from '@/lib/i18n';
import { REPO } from '@/lib/layout';
import { source } from '@/lib/source';
import { components } from './mdx';

// One pair of route files per language uses these.
export type Props = { params: Promise<{ slug: string[] }> };

export const docRoute = (lang: Lang) => ({
  async Page({ params }: Props) {
    const page = source.getPage((await params).slug, lang);
    if (!page) notFound();
    const { body: Body, toc } = await page.data.load();
    const markdown = `/llms.mdx${page.url}.md`;
    return (
      <DocsPage toc={toc}>
        <DocsTitle>{page.data.title}</DocsTitle>
        <DocsDescription className="mb-0">{page.data.description}</DocsDescription>
        <div className="flex items-center gap-2 border-b pb-6">
          <MarkdownCopyButton markdownUrl={markdown} />
          <ViewOptionsPopover markdownUrl={markdown} githubUrl={`${REPO}/blob/main/site/content/docs/${page.path}`} />
        </div>
        <DocsBody><Body components={components} /></DocsBody>
      </DocsPage>
    );
  },
  params: () => source.getPages(lang).filter((page) => page.slugs.length).map((page) => ({ slug: page.slugs })),
  async metadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params;
    const page = source.getPage(slug, lang);
    if (!page) notFound();
    return { title: page.data.title, description: page.data.description, alternates: alternates(slug.join('/') + '/', lang) };
  },
});

export const alternates = (path: string, lang: Lang) => ({
  canonical: (lang === 'en' ? '/' : '/zh-cn/') + path,
  languages: { en: '/' + path, 'zh-CN': '/zh-cn/' + path },
});
