// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// The project's name and repository live here and in the page text only.
const NAME = 'captain';
const REPO = 'https://github.com/ichioda/captain';

export default defineConfig({
	integrations: [
		starlight({
			title: NAME,
			description: 'A model-agnostic, multi-service captcha solving framework.',
			social: [{ icon: 'github', label: 'GitHub', href: REPO }],
			editLink: { baseUrl: REPO + '/edit/main/site/' },
			defaultLocale: 'root',
			locales: {
				root: { label: 'English', lang: 'en' },
				'zh-cn': { label: '简体中文', lang: 'zh-CN' },
			},
			sidebar: [
				{
					label: 'Start here',
					translations: { 'zh-CN': '开始' },
					items: ['start/quickstart', 'start/docker'],
				},
				{ label: 'Model compatibility', translations: { 'zh-CN': '模型兼容性' }, slug: 'models' },
				{
					label: 'Guides',
					translations: { 'zh-CN': '指南' },
					items: ['guides/models', 'guides/api', 'guides/configuration'],
				},
				{
					label: 'Captchas',
					translations: { 'zh-CN': '验证码' },
					items: ['captchas/recaptcha-v2', 'captchas/geetest-v4-slider'],
				},
				{
					label: 'Project',
					translations: { 'zh-CN': '项目' },
					items: ['project/benchmarks', 'project/contributing', 'project/responsible-use'],
				},
			],
		}),
	],
});
