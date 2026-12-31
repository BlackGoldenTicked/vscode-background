import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import vscode, { l10n } from 'vscode';

import type { Background } from '../background';
import { EXT_ROOT, VERSION } from '../utils/constants';
import { expandPathVariables } from '../utils/path';
import { createPreset, toBrief, toPresets, toRawPresets, type TPreset } from './presets';
import {
    SECTIONS,
    SECTION_DEFAULTS,
    SECTION_KEYS,
    isDefaultSection,
    normalizeConfig,
    toRawSection,
    type TFullConfig,
    type TSectionKey
} from './schema';
import { UI_STRINGS } from './strings';

/**
 * 配置作用域
 */
type TScope = 'user' | 'workspace';

/**
 * 缩略图体积上限，超过则不生成预览
 */
const MAX_THUMB_SIZE = 4 * 1024 * 1024;

/**
 * 缩略图 MIME 映射
 */
const THUMB_MIME: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml'
};

/**
 * 配置面板
 *
 * 一个 webview，用于可视化编辑 `background.*` 的每一个配置项。
 */
export class ConfigPanel {
    /**
     * 当前打开的面板
     */
    private static instance: ConfigPanel | undefined;

    private readonly panel: vscode.WebviewPanel;

    private readonly disposables: vscode.Disposable[] = [];

    /**
     * 是否正在写回配置（写回也会触发配置变更事件，需要忽略）
     */
    private saving = false;

    /**
     * 面板内是否有未保存的修改
     */
    private dirty = false;

    /**
     * 最近一次写回的配置（序列化后），用于识别「自己写入」触发的配置变更
     */
    private lastSaved: string | undefined;

    private constructor(
        private readonly background: Background,
        column: vscode.ViewColumn
    ) {
        this.panel = vscode.window.createWebviewPanel('background.config', l10n.t(UI_STRINGS.title), column, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.file(EXT_ROOT)]
        });

        this.panel.webview.html = this.getHtml(this.panel.webview);

        this.disposables.push(
            this.panel.webview.onDidReceiveMessage(msg => this.onMessage(msg)),
            this.panel.onDidDispose(() => this.dispose()),
            vscode.workspace.onDidChangeConfiguration(ex => {
                if (!ex.affectsConfiguration('background') || this.saving) {
                    return;
                }
                // 写入过程中产生的变更事件，内容与刚写入的一致，忽略
                if (this.lastSaved !== undefined && JSON.stringify(this.readConfig()) === this.lastSaved) {
                    return;
                }
                this.lastSaved = undefined;
                this.onExternalChange();
            })
        );
    }

    /**
     * 打开（或聚焦）配置面板
     */
    public static createOrShow(background: Background): ConfigPanel {
        const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.Active;

        if (ConfigPanel.instance) {
            ConfigPanel.instance.panel.reveal(column);
            return ConfigPanel.instance;
        }

        const instance = new ConfigPanel(background, column);
        ConfigPanel.instance = instance;

        return instance;
    }

    // #region private methods

    /**
     * 生成 webview html
     */
    private getHtml(webview: vscode.Webview): string {
        const nonce = crypto.randomBytes(16).toString('base64');
        const mediaRoot = vscode.Uri.file(EXT_ROOT);
        const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'media', 'config.css'));
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'media', 'config.js'));
        const iconsUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'media', 'icons.js'));

        const csp = [
            `default-src 'none'`,
            `img-src ${webview.cspSource} https: http: data:`,
            `style-src ${webview.cspSource} 'unsafe-inline'`,
            `script-src 'nonce-${nonce}'`,
            `font-src ${webview.cspSource}`
        ].join('; ');

        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<link href="${styleUri}" rel="stylesheet" />
