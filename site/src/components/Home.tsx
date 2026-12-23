import Link from 'next/link';
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import { DocsBody } from 'fumadocs-ui/layouts/docs/page';
import hero from '@/images/hero.webp';
import type { Lang } from '@/lib/i18n';
import { baseOptions, NAME, REPO } from '@/lib/layout';
import { source } from '@/lib/source';
import { AsciiSea } from './AsciiSea';
import { components } from './mdx';

const TEXT = {
  en: {
    tagline: 'Post a task, get a token. Real browsers do the clicking, and a decision model only has to answer “yes or no?” and “where?”.',
    start: 'Solve your first captcha', github: 'View on GitHub', docs: 'Documentation', to: '/start/quickstart/',
    art: 'An orca girl in a captain\'s coat floats on a calm sea while an orca swims beneath her',
  },
  'zh-cn': {
    tagline: "提交任务，拿到 token。真实浏览器负责点击，决策模型只需回答“是还是否”和“在哪里”。",
    start: "求解第一个验证码", github: "在 GitHub 上查看", docs: '文档', to: '/zh-cn/start/quickstart/',
    art: '身穿船长大衣的虎鲸少女漂浮在平静的海面上，一头虎鲸从她身下游过',
  },
};

export async function Home({ lang }: { lang: Lang }) {
  const t = TEXT[lang];
  const { body: Body } = await source.getPage([], lang)!.data.load();
  return (
    <HomeLayout {...baseOptions(lang)} links={[{ text: t.docs, url: t.to }]}>
      <section className="hero">
        <AsciiSea />
        <div className="hero-inner">
          <div className="hero-text">
            <h1>{NAME}</h1>
            <p>{t.tagline}</p>
            <div className="hero-links">
              <Link href={t.to} className="primary">{t.start}</Link>
              <a href={REPO}>{t.github}</a>
            </div>
          </div>
          <img src={hero.src} alt={t.art} width={hero.width} height={hero.height} />
        </div>
      </section>
      <DocsBody className="mx-auto w-full max-w-5xl px-5 py-14"><Body components={components} /></DocsBody>
    </HomeLayout>
  );
}
