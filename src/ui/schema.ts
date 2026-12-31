/**
 * 配置项定义
 *
 * 声明式地描述 `background.*` 的每一个参数：
 * UI 表单、默认值归一化、写回 settings.json 三处共用这一份定义，避免手抄配置结构。
 */

/**
 * 区域 key
 */
export type TSectionKey = 'editor' | 'fullscreen' | 'sidebar' | 'auxiliarybar' | 'panel';

/**
 * CSS 样式对象
 */
export type TStyleMap = Record<string, string>;

/**
 * 区域配置
 */
export interface TSectionConfig {
    /** 图片列表 */
    images: string[];
    /** 每张图片单独的自定义样式，与 images 下标对齐 */
    styles: TStyleMap[];
    /** 轮播间隔，单位秒，0 表示不轮播 */
    interval: number;
    /** 是否随机展示 */
    random: boolean;
    [key: string]: unknown;
}

/**
 * 编辑器区域配置
 */
export interface TEditorConfig extends TSectionConfig {
    /** 图片置于代码上方还是下方 */
    useFront: boolean;
    /** 所有图片共用的自定义样式 */
    style: TStyleMap;
}

/**
 * 完整配置
 */
export interface TFullConfig {
    enabled: boolean;
    editor: TEditorConfig;
    fullscreen: TSectionConfig;
    sidebar: TSectionConfig;
    auxiliarybar: TSectionConfig;
    panel: TSectionConfig;
}

/**
 * 表单控件类型
 */
export type TFieldType = 'boolean' | 'number' | 'text' | 'images' | 'styleMap';

/**
 * 表单字段定义
 */
export interface TField {
    type: TFieldType;
    /** 对应配置项的 key */
    key: string;
    /** 标签（英文原文，走 l10n 翻译） */
    label: string;
    /** 补充说明（英文原文，走 l10n 翻译） */
    desc?: string;
    /** number 类型的最小值 */
    min?: number;
    /** number 类型的最大值 */
    max?: number;
    /** number 类型的步长 */
    step?: number;
    /** number 类型是否附带滑块 */
    slider?: boolean;
    /** text 类型的候选值 */
    suggestions?: string[];
    /** text 类型的占位符 */
    placeholder?: string;
}

/**
 * 区域定义
 */
export interface TSectionMeta {
    key: TSectionKey;
    /** 区域名称（英文原文） */
    label: string;
    /** 区域说明（英文原文） */
    desc: string;
    /** 字段列表 */
    fields: TField[];
}

/**
 * 图片字段（所有区域共有）
 */
const IMAGES_FIELD: TField = {
    type: 'images',
    key: 'images',
    label: 'Images',
    desc: 'Local files, folders, https URLs or data URLs. "~" and environment variables are supported.'
};

/**
 * 轮播间隔字段（所有区域共有）
 */
const INTERVAL_FIELD: TField = {
    type: 'number',
    key: 'interval',
    label: 'Carousel Interval (seconds)',
    desc: 'Seconds between two images. 0 disables the carousel.',
    min: 0,
    step: 1
};

/**
 * 随机顺序字段（所有区域共有）
 */
const RANDOM_FIELD: TField = {
    type: 'boolean',
    key: 'random',
    label: 'Random Order',
    desc: 'Show the images in random order.'
};

/**
 * 全屏类区域（fullscreen / sidebar / auxiliarybar / panel）共有字段
 */
const FULLSCREEN_FIELDS: TField[] = [
    IMAGES_FIELD,
    {
        type: 'number',
        key: 'opacity',
        label: 'Opacity',
        desc: '0 ~ 0.6. 0.1 ~ 0.3 recommended.',
        min: 0,
        max: 0.6,
        step: 0.05,
        slider: true
    },
    {
        type: 'text',
        key: 'size',
        label: 'Background Size',
        desc: 'Alias of CSS background-size.',
        suggestions: ['cover', 'contain', 'auto', '100% 100%', '100% auto', 'auto 100%']
    },
    {
        type: 'text',
        key: 'position',
        label: 'Background Position',
        desc: 'Alias of CSS background-position.',
        suggestions: [
            'center',
            'top',
            'bottom',
            'left',
            'right',
            'center top',
            'center bottom',
            'left top',
            'left bottom',
            'right top',
            'right bottom'
        ]
    },
    INTERVAL_FIELD,
    RANDOM_FIELD
];

/**
 * 区域定义表
 */
export const SECTIONS: TSectionMeta[] = [
    {
        key: 'editor',
        label: 'Editor',
        desc: 'Background of the code editor.',
        fields: [
            IMAGES_FIELD,
            {
                type: 'boolean',
                key: 'useFront',
                label: 'In Front of the Code',
                desc: 'Place the image above or below the code.'
            },
            {
                type: 'styleMap',
                key: 'style',
                label: 'Shared Custom Style',
                desc: 'CSS applied to every image of this section.'
            },
            INTERVAL_FIELD,
            RANDOM_FIELD
        ]
    },
    {
        key: 'fullscreen',
        label: 'Fullscreen',
        desc: 'Background of the whole workbench.',
        fields: FULLSCREEN_FIELDS
    },
    {
        key: 'sidebar',
        label: 'Sidebar',
        desc: 'Background of the primary side bar.',
        fields: FULLSCREEN_FIELDS
    },
    {
        key: 'auxiliarybar',
        label: 'Auxiliary Bar',
        desc: 'Background of the secondary side bar.',
        fields: FULLSCREEN_FIELDS
    },
    {
        key: 'panel',
        label: 'Panel',
        desc: 'Background of the bottom panel.',
        fields: FULLSCREEN_FIELDS
    }
];

/**
 * 区域 key 列表
 */
