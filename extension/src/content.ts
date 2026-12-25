import {
  detectSensitiveData,
  detectorTypeLabel,
  maskFindings,
  maskSingleFinding,
  restorePlaceholders,
  type Finding,
  type MaskEntry,
} from '../../src/engine';
import { findPromptBox, readTargetText, writeTargetTextSafely, type EditableTarget } from './domGuard';
import { loadSettings, saveSettings, type ExtensionSettings } from './storage';

const HOST_ID = 'aegis-ext-root';

class AegisContentGuard {
  private settings: ExtensionSettings | null = null;
  private currentTarget: EditableTarget | null = null;
  private findings: Finding[] = [];
  private maskMap = new Map<string, MaskEntry>();
  private debounceTimer: number | null = null;
  private drawerOpen = false;
  private bypassNextEnter = false;

  private badgeBtn: HTMLButtonElement | null = null;
  private drawerEl: HTMLDivElement | null = null;
  private listEl: HTMLDivElement | null = null;
  private warnModalEl: HTMLDivElement | null = null;
  private restoreInputEl: HTMLTextAreaElement | null = null;
  private restoreOutputEl: HTMLPreElement | null = null;

  async init() {
    this.settings = await loadSettings();
    if (!this.settings.guardEnabled) return;

    const host = window.location.hostname.replace(/^www\./, '');
    const siteEntry = this.settings.sites.find((s) => host.endsWith(s.hostname));
    if (siteEntry && !siteEntry.enabled) return;

    this.mountOverlay();
    this.attachGlobalListeners();
    this.refreshTargetAndScan();

    // Watch DOM for SPA route changes & dynamically mounted editors
    const observer = new MutationObserver(() => {
      if (!this.currentTarget || !document.contains(this.currentTarget)) {
        this.refreshTargetAndScan();
      } else {
        this.repositionBadge();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    chrome.storage?.onChanged?.addListener((changes) => {
      if (changes.guardEnabled || changes.warnOnSend || changes.sites || changes.telemetryOptIn) {
        void loadSettings().then((s) => {
          this.settings = s;
          this.refreshTargetAndScan();
        });
      }
    });
  }

  private getSelectorOverride(): string | undefined {
    const host = window.location.hostname.replace(/^www\./, '');
    return this.settings?.sites.find((s) => host.endsWith(s.hostname))?.selectorOverride;
  }

  private mountOverlay() {
    if (document.getElementById(HOST_ID)) return;
    const hostEl = document.createElement('div');
    hostEl.id = HOST_ID;
    hostEl.style.position = 'fixed';
    hostEl.style.zIndex = '2147483646';
    hostEl.style.top = '0';
    hostEl.style.left = '0';
    hostEl.style.pointerEvents = 'none';
    document.documentElement.appendChild(hostEl);

    const shadow = hostEl.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: Inter, system-ui, -apple-system, sans-serif; }
      .badge {
        position: fixed;
        pointer-events: auto;
        display: none;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid #334155;
        background: #0f172a;
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 6px 20px rgba(0,0,0,0.4);
      }
      .badge.has-findings { border-color: #fb7185; background: #4c0519; color: #ffe4e6; }
      .badge.clean { border-color: #10b981; background: #064e3b; color: #d1fae5; }
      .drawer {
        position: fixed;
        top: 16px;
        right: 16px;
        width: 340px;
        max-width: calc(100vw - 32px);
        max-height: calc(100vh - 32px);
        overflow-y: auto;
        pointer-events: auto;
        background: #0f172a;
        color: #f1f5f9;
        border: 1px solid #334155;
        border-radius: 16px;
        padding: 14px;
        display: none;
        flex-direction: column;
        gap: 10px;
        box-shadow: 0 18px 48px rgba(0,0,0,0.55);
      }
      .drawer.open { display: flex; }
      .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .title { font-size: 14px; font-weight: 700; color: #fff; }
      .btn {
        border: 1px solid #334155;
        background: #1e293b;
        color: #f8fafc;
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn.primary { background: #10b981; border-color: #10b981; color: #022c22; }
      .btn.danger { background: #e11d48; border-color: #e11d48; color: #fff; }
      .card {
        border: 1px solid #1e293b;
        background: #020617;
        border-radius: 10px;
        padding: 8px 10px;
        font-size: 11px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .sev { font-weight: 700; text-transform: uppercase; color: #fda4af; }
      textarea.restore-in {
        width: 100%;
        min-height: 64px;
        background: #020617;
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 8px;
        padding: 6px;
        font-size: 11px;
        font-family: monospace;
      }
      pre.restore-out {
        margin: 0;
        background: #020617;
        border: 1px solid #1e293b;
        border-radius: 8px;
        padding: 6px;
        font-size: 11px;
        white-space: pre-wrap;
        word-break: break-word;
        color: #a7f3d0;
      }
      .warn-modal {
        position: fixed;
        bottom: 24px;
        left: 50%;
        transform: translateX(-50%);
        width: 400px;
        max-width: calc(100vw - 24px);
        pointer-events: auto;
        background: #1e1b4b;
        border: 1px solid #f59e0b;
        border-radius: 14px;
        padding: 14px;
        color: #fef3c7;
        display: none;
        flex-direction: column;
        gap: 10px;
        box-shadow: 0 18px 40px rgba(0,0,0,0.6);
      }
      .warn-modal.open { display: flex; }
    `;
    shadow.appendChild(style);

    // Floating badge
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'badge clean';
    badge.textContent = 'Aegis: 0';
    badge.addEventListener('click', () => {
      this.drawerOpen = !this.drawerOpen;
      this.drawerEl?.classList.toggle('open', this.drawerOpen);
    });
    shadow.appendChild(badge);
    this.badgeBtn = badge;

    // Side drawer
    const drawer = document.createElement('div');
    drawer.className = 'drawer';
    const header = document.createElement('div');
    header.className = 'row';
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = 'Aegis Input Guard';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', () => {
      this.drawerOpen = false;
      drawer.classList.remove('open');
    });
    header.append(title, closeBtn);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'row';
    const maskAllBtn = document.createElement('button');
    maskAllBtn.type = 'button';
    maskAllBtn.className = 'btn primary';
    maskAllBtn.textContent = 'Mask all';
    maskAllBtn.addEventListener('click', () => this.maskAll());
    const scanNowBtn = document.createElement('button');
    scanNowBtn.type = 'button';
    scanNowBtn.className = 'btn';
    scanNowBtn.textContent = 'Rescan';
    scanNowBtn.addEventListener('click', () => this.refreshTargetAndScan());
    actionsRow.append(maskAllBtn, scanNowBtn);

    const listEl = document.createElement('div');
    listEl.style.display = 'flex';
    listEl.style.flexDirection = 'column';
    listEl.style.gap = '6px';

    // Restore section
    const restoreTitle = document.createElement('div');
    restoreTitle.className = 'title';
    restoreTitle.style.fontSize = '12px';
    restoreTitle.textContent = 'Restore AI Reply (local)';

    const restoreIn = document.createElement('textarea');
    restoreIn.className = 'restore-in';
    restoreIn.placeholder = 'Paste AI reply with [EMAIL_1], [KEY_2]...';

    const restoreOut = document.createElement('pre');
    restoreOut.className = 'restore-out';
    restoreOut.textContent = 'Restored output appears here.';

    restoreIn.addEventListener('input', () => {
      const res = restorePlaceholders(restoreIn.value, this.maskMap);
      restoreOut.textContent = res.restoredText || 'Restored output appears here.';
    });

    drawer.append(header, actionsRow, listEl, restoreTitle, restoreIn, restoreOut);
    shadow.appendChild(drawer);
    this.drawerEl = drawer;
    this.listEl = listEl;
    this.restoreInputEl = restoreIn;
    this.restoreOutputEl = restoreOut;

    // Warn-on-send modal
    const modal = document.createElement('div');
    modal.className = 'warn-modal';
    const modalMsg = document.createElement('div');
    modalMsg.style.fontSize = '12px';
    modalMsg.textContent =
      'Aegis found critical or high-severity sensitive data in your prompt. Mask before sending?';
    const modalBtns = document.createElement('div');
    modalBtns.className = 'row';
    const maskFirstBtn = document.createElement('button');
    maskFirstBtn.type = 'button';
    maskFirstBtn.className = 'btn primary';
    maskFirstBtn.textContent = 'Mask first';
    maskFirstBtn.addEventListener('click', () => {
      this.maskAll();
      modal.classList.remove('open');
    });
    const sendAnywayBtn = document.createElement('button');
    sendAnywayBtn.type = 'button';
    sendAnywayBtn.className = 'btn danger';
    sendAnywayBtn.textContent = 'Send anyway';
    sendAnywayBtn.addEventListener('click', () => {
      modal.classList.remove('open');
      this.bypassNextEnter = true;
      if (this.currentTarget) {
        this.currentTarget.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      }
    });
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => modal.classList.remove('open'));
    modalBtns.append(maskFirstBtn, sendAnywayBtn, cancelBtn);
    modal.append(modalMsg, modalBtns);
    shadow.appendChild(modal);
    this.warnModalEl = modal;
  }

  private attachGlobalListeners() {
    document.addEventListener(
      'focusin',
      () => {
        this.refreshTargetAndScan();
      },
      true,
    );

    document.addEventListener(
      'input',
      () => {
        if (this.debounceTimer) window.clearTimeout(this.debounceTimer);
        this.debounceTimer = window.setTimeout(() => this.refreshTargetAndScan(), 220);
      },
      true,
    );

    document.addEventListener(
      'paste',
      () => {
        window.setTimeout(() => this.refreshTargetAndScan(), 30);
      },
      true,
    );

    // Capture-phase Enter guard for high/critical findings
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
        if (this.bypassNextEnter) {
          this.bypassNextEnter = false;
          return;
        }
        if (!this.settings?.guardEnabled || !this.settings.warnOnSend) return;
        const target = findPromptBox(this.getSelectorOverride());
        if (!target) return;
        const text = readTargetText(target);
        const found = detectSensitiveData(text);
        const hasSevere = found.some((f) => f.severity === 'critical' || f.severity === 'high');
        if (hasSevere) {
          e.preventDefault();
          e.stopPropagation();
          this.currentTarget = target;
          this.findings = found;
          this.renderFindings();
          this.warnModalEl?.classList.add('open');
        }
      },
      true,
    );

    window.addEventListener('scroll', () => this.repositionBadge(), true);
    window.addEventListener('resize', () => this.repositionBadge());
  }

  private refreshTargetAndScan() {
    if (!this.settings?.guardEnabled) {
      if (this.badgeBtn) this.badgeBtn.style.display = 'none';
      return;
    }

    const target = findPromptBox(this.getSelectorOverride());
    this.currentTarget = target;
    if (!target) {
      if (this.badgeBtn) this.badgeBtn.style.display = 'none';
      return;
    }

    const text = readTargetText(target);
    this.findings = detectSensitiveData(text);
    this.renderFindings();
    this.repositionBadge();
  }

  private repositionBadge() {
    if (!this.badgeBtn || !this.currentTarget) return;
    const rect = this.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      this.badgeBtn.style.display = 'none';
      return;
    }
    this.badgeBtn.style.display = 'inline-flex';
    this.badgeBtn.style.top = `${Math.max(8, rect.top + 8)}px`;
    this.badgeBtn.style.left = `${Math.min(window.innerWidth - 130, Math.max(8, rect.right - 118))}px`;
  }

  private renderFindings() {
    if (!this.badgeBtn || !this.listEl) return;
    const count = this.findings.length;
    this.badgeBtn.textContent = `Aegis: ${count}`;
    this.badgeBtn.className = count > 0 ? 'badge has-findings' : 'badge clean';

    // Clear safely
    while (this.listEl.firstChild) {
      this.listEl.removeChild(this.listEl.firstChild);
    }

    if (count === 0) {
      const empty = document.createElement('div');
      empty.className = 'card';
      empty.textContent = '0 sensitive patterns found in active prompt box.';
      this.listEl.appendChild(empty);
      return;
    }

    for (const f of this.findings) {
      const card = document.createElement('div');
      card.className = 'card';

      const top = document.createElement('div');
      top.className = 'row';
      const sev = document.createElement('span');
      sev.className = 'sev';
      sev.textContent = `${f.severity} · ${detectorTypeLabel(f.type)}`;
      const maskBtn = document.createElement('button');
      maskBtn.type = 'button';
      maskBtn.className = 'btn primary';
      maskBtn.textContent = `Mask → ${f.placeholder}`;
      maskBtn.addEventListener('click', () => this.maskOne(f));
      top.append(sev, maskBtn);

      const reason = document.createElement('div');
      reason.style.color = '#cbd5e1';
      reason.textContent = f.reason;

      card.append(top, reason);
      this.listEl.appendChild(card);
    }
  }

  private async maskAll() {
    if (!this.currentTarget) return;
    const text = readTargetText(this.currentTarget);
    const findings = detectSensitiveData(text);
    if (findings.length === 0) return;

    const { result, map } = maskFindings(text, findings, this.maskMap);
    this.maskMap = map;
    writeTargetTextSafely(this.currentTarget, result.maskedText);
    await this.recordMaskedCount(result.count);
    this.refreshTargetAndScan();
    if (this.restoreInputEl && this.restoreOutputEl && this.restoreInputEl.value) {
      this.restoreOutputEl.textContent = restorePlaceholders(
        this.restoreInputEl.value,
        this.maskMap,
      ).restoredText;
    }
  }

  private async maskOne(finding: Finding) {
    if (!this.currentTarget) return;
    const text = readTargetText(this.currentTarget);
    const { result, map } = maskSingleFinding(text, finding, this.maskMap);
    this.maskMap = map;
    writeTargetTextSafely(this.currentTarget, result.maskedText);
    await this.recordMaskedCount(result.count);
    this.refreshTargetAndScan();
  }

  private async recordMaskedCount(count: number) {
    if (count <= 0) return;
    const prev = this.settings?.localMaskedCount ?? 0;
    const next = prev + count;
    if (this.settings) this.settings.localMaskedCount = next;
    await saveSettings({ localMaskedCount: next });

    if (this.settings?.telemetryOptIn) {
      chrome.runtime?.sendMessage?.({ type: 'TELEMETRY_INCREMENT', count });
    }
  }
}

void new AegisContentGuard().init();
