// The model compatibility data. One entry per model, results keyed by
// captcha service, so a new service is a new key, not a new column.
// Measured numbers come from run records (see docs/results.md).

export type ServiceId = 'recaptcha-v2' | 'recaptcha-v2-offline' | 'geetest-v4-slider';

export interface Result {
	/** Verified by the target's own server, out of `runs`. */
	verified: number;
	runs: number;
	/** Median seconds per verified solve; absent for offline runs. */
	medianS?: number;
	/** Measured model cost in USD per 1,000 verified solves. */
	costPer1k: number;
	/** How it was run, in a few words. */
	setup: string;
	setupZh: string;
}

export interface Model {
	id: string;
	via: 'Liquid API' | 'OpenRouter' | 'Local';
	/** USD per million input tokens; decision models bill no output tokens. */
	pricePerM: number;
	results: Partial<Record<ServiceId, Result>>;
	/** Set when the model cannot run captain at all, with the reason. */
	broken?: string;
	brokenZh?: string;
}

const DOCKER = { setup: 'live, Docker, 10 at once, proxies (older harness)', setupZh: '实时，Docker，10 并发，代理（旧版 harness）' };
// 2026-12-19, after the harness fixes for refused presses and repeated sequences.
const BENCH = { setup: 'live, Docker, 10 at once, US residential proxies', setupZh: '实时，Docker，10 并发，美国住宅代理' };
const ISP = { setup: 'live, Docker, 10 at once, 10 ISP proxies', setupZh: '实时，Docker，10 并发，10 个 ISP 代理' };
const SINGLE = { setup: 'live, one IP, one at a time (older harness)', setupZh: '实时，单 IP，串行（旧版 harness）' };
const SAVED = { setup: 'offline, 40 saved challenges', setupZh: '离线，40 道存档题' };

export const models: Model[] = [
	{
		id: 'd1.3-ultra', via: 'Liquid API', pricePerM: 0.042,
		results: {
			'recaptcha-v2': { verified: 48, runs: 50, medianS: 15.9, costPer1k: 0.055, ...DOCKER },
			'geetest-v4-slider': { verified: 48, runs: 50, medianS: 12.3, costPer1k: 0.027, ...DOCKER },
		},
	},
	{
		id: 'typesafe/jev-1.14', via: 'OpenRouter', pricePerM: 0.042,
		results: {
			'recaptcha-v2': { verified: 24, runs: 25, medianS: 27.7, costPer1k: 0.33, ...ISP },
			'geetest-v4-slider': { verified: 40, runs: 40, costPer1k: 0.041, ...SAVED },
		},
	},
	{ id: 'd1.3', via: 'Liquid API', pricePerM: 0.02, results: { 'geetest-v4-slider': { verified: 40, runs: 40, costPer1k: 0.013, ...SAVED } } },
	{ id: 'd1.2', via: 'Liquid API', pricePerM: 0.02, results: { 'geetest-v4-slider': { verified: 40, runs: 40, costPer1k: 0.013, ...SAVED } } },
	{ id: 'd1-2B', via: 'Local', pricePerM: 0, results: { 'geetest-v4-slider': { verified: 40, runs: 40, costPer1k: 0, ...SAVED } } },

	// OpenRouter, reCAPTCHA benchmark of 2026-12-19: 25 solves each.
	{ id: 'cloudflare/clef-flash', via: 'OpenRouter', pricePerM: 0.038, results: { 'recaptcha-v2': { verified: 24, runs: 25, medianS: 23.7, costPer1k: 0.15, ...BENCH } } },
	{ id: 'respan/span-02', via: 'OpenRouter', pricePerM: 0.01, results: { 'recaptcha-v2': { verified: 23, runs: 25, medianS: 24.6, costPer1k: 0.12, ...BENCH } } },
	{ id: 'microsoft/microsoft-decision-1.1', via: 'OpenRouter', pricePerM: 0.042, results: { 'recaptcha-v2': { verified: 22, runs: 25, medianS: 25.8, costPer1k: 0.21, ...BENCH } } },
	{ id: 'perplexity/pplx-decider-v1.2', via: 'OpenRouter', pricePerM: 0.02, results: { 'recaptcha-v2': { verified: 21, runs: 25, medianS: 48.9, costPer1k: 0.089, ...BENCH } } },
	{ id: 'perplexity/pplx-decider-flash-v1.2', via: 'OpenRouter', pricePerM: 0.01, results: { 'recaptcha-v2': { verified: 20, runs: 25, medianS: 24.5, costPer1k: 0.037, ...BENCH } } },
	{ id: 'google/gemini-decision-2', via: 'OpenRouter', pricePerM: 0.1, results: { 'recaptcha-v2': { verified: 20, runs: 25, medianS: 18, costPer1k: 1.2, ...BENCH } } },
	{ id: 'baseten/joey-1', via: 'OpenRouter', pricePerM: 0.01, results: { 'recaptcha-v2': { verified: 12, runs: 25, medianS: 35.5, costPer1k: 0.25, ...ISP } } },

	{ id: 'liquid/d1.3', via: 'OpenRouter', pricePerM: 0.02, results: { 'recaptcha-v2': { verified: 25, runs: 25, medianS: 25.4, costPer1k: 0.044, ...ISP } } },
	{ id: 'liquid/d1.3-ultra', via: 'OpenRouter', pricePerM: 0.042, results: { 'recaptcha-v2': { verified: 25, runs: 25, medianS: 29.3, costPer1k: 0.11, ...ISP } } },

	// Take images on OpenRouter, not benchmarked yet (list of 2026-12-19).
	{ id: 'typesafe/jev-1.16', via: 'OpenRouter', pricePerM: 0.021, results: {} },
	{ id: 'typesafe/jev-1.13', via: 'OpenRouter', pricePerM: 0.042, results: {} },
	{ id: 'liquid/d1.2', via: 'OpenRouter', pricePerM: 0.02, results: {} },
	{ id: 'liquid/d1-ultra', via: 'OpenRouter', pricePerM: 0.042, results: {} },
	{ id: 'perplexity/pplx-decider-v1.3:free', via: 'OpenRouter', pricePerM: 0, results: {} },
	{ id: 'perplexity/pplx-decider-flash-v1.3:free', via: 'OpenRouter', pricePerM: 0, results: {} },
	{ id: 'perplexity/guardian-1-decider', via: 'OpenRouter', pricePerM: 0.02, results: {} },
	{ id: 'cloudflare/clef', via: 'OpenRouter', pricePerM: 0.192, results: {} },
	{ id: 'cloudflare/clef-2', via: 'OpenRouter', pricePerM: 0.24, results: {} },
	{ id: 'cloudflare/clef-omni', via: 'OpenRouter', pricePerM: 0.15, results: {} },
	{ id: 'google/gemini-decision-1', via: 'OpenRouter', pricePerM: 0.1, results: {} },
	{ id: 'baseten/groundhog-1', via: 'OpenRouter', pricePerM: 0.035, results: {} },
	{ id: 'baseten/elephant-1', via: 'OpenRouter', pricePerM: 0.035, results: {} },
	{ id: 'baseten/bison-1', via: 'OpenRouter', pricePerM: 0.1, results: {} },
	{ id: 'baseten/mammoth-1', via: 'OpenRouter', pricePerM: 0.1, results: {} },
	{ id: 'heygen/heygen-decision-1-turbo', via: 'OpenRouter', pricePerM: 0.09, results: {} },
	{ id: 'heygen/heygen-decision-1', via: 'OpenRouter', pricePerM: 0.14, results: {} },
	{ id: 'nace-ai/drex-max-v2', via: 'OpenRouter', pricePerM: 0.06, results: {} },
	{ id: 'morph/reflex', via: 'OpenRouter', pricePerM: 0.042, results: {} },
	{ id: 'scaledown/classify-1', via: 'OpenRouter', pricePerM: 0.04, results: {} },
	{ id: 'cloudflare/clairic', via: 'OpenRouter', pricePerM: 0.1, results: {}, broken: '❌ extract questions only', brokenZh: '❌ 仅支持提取类问题' },
	{ id: 'openai/gpt-6-luna-decisions', via: 'OpenRouter', pricePerM: 0.1, results: {}, broken: '❌ images refused', brokenZh: '❌ 拒绝图片' },
];

