export type EditableTarget = HTMLTextAreaElement | HTMLElement;

function isVisible(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 40 && rect.height > 20;
}

function isEditableElement(el: Element | null): el is EditableTarget {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el.isContentEditable) return true;
  if (el.getAttribute('role') === 'textbox') return true;
  return false;
}

/**
 * Finds the active or largest visible prompt input box generically without relying
 * on brittle site-specific CSS selectors (optional user override supported).
 */
export function findPromptBox(selectorOverride?: string): EditableTarget | null {
  if (selectorOverride && selectorOverride.trim()) {
    try {
      const overrideEl = document.querySelector(selectorOverride.trim());
      if (overrideEl && isEditableElement(overrideEl) && isVisible(overrideEl)) {
        return overrideEl;
      }
    } catch {
      // Ignore invalid selector override and fall back generically
    }
  }

  const active = document.activeElement;
  if (isEditableElement(active) && isVisible(active)) {
    return active;
  }

  const candidates = Array.from(
    document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]'),
  ).filter((el): el is EditableTarget => isEditableElement(el) && isVisible(el));

  if (candidates.length === 0) return null;

  // Choose the largest visible input box by area
  candidates.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return rb.width * rb.height - ra.width * ra.height;
  });

  return candidates[0] ?? null;
}

export function readTargetText(target: EditableTarget): string {
  if (target instanceof HTMLTextAreaElement) {
    return target.value;
  }
  return target.innerText || target.textContent || '';
}

/**
 * Replaces text safely while dispatching native InputEvent & change events so
 * React / ProseMirror / framework-controlled inputs recognize the masked value.
 */
export function writeTargetTextSafely(target: EditableTarget, nextText: string): void {
  if (target instanceof HTMLTextAreaElement) {
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    );
    if (descriptor?.set) {
      descriptor.set.call(target, nextText);
    } else {
      target.value = nextText;
    }
    target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }

  target.focus();
  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(target);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  // Prefer textContent replacement followed by InputEvent so no HTML injection is possible
  target.textContent = nextText;
  target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  target.dispatchEvent(new Event('change', { bubbles: true }));
}
