import { homedir } from 'node:os';

/**
 * 展开路径中的 `~`（用户目录）和环境变量（`${ENV}`、`$ENV`）
 *
 * @export
 * @param {string} imagePath 原始路径
 * @return {*} 展开后的路径
 */
export function expandPathVariables(imagePath: string): string {
    // 展开 ~ 为用户目录
    if (imagePath.startsWith('~/')) {
        imagePath = homedir() + imagePath.slice(1);
    }

    // 展开 ${ENV}
    imagePath = imagePath.replace(/\$\{(\w+)\}/g, (match, name) => {
        return process.env[name] !== undefined ? process.env[name] : match;
    });
    // 展开 $ENV
    imagePath = imagePath.replace(/\$(\w+)/g, (match, name) => {
        return process.env[name] !== undefined ? process.env[name] : match;
    });

    return imagePath;
}
