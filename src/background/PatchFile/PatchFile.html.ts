import crypto from 'node:crypto';

import { BACKGROUND_VER, VERSION } from '../../utils/constants';
import { AbsPatchFile } from './PatchFile.base';

/**
 * 注入的补丁块
 */
const PATCH_BLOCK_RE = /<!-- vscode-background-start[\s\S]*?<!-- vscode-background-end -->\n?/g;

/**
 * 补丁块里的内联脚本
 */
const PATCH_SCRIPT_RE = /<script>([\s\S]*?)<\/script>/;

/**
 * 计算内联脚本的 CSP hash
 *
 * 当 CSP 的 `script-src` 中存在 hash / nonce 时，`'unsafe-inline'` 会被浏览器忽略，
 * 必须把脚本自身的 hash 也加入白名单，脚本才允许执行。
 */
function getScriptHash(script: string) {
    return `'sha256-${crypto.createHash('sha256').update(script, 'utf8').digest('base64')}'`;
}

export class HtmlPatchFile extends AbsPatchFile {
    public async applyPatches(patchContent: string): Promise<boolean> {
        try {
            const curContent = await this.getContent();
            let content = this.cleanPatches(curContent);

            // 当前 script-src 指令的内容
            const directive = /script-src([^;]*)/.exec(content)?.[1] ?? '';

            // workbench.html 的 CSP 默认不含 'unsafe-inline'，内联 script 会被拦截，需主动注入
            if (!directive.includes(`'unsafe-inline'`)) {
                content = content.replace(/(script-src)(\s)/, `$1 'unsafe-inline'$2`);
            }

            // 只有 CSP 本身就带 hash / nonce 时，'unsafe-inline' 才会被浏览器忽略，这时才需要把脚本 hash 加进白名单。
            //
            // 反过来绝不能无条件追加：CSP 规定 script-src 里只要出现 hash 或 nonce，'unsafe-inline' 就整体失效。
            // 对只靠 'unsafe-inline' 的产品（如 Trae CN IDE，它还启用了 require-trusted-types-for 'script'，
            // workbench 会通过 trusted-types 的 unsafe-inline 策略创建内联脚本），追加 hash 会把这条通道关掉，
            // 导致 workbench 自己的脚本被拦截、窗口起不来。
            if (/'((sha256|sha384|sha512)-|nonce-)/i.test(directive)) {
                const hash = getScriptHash(patchContent);
                content = content.replace(/(script-src)([^;]*)/, `$1$2 ${hash}`);
            }

            // 将 patch 脚本内联到 HTML
            content = content.replace(
                '</html>',
                [
                    `<!-- vscode-background-start ${BACKGROUND_VER}.${VERSION} -->`,
                    `<script>${patchContent}</script>`,
                    '<!-- vscode-background-end -->',
                    '</html>'
                ].join('\n')
            );

            if (curContent === content) {
                return true;
            }

            return await this.write(content);
        } catch {
            return false;
        }
    }

    protected cleanPatches(content: string): string {
        const blocks = content.match(PATCH_BLOCK_RE) ?? [];

        // 没有补丁块说明文件是干净的，CSP 一个字都不能动
        // （否则会把产品原本就有的 'unsafe-inline' 误当成注入的删掉）
        if (!blocks.length) {
            return content;
        }

        // 精确逆向匹配，只移除注入的那个 'unsafe-inline'
        content = content.replace(/(script-src) 'unsafe-inline'/, '$1');

        // 移除注入脚本时写入 CSP 的 hash，否则重复应用会不断堆积
        for (const block of blocks) {
            const script = PATCH_SCRIPT_RE.exec(block);
            if (script) {
                const hash = getScriptHash(script[1]);
                content = content.replaceAll(` ${hash}`, '').replaceAll(hash, '');
            }
        }

        // 清除内联 script 块
        return content.replace(PATCH_BLOCK_RE, '');
    }
}
