// Model compatibility tables from src/lib/models.ts.
//   <ModelTable />                        every model: where it runs, price, tested or not
//   <ModelTable service="recaptcha-v2" /> results for one captcha, best first
import { models, type ServiceId } from '@/lib/models';

interface Props {
	service?: ServiceId;
	lang?: 'en' | 'zh';
}

export function ModelTable({ service, lang = 'en' }: Props) {
	const t = {
		en: { model: 'Model', via: 'Via', price: '$ / 1M tokens', status: 'Status', tested: '✅ tested', untested: 'not tested', success: 'Success', median: 'Median', cost: '$ / 1k solves', setup: 'Setup', local: 'Local', free: 'free' },
		zh: { model: '模型', via: '服务方式', price: '每百万 token', status: '状态', tested: '✅ 已测试', untested: '未测试', success: '成功率', median: '中位耗时', cost: '每千次成本', setup: '测试方式', local: '本地', free: '免费' },
	}[lang];

	const via = (v: string) => (v === 'Local' ? t.local : v);
	const usd = (v: number) => (v === 0 ? t.free : '$' + v.toPrecision(2));

	const ranked = service
		? models
				.flatMap((m) => (m.results[service] ? [{ m, r: m.results[service]! }] : []))
				// Live runs first: they faced the real widget. Then success, then cost.
				.sort((a, b) => Number(!a.r.medianS) - Number(!b.r.medianS) || b.r.verified / b.r.runs - a.r.verified / a.r.runs || a.r.costPer1k - b.r.costPer1k)
		: [];
	// A setup shared by every row says nothing; the page text covers it.
	const showSetup = new Set(ranked.map(({ r }) => r.setup)).size > 1;

	return service ? (
		<table>
			<thead><tr><th>{t.model}</th><th>{t.success}</th><th>{t.median}</th><th>{t.cost}</th>{showSetup && <th>{t.setup}</th>}</tr></thead>
			<tbody>
				{ranked.map(({ m, r }) => (
					<tr key={m.id + m.via}>
						<td><code>{m.id}</code></td>
						<td><strong>{Math.round((r.verified / r.runs) * 100)}%</strong> ({r.verified}/{r.runs})</td>
						<td>{r.medianS ? r.medianS + ' s' : '–'}</td>
						<td>{usd(r.costPer1k)}</td>
						{showSetup && <td>{lang === 'zh' ? r.setupZh : r.setup}</td>}
					</tr>
				))}
			</tbody>
		</table>
	) : (
		<table>
			<thead><tr><th>{t.model}</th><th>{t.via}</th><th>{t.price}</th><th>{t.status}</th></tr></thead>
			<tbody>
				{models.map((m) => (
					<tr key={m.id + m.via}>
						<td><code>{m.id}</code></td>
						<td>{via(m.via)}</td>
						<td>{usd(m.pricePerM)}</td>
						<td>{m.broken ? (lang === 'zh' ? m.brokenZh : m.broken) : Object.keys(m.results).length ? t.tested : t.untested}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}
