/**
 * webview 界面文案表
 *
 * key 为代码内使用的标识，值为英文原文（走 l10n 翻译）。
 */

/**
 * 界面文案
 */
export const UI_STRINGS = {
    // 标题与头部
    title: 'Background Configuration',
    enabled: 'Enabled',
    enabledHint: 'Turn the background on or off.',
    statusOn: 'Active',
    statusOff: 'Inactive',
    moreActions: 'More Actions',
    quickTitle: 'Quick Settings',
    paramsTitle: 'Parameters',
    images: 'Images',
    imagesUnit: 'images',
    dropHint: 'Click to choose images',
    dropSub: 'PNG, JPG, GIF, BMP, WebP or SVG',
    dragHint: 'Drag rows to reorder',
    rangeClamped: 'Value adjusted to the allowed range {0} ~ {1}.',
    disabledHint: 'The background is disabled. Turn it on to apply the changes.',
    discard: 'Discard Changes',

    // 入口引导
    panelIntro: 'Background has a visual configuration panel. Open it to set images, opacity and presets.',
    openPanel: 'Open Configuration Panel',
    statusbarHint: 'Click to see all Background commands, including the configuration panel.',
    scope: 'Configuration Scope',
    scopeUser: 'User Settings',
    scopeWorkspace: 'Workspace Settings',
    save: 'Save',
    saveAndApply: 'Save and Apply',
    reset: 'Reset Section',
    openSettings: 'Open settings.json',

    // 预设
    presets: 'Presets',
    presetSelect: 'Select a Preset',
    presetSave: 'Save as New Preset',
    presetRename: 'Rename Preset',
    presetDelete: 'Delete Preset',
    presetName: 'Preset Name',
    presetSavePrompt: 'Save the current configuration as a new preset.',
    presetRenamePrompt: 'Rename the preset.',
    presetNameEmpty: 'The preset name cannot be empty.',
    presetNameExists: 'A preset with this name already exists.',
    presetSaved: 'Preset "{0}" saved.',
    presetRenamed: 'Preset renamed to "{0}".',
    presetDeleted: 'Preset "{0}" deleted.',
    presetDeleteConfirm: 'Delete the preset "{0}"?',
    presetDiscardChanges: 'There are unsaved changes. Applying a preset will discard them. Continue?',
    presetApplying: 'Applying the preset and reloading the window...',
    presetHint: 'Presets are stored in user settings.',
    delete: 'Delete',
    continue: 'Continue',

    // 图片
    addImages: 'Add Images',
    addFolder: 'Add Folder',
    addUrl: 'Add URL or Path',
    remove: 'Remove',
    moveUp: 'Move Up',
    moveDown: 'Move Down',
    noImages: 'No images yet.',
    perImageStyle: 'Custom Style for This Image',

    // 样式
    addProperty: 'Add Property',
    noProperties: 'No properties.',
    property: 'Property',
    value: 'Value',

    // 提示
    savedTo: 'Configuration saved to {0}.',
    applying: 'Applying background and reloading the window...',
    applyFailed: 'Failed to apply the background. Check the permissions of the VS Code installation directory.',
    externalChange: 'The configuration changed outside of this panel.',
    reload: 'Reload',
    unsaved: 'Unsaved changes',
    workspaceUnavailable: 'No folder is open, the configuration was saved to user settings.',
    mdn: 'MDN Reference'
} as const;

/**
 * 文案 key
 */
export type TUiStringKey = keyof typeof UI_STRINGS;
