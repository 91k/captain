import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import type { ReactNode } from 'react';
import { baseOptions } from '@/lib/layout';
import { source } from '@/lib/source';

export default ({ children }: { children: ReactNode }) => (
  <DocsLayout {...baseOptions('en')} tree={source.getPageTree('en')}>{children}</DocsLayout>
);
