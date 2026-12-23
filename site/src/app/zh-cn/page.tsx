import { alternates } from '@/components/Doc';
import { Home } from '@/components/Home';

export const metadata = { alternates: alternates('', 'zh-cn') };
export default () => <Home lang="zh-cn" />;
