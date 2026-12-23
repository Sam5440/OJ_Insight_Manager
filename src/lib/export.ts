import { save } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { sep } from '@tauri-apps/api/path';
import { isTauri } from './api';
import { getPlatformName } from './platforms';
import { readSavedLocale, type Locale } from './i18n';
import type { DailyPoint, SubmissionItem, ThemeName } from '../types';

const CELL = 12;
const GAP = 4;
const STEP = CELL + GAP;
const LEFT = 80;
const TOP = 48;
const WEEKS = 53;

const level = (n: number, max: number) => {
  if (!n) return 0;
  if (max <= 1) return 4;
  const x = n / max;
  if (x <= 0.2) return 1;
  if (x <= 0.45) return 2;
  if (x <= 0.72) return 3;
  return 4;
};

const EXPORT_PALETTES: Record<ThemeName, {
  bg: string;
  ink: string;
  muted: string;
  faint: string;
  levels: [string, string, string, string, string];
}> = {
  light: {
    bg: '#ffffff',
    ink: '#09090b',
    muted: '#52525b',
    faint: '#6b7280',
    levels: ['#f4f4f5', '#bbf7d0', '#4ade80', '#16a34a', '#166534'],
  },
  dark: {
    bg: '#09090b',
    ink: '#fafafa',
    muted: '#a1a1aa',
    faint: '#8e8e98',
    levels: ['#1e1e24', '#14532d', '#166534', '#22c55e', '#4ade80'],
  },
};

type ExportDay = { day: string; week: number; dow: number; count: number };

function yearDays(year: number, points: Map<string, number>, startDay?: string, endDay?: string) {
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const dec31 = new Date(Date.UTC(year, 11, 31));
  const firstSunday = new Date(jan1);
  firstSunday.setUTCDate(jan1.getUTCDate() - jan1.getUTCDay());
  const rows: ExportDay[] = [];
  for (let d = new Date(firstSunday); d <= dec31; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCFullYear() > year) break;
    const day = d.toISOString().slice(0, 10);
    if (d.getUTCFullYear() === year && (!startDay || day >= startDay) && (!endDay || day <= endDay)) {
      const diff = Math.floor((d.getTime() - firstSunday.getTime()) / 86400000);
      rows.push({ day, week: Math.floor(diff / 7), dow: d.getUTCDay(), count: points.get(day) || 0 });
    }
  }
  return rows;
}