export const SECTION_KEYS: TSectionMeta['key'][] = SECTIONS.map(n => n.key);

/**
 * 创建全屏类区域的默认值
 */
function createFullscreenDefaults(): TSectionConfig {
    return {
        images: [],
        opacity: 0.1,
        size: 'cover',
        position: 'center',
        styles: [],
        interval: 0,
        random: false
    };
}

/**
 * 默认值（与 package.json 中的默认保持一致）
 */
export const SECTION_DEFAULTS: Record<TSectionKey, TSectionConfig> = {
    editor: {
        useFront: true,
        style: { 'background-position': '100% 100%', 'background-size': 'auto', opacity: '0.6' },
        styles: [],
        images: [],
        interval: 0,
        random: false
    },
    fullscreen: createFullscreenDefaults(),
    sidebar: createFullscreenDefaults(),
    auxiliarybar: createFullscreenDefaults(),
    panel: createFullscreenDefaults()
};

/**
 * 把任意值转成样式对象
 */
export function toStyleMap(raw: unknown): TStyleMap {
    const map: TStyleMap = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return map;
    }
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        const name = String(key).trim();
        if (!name) {
            continue;
        }
        map[name] = value === null || value === undefined ? '' : String(value);
    }
    return map;
}

/**
 * 把任意值转成图片列表
 */
export function toImages(raw: unknown): string[] {
    if (!Array.isArray(raw)) {
        return [];
    }
    return raw
        .filter(n => typeof n === 'string')
        .map(n => n.trim())
        .filter(n => !!n.length);
}

/**
 * 把任意值转成与图片下标对齐的样式数组
 */
export function toStyles(raw: unknown, length: number): TStyleMap[] {
    const list = Array.isArray(raw) ? raw : [];
    const result: TStyleMap[] = [];
    for (let i = 0; i < length; i++) {
        result.push(toStyleMap(list[i]));
    }
    return result;
}

/**
 * 归一化单个区域配置：只保留 schema 中声明过的字段
 */
export function normalizeSection(key: TSectionKey, raw: unknown): TSectionConfig {
    const defaults = SECTION_DEFAULTS[key];
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const meta = SECTIONS.find(n => n.key === key)!;
    const section = { ...defaults } as TSectionConfig;

    for (const field of meta.fields) {
        const value = source[field.key];
        switch (field.type) {
            case 'boolean':
                section[field.key] = value === undefined ? defaults[field.key] : value === true;
                break;
            case 'number': {
                const num = Number(value);
                section[field.key] = Number.isFinite(num) ? num : (defaults[field.key] as number);
                break;
            }
            case 'text':
                section[field.key] =
                    value === undefined || value === null ? (defaults[field.key] as string) : String(value);
                break;
            case 'styleMap':
                section[field.key] = toStyleMap(value === undefined ? defaults[field.key] : value);
                break;
            default:
                break;
        }
    }

    section.images = toImages(source.images);
    section.styles = toStyles(source.styles, section.images.length);
    section.interval = Number.isFinite(Number(source.interval)) ? Number(source.interval) : 0;
    section.random = source.random === true;

    return section;
}

/**
 * 归一化完整配置
 */
export function normalizeConfig(raw: Record<string, unknown>): TFullConfig {
    return {
        enabled: raw.enabled !== false,
        editor: normalizeSection('editor', raw.editor) as TEditorConfig,
        fullscreen: normalizeSection('fullscreen', raw.fullscreen),
        sidebar: normalizeSection('sidebar', raw.sidebar),
        auxiliarybar: normalizeSection('auxiliarybar', raw.auxiliarybar),
        panel: normalizeSection('panel', raw.panel)
    };
}

/**
 * 比较两个扁平对象是否相等
 */
function isSameStyleMap(a: TStyleMap, b: TStyleMap): boolean {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) {
        return false;
    }
    return aKeys.every(key => a[key] === b[key]);
}

/**
 * 样式数组是否为空
 */
export function isEmptyStyles(styles: TStyleMap[]): boolean {
    return styles.every(n => Object.keys(n).length === 0);
}

/**
 * 区域配置转回 settings.json 的原始结构
 *
 * 只输出 schema 声明过的字段，避免写入 `additionalProperties: false` 不允许的属性。
 */
export function toRawSection(key: TSectionKey, section: TSectionConfig): Record<string, unknown> {
    const meta = SECTIONS.find(n => n.key === key)!;
    const raw: Record<string, unknown> = {};

    for (const field of meta.fields) {
        switch (field.type) {
            case 'images':
                raw.images = section.images;
                break;
            case 'styleMap':
                raw.style = section.style;
                break;
            default:
                raw[field.key] = section[field.key];
                break;
        }
    }

    raw.styles = isEmptyStyles(section.styles) ? [] : section.styles;

    return raw;
}

/**
 * 区域配置是否等于默认值
 */
export function isDefaultSection(key: TSectionKey, section: TSectionConfig): boolean {
    const defaults = SECTION_DEFAULTS[key];
    const meta = SECTIONS.find(n => n.key === key)!;

    for (const field of meta.fields) {
        if (field.type === 'images' || field.type === 'styleMap') {
            continue;
        }
        if (section[field.key] !== defaults[field.key]) {
            return false;
        }
    }

    if (section.images.length !== defaults.images.length) {
        return false;
    }
    if (!section.images.every((n, i) => n === defaults.images[i])) {
        return false;
    }

    if (key === 'editor') {
        const editor = section as TEditorConfig;
        const defaultEditor = defaults as TEditorConfig;
        if (!isSameStyleMap(editor.style, defaultEditor.style)) {
            return false;
        }
    }

    return isEmptyStyles(section.styles);
}
