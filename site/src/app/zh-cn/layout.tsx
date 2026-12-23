import type { ReactNode } from 'react';
import { Root } from '@/components/Root';

export { metadata } from '@/components/Root';
export default ({ children }: { children: ReactNode }) => <Root lang="zh-cn">{children}</Root>;