// Offline reCAPTCHA 3x3, 2026-12-19: 100 grids built from the labelled tiles of
// the ETH reCAPTCHAv2 dataset (CC-BY-4.0), one model call per grid, no browser.
// [grids fully right, median seconds per grid, USD per 1,000 grids]
const OFFLINE_SETUP = { setup: 'offline, 100 labelled 3x3 grids', setupZh: '离线，100 道带标注的 3x3 网格' };
const OFFLINE: Record<string, [number, number, number]> = {
	'liquid/d1.3': [76, 1.2, 0.011],
	'liquid/d1.3-ultra': [78, 1.0, 0.024],
	'liquid/d1.2': [72, 0.9, 0.012],
	'liquid/d1-ultra': [78, 0.9, 0.024],
	'typesafe/jev-1.16': [75, 0.6, 0.023],
	'typesafe/jev-1.14': [61, 0.7, 0.046],
	'typesafe/jev-1.13': [58, 1.0, 0.047],
	'cloudflare/clef-flash': [62, 1.1, 0.044],
	'cloudflare/clef': [65, 1.2, 0.264],
	'cloudflare/clef-2': [68, 1.1, 0.27],
	'cloudflare/clef-omni': [25, 1.3, 0.195],
	'respan/span-02': [70, 0.8, 0.034],
	'microsoft/microsoft-decision-1.1': [77, 1.6, 0.034],
	'perplexity/pplx-decider-v1.2': [72, 1.2, 0.013],
	'perplexity/pplx-decider-flash-v1.2': [57, 1.2, 0.006],
	'perplexity/pplx-decider-v1.3:free': [60, 0.9, 0],
	'perplexity/pplx-decider-flash-v1.3:free': [50, 0.9, 0],
	'perplexity/guardian-1-decider': [71, 0.9, 0.011],
	'google/gemini-decision-2': [82, 2.0, 0.173],
	'google/gemini-decision-1': [74, 3.3, 0.27],
	'baseten/joey-1': [6, 1.7, 0.013],
	'baseten/groundhog-1': [84, 1.2, 0.049],
	'baseten/elephant-1': [67, 1.0, 0.034],
	'baseten/bison-1': [81, 0.8, 0.139],
	'baseten/mammoth-1': [69, 0.9, 0.095],
	'heygen/heygen-decision-1-turbo': [79, 1.3, 0.994],
	'heygen/heygen-decision-1': [81, 1.4, 2.105],
	'nace-ai/drex-max-v2': [69, 1.5, 0.035],
	'morph/reflex': [56, 1.0, 0.056],
	'scaledown/classify-1': [54, 7.9, 0.191]
};
for (const m of models) {
	const r = OFFLINE[m.id];
	if (r) m.results['recaptcha-v2-offline'] = { verified: r[0], runs: 100, medianS: r[1], costPer1k: r[2], ...OFFLINE_SETUP };
}
