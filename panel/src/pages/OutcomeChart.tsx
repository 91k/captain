import { useMemo } from 'react';
import { Chart, type KumoChartOption } from '@cloudflare/kumo';
import { BarChart } from 'echarts/charts';
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import type { Overview, Status } from '../api';
import { OUTCOME } from '../words';

echarts.use([BarChart, GridComponent, TooltipComponent, AriaComponent, CanvasRenderer]);

// The canvas needs plain colors: the values of --solved, --failed and --errored.
const LIGHT = { success: '#2a86b8', fail: '#d10026', error: '#c98500', surface: '#ffffff', ink: '#5b6470', grid: '#e6eaed', tip: '#1b1d24' };
const DARK = { success: '#3d95c6', fail: '#e5384f', error: '#c98500', surface: '#11242e', ink: '#a5adb6', grid: '#25434f', tip: '#eef2f5' };
const STACK: Status[] = ['success', 'fail', 'error'];

export default function OutcomeChart({ buckets, range, dark }: { buckets: Overview['buckets']; range: string; dark: boolean }) {
  const options = useMemo<KumoChartOption>(() => {
    const colors = dark ? DARK : LIGHT;
    const label = (t: number, long = false) => {
      const at = new Date(t);
      const day = at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const time = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      return range === '24h' ? time : range === '30d' || !long ? day : `${day}, ${time}`;
    };
    // The rounded end belongs to the topmost segment of each bar only.
    const top = buckets.map((bucket) => STACK.findLast((status) => bucket[status] > 0));
    return {
      animationDuration: 300,
      grid: { left: 0, right: 4, top: 12, bottom: 0, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: dark ? 'rgba(255,255,255,0.06)' : 'rgba(20,40,60,0.06)' } },
        backgroundColor: colors.surface,
        borderColor: colors.grid,
        textStyle: { color: colors.tip, fontFamily: 'Figtree Variable', fontSize: 14 },
        order: 'seriesDesc'
      },
      xAxis: {
        type: 'category',
        data: buckets.map(({ t }) => label(t, true)),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: colors.grid } },
        axisLabel: { color: colors.ink, fontFamily: 'Figtree Variable', hideOverlap: true, formatter: (_: string, i: number) => label(buckets[i].t) }
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitNumber: 4,
        axisLabel: { color: colors.ink, fontFamily: 'Figtree Variable' },
        splitLine: { lineStyle: { color: colors.grid } }
      },
      series: STACK.map((status) => ({
        name: OUTCOME[status].label,
        type: 'bar',
        stack: 'runs',
        barMaxWidth: 22,
        barCategoryGap: '28%',
        itemStyle: { color: colors[status], borderColor: colors.surface, borderWidth: 1 },
        data: buckets.map((bucket, i) => ({ value: bucket[status], itemStyle: { borderRadius: top[i] === status ? [4, 4, 0, 0] : 0 } }))
      }))
    } as KumoChartOption;
  }, [buckets, range, dark]);

  return <Chart echarts={echarts} options={options} height={260} isDarkMode={dark} />;
}
