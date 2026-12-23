import { zhCN } from '@fumadocs/language/zh-cn';
import { uiTranslations } from 'fumadocs-ui/i18n';
import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import logo from '@/images/logo.png';
import { home, i18n, type Lang } from './i18n';

// The project's name and repository live here and in the page text only.
export const NAME = 'Captain';
export const REPO = 'https://github.com/ichioda/captain';
export const SITE = 'https://captain.udp.re';

export const translations = i18n
  .translations()
  .extend(uiTranslations())
  .preset('zh-cn', zhCN())
  .add({ en: { displayName: 'English' }, 'zh-cn': { displayName: '简体中文' } });

export function baseOptions(lang: Lang): BaseLayoutProps {
  return {
    githubUrl: REPO,
    nav: {
      url: home(lang),
      title: (
        <span className="wordmark">
          <img src={logo.src} alt="" width={28} height={28} />
          {NAME}
        </span>
      ),
    },
  };
}
