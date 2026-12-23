import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import type { ReactNode } from 'react';
import { baseOptions } from '@/lib/layout';
import { source } from '@/lib/source';

export default ({ children }: { children: ReactNode }) => (
  <DocsLayout {...baseOptions('zh-cn')} tree={source.getPageTree('zh-cn')}>{children}</DocsLayout>
);
