/**
 * Where keyboard shortcuts may act.
 *
 * Canvas shortcuts (Delete, Ctrl+A, Ctrl+Z, tool keys, ...) act only when focus is inside
 * an element marked as a canvas shortcut scope: the canvas container and the layers
 * list. Focus anywhere else (a side panel, a dialog, a button, the page body) leaves
 * the canvas alone, so a stray click followed by Ctrl+A, Delete cannot delete art.
 *
 * Spread `canvasShortcutScopeProps` on a container to make it a scope. It is focusable
 * (tabIndex -1), so a click anywhere inside it moves focus into it.
 */
export const CANVAS_SHORTCUT_SCOPE_ATTR = 'data-shortcut-scope'

export const canvasShortcutScopeProps = {
  [CANVAS_SHORTCUT_SCOPE_ATTR]: 'canvas',
  tabIndex: -1,
} as const

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/** True for a text field or anything else that takes typed input. */
export function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null
}

/** Canvas shortcuts: only with focus inside a canvas scope, and never while typing there. */
export function isCanvasShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || isEditableTarget(target)) return false
  return target.closest(`[${CANVAS_SHORTCUT_SCOPE_ATTR}="canvas"]`) !== null
}

/** App shortcuts (save, open, preferences): anywhere except while typing. */
export function isAppShortcutTarget(target: EventTarget | null): boolean {
  return !isEditableTarget(target)
}
