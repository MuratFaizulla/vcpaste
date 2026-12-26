// Types for the parts of the vSphere web console (WMKS widget) that vCPaste uses.
// WMKS is not a public API; only the members below are relied on.

export interface WmksWidget {
  sendInputString(text: string): void;
  /** Internal VNC decoder; onKeyVScan(scanCode, down) sends a raw key event. */
  _vncDecoder?: {
    onKeyVScan?(scanCode: number, down: number): void;
  };
}

export interface JQueryLike {
  (el: Element): unknown;
  data(el: Element): Record<string, unknown> | undefined;
  data(el: Element, key: string): unknown;
  hasData?(el: Element): boolean;
}

declare global {
  interface Window {
    jQuery?: JQueryLike;
  }
}

/** Result of a function injected into the page. */
export interface PageResult {
  ok: boolean;
  msg?: string;
}

export interface DetectResult {
  found: boolean;
  /** Page title, usually the name of the VM. */
  title?: string;
  /** True if raw scan codes can be sent (needed for AltGr characters). */
  scanCodes?: boolean;
}

/** State of a running script job in the page. Contains no text. */
export interface JobStatus {
  running: boolean;
  sent: number;
  total: number;
  cancelled: boolean;
  error?: string;
}
