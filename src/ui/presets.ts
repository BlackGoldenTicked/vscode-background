import { randomUUID } from 'node:crypto';

import { normalizeConfig, type TFullConfig } from './schema';

/**
 * 预设方案
 *
 * 一份完整的配置快照，可以命名保存、一键切换。
 */
export interface TPreset {
    /** 唯一标识 */
    id: string;
    /** 显示名称 */
    name: string;
    /** 配置快照 */
    config: TFullConfig;
}

/**
 * 预设列表项（传给 webview 的精简结构）
 */
export interface TPresetBrief {
    id: string;
    name: string;
}

/**
 * 创建预设
 */
export function createPreset(name: string, config: TFullConfig): TPreset {
    return {
        id: randomUUID(),
        name: name.trim(),
        config: normalizeConfig(config as unknown as Record<string, unknown>)
    };
}

/**
 * 归一化单个预设，非法数据返回 undefined
 */
export function toPreset(raw: unknown, index: number): TPreset | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return undefined;
    }

    const source = raw as Record<string, unknown>;
    const name = String(source.name ?? '').trim();
    if (!name) {
        return undefined;
    }

    const id = typeof source.id === 'string' && source.id ? source.id : `preset-${index}-${randomUUID()}`;

    return {
        id,
        name,
        config: normalizeConfig((source.config ?? {}) as Record<string, unknown>)
    };
}

/**
 * 归一化预设列表
 */
export function toPresets(raw: unknown): TPreset[] {
    if (!Array.isArray(raw)) {
        return [];
    }

    const result: TPreset[] = [];
    const used = new Set<string>();

    for (const [index, item] of raw.entries()) {
        const preset = toPreset(item, index);
        if (!preset) {
            continue;
        }

        // id 冲突时补一个后缀，保证选中项唯一
        let id = preset.id;
        while (used.has(id)) {
            id = `${id}-${randomUUID().slice(0, 8)}`;
        }
        used.add(id);

        result.push({ ...preset, id });
    }

    return result;
}

/**
 * 预设列表转回 settings.json 的原始结构
 */
export function toRawPresets(presets: TPreset[]): unknown[] {
    return presets.map(n => ({
        id: n.id,
        name: n.name,
        config: n.config
    }));
}

/**
 * 精简为传给 webview 的结构
 */
export function toBrief(presets: TPreset[]): TPresetBrief[] {
    return presets.map(n => ({ id: n.id, name: n.name }));
}