<title>${l10n.t(UI_STRINGS.title)}</title>
</head>
<body>
<div id="app" class="app"></div>
<script nonce="${nonce}" src="${iconsUri}"></script>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
    }

    /**
     * 发送消息给 webview
     */
    private post(message: unknown) {
        this.panel.webview.postMessage(message);
    }

    /**
     * 读取当前配置
     */
    private readConfig(): TFullConfig {
        const cfg = vscode.workspace.getConfiguration('background');

        return normalizeConfig({
            enabled: cfg.get('enabled'),
            editor: cfg.get('editor'),
            fullscreen: cfg.get('fullscreen'),
            sidebar: cfg.get('sidebar'),
            auxiliarybar: cfg.get('auxiliarybar'),
            panel: cfg.get('panel')
        });
    }

    /**
     * 读取预设列表
     *
     * 预设始终保存在「用户设置」里，与工作区无关，因此只读 globalValue。
     */
    private readPresets(): TPreset[] {
        const cfg = vscode.workspace.getConfiguration('background');
        return toPresets(cfg.inspect('presets')?.globalValue);
    }

    /**
     * 写回预设列表
     */
    private async writePresets(presets: TPreset[]): Promise<void> {
        const cfg = vscode.workspace.getConfiguration('background');
        await cfg.update(
            'presets',
            presets.length ? toRawPresets(presets) : undefined,
            vscode.ConfigurationTarget.Global
        );
    }

    /**
     * 推送预设列表给 webview
     */
    private postPresets(presets: TPreset[]) {
        this.post({ type: 'presets', presets: toBrief(presets) });
    }

    /**
     * 生成 schema 负载（标签已翻译）
     */
    private getSchemaPayload() {
        return SECTIONS.map(meta => ({
            key: meta.key,
            label: l10n.t(meta.label),
            desc: l10n.t(meta.desc),
            fields: meta.fields.map(field => ({
                type: field.type,
                key: field.key,
                label: l10n.t(field.label),
                desc: field.desc ? l10n.t(field.desc) : '',
                min: field.min,
                max: field.max,
                step: field.step,
                slider: field.slider,
                suggestions: field.suggestions,
                placeholder: field.placeholder
            }))
        }));
    }

    /**
     * 生成文案负载
     */
    private getStringsPayload(): Record<string, string> {
        const result: Record<string, string> = {};
        for (const [key, message] of Object.entries(UI_STRINGS)) {
            result[key] = l10n.t(message);
        }
        return result;
    }

    /**
     * 把本地路径解析为绝对路径
     */
    private resolveLocalFile(value: string): string | undefined {
        let filePath = value;

        if (filePath.startsWith('file://')) {
            try {
                filePath = vscode.Uri.parse(filePath).fsPath;
            } catch {
                return undefined;
            }
        } else {
            filePath = expandPathVariables(filePath);
        }

        if (!path.isAbsolute(filePath)) {
            const folder = vscode.workspace.workspaceFolders?.[0];
            if (!folder) {
                return undefined;
            }
            filePath = path.join(folder.uri.fsPath, filePath);
        }

        return filePath;
    }

    /**
     * 生成单张缩略图
     *
     * 在线图片直接使用原地址，本地图片读取为 base64 data url；失败返回空串。
     * webview 端按需逐张请求，避免一次性把整个配置的图片塞进消息里。
     */
    private buildThumb(raw: string): string {
        const value = (raw ?? '').trim();
        if (!value) {
            return '';
        }

        if (/^(https?:|data:)/i.test(value)) {
            return value;
        }

        const filePath = this.resolveLocalFile(value);
        if (!filePath) {
            return '';
        }

        try {
            const stat = fs.statSync(filePath);
            if (!stat.isFile() || stat.size > MAX_THUMB_SIZE) {
                return '';
            }

            const mime = THUMB_MIME[path.extname(filePath).toLowerCase()];
            if (!mime) {
                return '';
            }

            return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
        } catch {
            // 文件不存在或不可读
            return '';
        }
    }

    /**
     * 收到 webview 消息
     */
    private async onMessage(msg: any) {
        switch (msg?.type) {
            case 'ready':
                this.init();
                break;

            case 'save':
                await this.applyConfig(msg.scope === 'workspace' ? 'workspace' : 'user', msg.config, false);
                break;

            case 'apply':
                await this.applyConfig(msg.scope === 'workspace' ? 'workspace' : 'user', msg.config, true);
                break;

            case 'pick': {
                const pickSection = msg.section;
                if (!this.isSectionKey(pickSection)) {
                    break;
                }
                await this.pick(pickSection, msg.kind === 'folder' ? 'folder' : 'file');
                break;
            }

            case 'thumbs': {
                const images: unknown[] = Array.isArray(msg.images) ? msg.images : [];
                for (const raw of images) {
                    if (typeof raw !== 'string') {
                        continue;
                    }
                    this.post({ type: 'thumb', key: raw, src: this.buildThumb(raw) });
                }
                break;
            }

            case 'reset': {
                const resetSection = msg.section;
                if (!this.isSectionKey(resetSection)) {
                    break;
                }
                this.post({
                    type: 'resetSection',
                    section: resetSection,
                    value: JSON.parse(JSON.stringify(SECTION_DEFAULTS[resetSection] ?? {}))
                });
                break;
            }

            case 'reload':
                this.post({ type: 'sync', config: this.readConfig() });
                break;

            case 'preset:save':
                await this.savePreset(msg.config);
                break;

            case 'preset:rename':
                await this.renamePreset(msg.id);
                break;

            case 'preset:delete':
                await this.deletePreset(msg.id);
                break;

            case 'preset:apply':
                await this.applyPreset(msg.id, msg.scope === 'workspace' ? 'workspace' : 'user');
                break;

            case 'openSettings':
                await vscode.commands.executeCommand('workbench.action.openSettings', 'background');
                break;

            case 'dirty':
                this.dirty = msg.dirty === true;
                break;

            default:
                break;
        }
    }

    /**
     * 初始化数据
     */
    private init() {
        this.post({
            type: 'init',
            version: VERSION,
            scope: 'user',
            config: this.readConfig(),
            schema: this.getSchemaPayload(),
            strings: this.getStringsPayload(),
            presets: toBrief(this.readPresets())
        });
    }

    /**
     * 打开系统文件选择器
     */
    private async pick(section: TSectionKey, kind: 'file' | 'folder') {
        let uris: vscode.Uri[] | undefined;

        if (kind === 'folder') {
            uris = await vscode.window.showOpenDialog({
                canSelectFiles: false,
                canSelectFolders: true,
                canSelectMany: false,
                openLabel: l10n.t(UI_STRINGS.addFolder),
                title: l10n.t(UI_STRINGS.addFolder)
            });
        } else {
            uris = await vscode.window.showOpenDialog({
                canSelectFiles: true,
                canSelectFolders: false,
                canSelectMany: true,
                openLabel: l10n.t(UI_STRINGS.addImages),
                title: l10n.t(UI_STRINGS.addImages),
                filters: { images: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'] }
            });
        }

        if (!uris?.length) {
            return;
        }

        const paths = uris.map(n => n.fsPath);

        this.post({ type: 'picked', section, kind, paths });
    }

    /**
     * 保存当前配置为新预设
     */
    private async savePreset(rawConfig: TFullConfig): Promise<void> {
        if (!rawConfig || typeof rawConfig !== 'object') {
            return;
        }

        const name = await vscode.window.showInputBox({
            title: l10n.t(UI_STRINGS.presetName),
            prompt: l10n.t(UI_STRINGS.presetSavePrompt),
            validateInput: value => (value.trim() ? undefined : l10n.t(UI_STRINGS.presetNameEmpty))
        });
        if (name === undefined) {
            return;
        }

        const trimmed = name.trim();
        const presets = this.readPresets();
        if (presets.some(n => n.name === trimmed)) {
            vscode.window.showErrorMessage(l10n.t(UI_STRINGS.presetNameExists));
            return;
        }

        presets.push(createPreset(trimmed, normalizeConfig(rawConfig as unknown as Record<string, unknown>)));
        await this.writePresets(presets);

        this.postPresets(presets);
        this.post({ type: 'notify', level: 'info', message: l10n.t(UI_STRINGS.presetSaved, trimmed) });
    }

    /**
     * 重命名预设
     */
    private async renamePreset(id: string): Promise<void> {
        const presets = this.readPresets();
        const preset = presets.find(n => n.id === id);
        if (!preset) {
            return;
        }

        const name = await vscode.window.showInputBox({
            title: l10n.t(UI_STRINGS.presetName),
            prompt: l10n.t(UI_STRINGS.presetRenamePrompt),
            value: preset.name,
            validateInput: value => (value.trim() ? undefined : l10n.t(UI_STRINGS.presetNameEmpty))
        });
        if (name === undefined) {
            return;
        }

        const trimmed = name.trim();
        if (presets.some(n => n.id !== id && n.name === trimmed)) {
            vscode.window.showErrorMessage(l10n.t(UI_STRINGS.presetNameExists));
            return;
        }

        preset.name = trimmed;
        await this.writePresets(presets);

        this.postPresets(presets);
        this.post({ type: 'notify', level: 'info', message: l10n.t(UI_STRINGS.presetRenamed, trimmed) });
    }

    /**
     * 删除预设
     */
    private async deletePreset(id: string): Promise<void> {
        const presets = this.readPresets();
        const preset = presets.find(n => n.id === id);
        if (!preset) {
            return;
        }

        const confirm = await vscode.window.showWarningMessage(
            l10n.t(UI_STRINGS.presetDeleteConfirm, preset.name),
            { modal: true },
            l10n.t(UI_STRINGS.delete)
        );
        if (confirm !== l10n.t(UI_STRINGS.delete)) {
            return;
        }

        const next = presets.filter(n => n.id !== id);
        await this.writePresets(next);

        this.postPresets(next);
        this.post({ type: 'notify', level: 'info', message: l10n.t(UI_STRINGS.presetDeleted, preset.name) });
    }

    /**
     * 应用预设（一键切换）
     */
    private async applyPreset(id: string, scope: TScope): Promise<void> {
        const presets = this.readPresets();
        const preset = presets.find(n => n.id === id);
        if (!preset) {
            return;
        }

        // 表单里有未保存的修改时，切换会丢弃它们，先确认
        if (this.dirty) {
            const goon = await vscode.window.showWarningMessage(
                l10n.t(UI_STRINGS.presetDiscardChanges),
                { modal: true },
                l10n.t(UI_STRINGS.continue)
            );
            if (goon !== l10n.t(UI_STRINGS.continue)) {
                this.postPresets(presets);
                return;
            }
        }

        this.post({ type: 'notify', level: 'info', message: l10n.t(UI_STRINGS.presetApplying) });
        await this.applyConfig(scope, preset.config, true);
    }

    /**
     * 是否合法的区域 key
     */
    private isSectionKey(value: unknown): value is TSectionKey {
        return typeof value === 'string' && SECTION_KEYS.includes(value as TSectionKey);
    }

    /**
     * 写回配置
     */
    private async applyConfig(scope: TScope, rawConfig: TFullConfig, apply: boolean): Promise<void> {
        if (!rawConfig || typeof rawConfig !== 'object') {
            return;
        }

        const hasWorkspace = !!vscode.workspace.workspaceFolders?.length;
        const useWorkspace = scope === 'workspace' && hasWorkspace;

        if (scope === 'workspace' && !useWorkspace) {
            this.post({ type: 'notify', level: 'warn', message: l10n.t(UI_STRINGS.workspaceUnavailable) });
        }

        const target = useWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        const config = normalizeConfig(rawConfig as unknown as Record<string, unknown>);

        this.saving = true;
        try {
            const cfg = vscode.workspace.getConfiguration('background');
            await cfg.update('enabled', config.enabled, target);

            for (const key of SECTION_KEYS) {
                const section = config[key];
                const value = isDefaultSection(key, section) ? undefined : toRawSection(key, section);
                await cfg.update(key, value, target);
            }
        } catch (e: any) {
            this.saving = false;
            vscode.window.showErrorMessage(e?.message ?? String(e));
            return;
        }
        this.saving = false;
        this.dirty = false;
        this.lastSaved = JSON.stringify(config);

        this.post({
            type: 'notify',
            level: 'info',
            message: l10n.t(
                UI_STRINGS.savedTo,
                useWorkspace ? l10n.t(UI_STRINGS.scopeWorkspace) : l10n.t(UI_STRINGS.scopeUser)
            )
        });

        if (!apply) {
            this.post({ type: 'saved' });
            return;
        }

        // 关闭插件时，需要移除已注入的补丁，而不只是重新生成
        const applied = config.enabled ? await this.background.applyPatch() : await this.background.uninstall();
        if (applied === false) {
            vscode.window.showErrorMessage(l10n.t(UI_STRINGS.applyFailed));
            return;
        }

        this.post({ type: 'notify', level: 'info', message: l10n.t(UI_STRINGS.applying) });
        await vscode.commands.executeCommand('workbench.action.reloadWindow');
    }

    /**
     * 面板外部的配置变更
     */
    private onExternalChange() {
        if (this.dirty) {
            this.post({ type: 'externalChange', dirty: true });
            return;
        }

        this.post({ type: 'sync', config: this.readConfig() });
    }

    /**
     * 释放资源
     */
    private dispose() {
        ConfigPanel.instance = undefined;
        this.disposables.forEach(n => n.dispose());
        this.disposables.length = 0;
    }

    // #endregion
}