function rangeDays(startDay: string, endDay: string, points: Map<string, number>) {
  const start = new Date(`${startDay}T00:00:00Z`);
  const end = new Date(`${endDay}T00:00:00Z`);
  const firstSunday = new Date(start);
  firstSunday.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const rows: ExportDay[] = [];
  for (let d = new Date(firstSunday); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    if (day < startDay) continue;
    const diff = Math.floor((d.getTime() - firstSunday.getTime()) / 86400000);
    rows.push({ day, week: Math.floor(diff / 7), dow: d.getUTCDay(), count: points.get(day) || 0 });
  }
  return rows;
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const csvCell = (v: string | number | null) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function submissionsToCsv(
  rows: Array<SubmissionItem & { userName?: string }>,
  locale: Locale = readSavedLocale(),
): string {
  const headers = locale === 'en-US'
    ? ['#', 'Member', 'Platform', 'Submission ID', 'Problem ID', 'Problem Name', 'URL', 'Time (UTC+8)', 'Epoch', 'Language', 'Difficulty']
    : ['序号', '用户', '平台', '提交ID', '题目ID', '题目名称', '题目链接', '提交时间(UTC+8)', '时间戳', '语言', '难度'];
  const lines = [headers.map(csvCell).join(',')];
  rows.forEach((r, i) => {
    const dt = new Date((r.epoch_second + 8 * 3600) * 1000).toISOString().replace('T', ' ').slice(0, 19);
    lines.push(
      [
        i + 1,
        r.userName ?? '',
        getPlatformName(r.platform, locale) || r.platform,
        r.submission_id,
        r.problem_id,
        r.problem_name,
        r.problem_url,
        dt,
        r.epoch_second,
        r.language,
        r.difficulty ?? '',
      ].map(csvCell).join(','),
    );
  });
  return lines.join('\r\n');
}

export async function exportSubmissionsCsv(rows: SubmissionItem[], fileName: string, locale?: Locale) {
  const content = `\ufeff${submissionsToCsv(rows, locale)}`;
  if (!isTauri) {
    downloadBlob(new Blob([content], { type: 'text/csv;charset=utf-8' }), fileName);
    return;
  }
  const storage = await invoke<{ exportDir: string }>('get_storage_info');
  const separator = sep();
  const slash = storage.exportDir.endsWith('/') || storage.exportDir.endsWith('\\') ? '' : separator;
  const defaultPath = `${storage.exportDir}${slash}${fileName}`;
  const path = await save({ defaultPath, filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (!path) return;
  await invoke('write_export_file', { path, data: Array.from(new TextEncoder().encode(content)) });
}

export async function exportHeatmap(
  title: string,
  daily: DailyPoint[],
  startYear: number,
  endYear: number,
  format: 'png' | 'svg',
  startDay?: string,
  endDay?: string,
  theme?: ThemeName,
) {
  const resolvedTheme: ThemeName = theme ?? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const pal = EXPORT_PALETTES[resolvedTheme];
  const map = new Map(daily.map((x) => [x.day, x.count]));
  const years = Array.from({ length: endYear - startYear + 1 }, (_, i) => startYear + i);
  const ranges: Array<{ label: string; days: ExportDay[] }> = startDay && endDay
    ? [{ label: `${startDay} — ${endDay}`, days: rangeDays(startDay, endDay, map) }]
    : years.map((year) => ({ label: String(year), days: yearDays(year, map) }));
  const yearHeight = TOP + 7 * STEP + 36;
  const weeks = Math.max(WEEKS, ...ranges.flatMap((r) => r.days.map((d) => d.week + 1)));
  const width = LEFT + weeks * STEP + 32;
  const height = 32 + ranges.length * yearHeight + 36;
  const max = Math.max(1, ...daily.map((x) => x.count));

  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
  let body = `<rect width="100%" height="100%" fill="${pal.bg}" rx="12"/><text x="24" y="32" fill="${pal.ink}" font-size="18" font-weight="600" font-family="Inter,PingFang SC,Segoe UI,Arial">${esc(title)}</text>`;
  ranges.forEach((range, yi) => {
    const oy = 32 + yi * yearHeight;
    body += `<text x="24" y="${oy + 36}" fill="${pal.muted}" font-size="13" font-family="JetBrains Mono,Segoe UI,Arial">${range.label}</text>`;
    for (const item of range.days) {
      const x = LEFT + item.week * STEP;
      const y = oy + TOP + item.dow * STEP;
      body += `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${pal.levels[level(item.count, max)]}"/>`;
    }
  });
  body += `<text x="24" y="${height - 16}" fill="${pal.faint}" font-size="11" font-family="JetBrains Mono,Segoe UI,Arial">Generated by OJ Insight · ${resolvedTheme}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  const defaultName = `OJ-Insight-${startDay && endDay ? `${startDay}_${endDay}` : `${startYear}-${endYear}`}-${resolvedTheme}.${format}`;

  if (!isTauri) {
    if (format === 'svg') {
      downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), defaultName);
      return defaultName;
    }
    const img = new Image();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = reject; img.src = url; });
      const canvas = document.createElement('canvas');
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext('2d')!;
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0, width, height);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'));
      downloadBlob(png, defaultName);
      return defaultName;
    } finally { URL.revokeObjectURL(url); }
  }

  const storage = await invoke<{ exportDir: string }>('get_storage_info');
  const separator = sep();
  const slash = storage.exportDir.endsWith('/') || storage.exportDir.endsWith('\\') ? '' : separator;
  const defaultPath = `${storage.exportDir}${slash}${defaultName}`;
  const path = await save({ defaultPath, filters: [{ name: format.toUpperCase(), extensions: [format] }] });
  if (!path) return null;
  if (format === 'svg') {
    await invoke('write_export_file', { path, data: Array.from(new TextEncoder().encode(svg)) });
    return defaultName;
  }
  const img = new Image();
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = reject; img.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0, width, height);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'));
    await invoke('write_export_file', { path, data: Array.from(new Uint8Array(await png.arrayBuffer())) });
    return defaultName;
  } finally { URL.revokeObjectURL(url); }
}
