/**
 * 生成 media/icons.js
 *
 * 从 kubai-icons（line 风格）抽取界面用到的图标，内联成 SVG 字符串。
 * webview 不走打包流程，也无法访问 CDN，所以图标必须以静态文件形式随扩展分发。
 *
 * 用法：node scripts/gen-icons.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { toSvg } from 'kubai-icons/line';
import * as Line from 'kubai-icons/line';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 界面用到的图标
 */
const ICONS = [
    // 区域
    'Code',
    'Maximize',
    'Sidebar',
    'Columns',
    'PanelBottom',
    // 图片
    'Image',
    'Images',
    'ImagePlus',
    'FolderPlus',
    'Link',
    'Upload',
    // 列表操作
    'Trash',
    'ArrowUp',
    'ArrowDown',
    'ArrowUpDown',
    'Grip',
    'Plus',
    'Minus',
    'X',
    'Check',
    'Search',
    // 状态与动作
    'Save',
    'RotateCw',
    'RotateCcw',
    'Undo',
    'Eye',
    'EyeOff',
    'CircleCheck',
    'CircleAlert',
    'Info',
    // 预设
    'Layers',
    'BookmarkPlus',
    'Pencil',
    // 字段
    'Palette',
    'Droplet',
    'Clock',
    'Shuffle',
    'Sliders',
    'Settings',
    // 导航
    'ChevronDown',
    'ChevronRight',
    'ChevronUp',
    'MoreHorizontal',
    'LayoutDashboard'
];

/**
 * 把 SVG 处理成可安全内联的形态
 */
function process(name, svg) {
    let out = svg;

    // 尺寸交给 CSS 控制
    out = out.replace(/\swidth="\d+"/, '').replace(/\sheight="\d+"/, '');

    // 同一页面可能多次内联同一个图标，id 必须唯一
    out = out.replace(/\sid="([^"]+)"/g, (_, id) => ` id="kbi-${name}-${id}"`);
    out = out.replace(/url\(#([^)]+)\)/g, (_, id) => `url(#kbi-${name}-${id})`);
    out = out.replace(/href="#([^"]+)"/g, (_, id) => `href="#kbi-${name}-${id}"`);

    return out;
}

const missing = ICONS.filter(n => !Line[n]);
if (missing.length) {
    console.error('缺少图标：' + missing.join(', '));
    process.exit(1);
}

const map = {};
for (const name of ICONS) {
    map[name] = process(name, toSvg(Line[name], { size: 20 }));
}

const content = `/**
 * 由 scripts/gen-icons.mjs 生成，请勿手改。
 * 图标来源：kubai-icons（line 风格），MIT 许可。
 */
window.KUBAI_ICONS = ${JSON.stringify(map, null, 4)};
`;

const outFile = path.join(ROOT, 'media', 'icons.js');
fs.writeFileSync(outFile, content);

// 交给 oxfmt 统一格式，保证 `npx oxfmt --check src media` 不会因为重新生成而失败
const oxfmt = path.join(ROOT, 'node_modules', '.bin', 'oxfmt');
if (fs.existsSync(oxfmt)) {
    execFileSync(oxfmt, [outFile], { stdio: 'inherit' });
}
console.log(`已生成 ${ICONS.length} 个图标 -> media/icons.js (${(content.length / 1024).toFixed(1)} KB)`);
