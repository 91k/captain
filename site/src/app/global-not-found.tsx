import Link from 'next/link';
import { Root } from '@/components/Root';

export const metadata = { title: 'Page not found | Captain', icons: '/captain.png' };

export default () => (
  <Root lang="en">
    <main className="m-auto p-8 text-center">
      <h1 className="text-4xl font-bold">Page not found</h1>
      <p className="mt-3 text-fd-muted-foreground">The address may be wrong, or the page has moved.</p>
      <Link href="/" className="mt-6 inline-block font-semibold text-fd-primary underline underline-offset-4">Go to the home page</Link>
    </main>
  </Root>
);
