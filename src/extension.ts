// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import vscode, { l10n } from 'vscode';

import { Background } from './background';
import { ConfigPanel } from './ui/ConfigPanel';
import { UI_STRINGS } from './ui/strings';
import { EXTENSION_ID, VERSION } from './utils/constants';
import { vsHelp } from './utils/vsHelp';

// this method is called when your extension is activated
// your extension is activated the very first time the command is executed

/**
 * 配置面板引导的存储 key（按版本记录，升级后可以再提示一次）
 */
const PANEL_INTRO_KEY = 'background.panelIntroVersion';

/**
 * 每个版本首次激活时提示一次配置面板入口
 *
 * 状态栏入口一直存在但不够显眼，安装后容易「找不到入口」，这里用一条通知把它送到用户面前。
 */
async function showPanelIntro(context: vscode.ExtensionContext): Promise<void> {
    if (context.globalState.get<string>(PANEL_INTRO_KEY) === VERSION) {
        return;
    }
    await context.globalState.update(PANEL_INTRO_KEY, VERSION);

    const open = l10n.t(UI_STRINGS.openPanel);
    const picked = await vscode.window.showInformationMessage(l10n.t(UI_STRINGS.panelIntro), open);

    if (picked === open) {
        await vscode.commands.executeCommand('extension.background.config');
    }
}

function getStatusbar() {
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right);

    item.command = 'extension.background.showAllCommands';
    item.name = 'Background';
    item.text = '$(file-media) Background';
    item.tooltip = new vscode.MarkdownString(
        l10n.t('Show `background` commands') + '\n\n' + l10n.t(UI_STRINGS.statusbarHint)
    );
    item.show();

    return item;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const background = new Background();

    context.subscriptions.push(background);
    await background.setup();

    context.subscriptions.push(
        vscode.commands.registerCommand('extension.background.config', function () {
            ConfigPanel.createOrShow(background);
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('extension.background.info', function () {
            background.showWelcome();
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('extension.background.install', async () => {
            await background.config.update('enabled', true, true);
            await background.applyPatch();
            await vsHelp.reload();
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('extension.background.disable', async () => {
            await background.config.update('enabled', false, true);
            await background.uninstall();
            await vsHelp.reload();
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('extension.background.uninstall', async () => {
            await background.uninstall();
            await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', EXTENSION_ID);
            vsHelp.reload({
                message: l10n.t('Background extension has been uninstalled. See you next time!')
            });
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('extension.background.previewPatch', async () => {
            await background.previewPatch();
        })
    );

    const statusbar = getStatusbar();
    context.subscriptions.push(
        vscode.commands.registerCommand(statusbar.command as string, async () => {
            vscode.commands.executeCommand('workbench.action.quickOpen', '> background: ');
        })
    );
    context.subscriptions.push(statusbar);

    await showPanelIntro(context);
}

// this method is called when your extension is deactivated
export function deactivate(): void {}
