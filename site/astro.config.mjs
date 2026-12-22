// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// The project's name and repository live here and in the page text only.
const NAME = 'Captain';
const REPO = 'https://github.com/ichioda/captain';

export default defineConfig({
	site: 'https://captain.udp.re',
	integrations: [
		starlight({
			title: NAME,
			logo: { src: './src/assets/logo.png', alt: '' },
			favicon: '/captain.png',
			customCss: ['./src/styles/brand.css'],
			description: 'Solve captchas in real browsers through one HTTP API, with the decision model of your choice.',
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
					items: ['start/quickstart', 'start/docker', 'start/how-it-works'],
				},
				{
					label: 'Captchas',
					translations: { 'zh-CN': '验证码' },
					items: ['captchas/recaptcha-v2', 'captchas/geetest-v4-slider', 'captchas/slide-analysis'],
				},
				{
					label: 'Models',
					translations: { 'zh-CN': '模型' },
					items: ['guides/models', 'models'],
				},
				{
					label: 'Operate',
					translations: { 'zh-CN': '运维' },
					items: ['guides/security', 'guides/troubleshooting'],
				},
				{
					label: 'Reference',
					translations: { 'zh-CN': '参考' },
					items: ['guides/api', 'guides/configuration', 'guides/cli'],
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
