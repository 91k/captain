import { alternates } from '@/components/Doc';
import { Home } from '@/components/Home';

export const metadata = { alternates: alternates('', 'en') };
export default () => <Home lang="en" />;
