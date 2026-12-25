declare function acquireVsCodeApi(): { postMessage(message: string): void };

export interface Update {
  reset: boolean;
  remove: number;
  count: number;
  html: string;
  preserve: boolean;
}

// Serialized into the nonce-protected webview. File content arrives as data only.
export function runPage() {
  const api = acquireVsCodeApi();
  const main = document.querySelector('main')!;
  window.addEventListener('message', ({data}: MessageEvent<Update>) => {
    const top = window.scrollY;
    const left = window.scrollX;
    const anchor = !data.reset && data.preserve ? main.children[data.remove] : null;
    const before = anchor?.getBoundingClientRect().top ?? 0;
    if (data.reset) main.replaceChildren();
    else if (data.remove) main.firstElementChild?.remove();
    main.insertAdjacentHTML('afterbegin', data.html);
    while (main.childElementCount > data.count) main.lastElementChild?.remove();
    const shift = anchor?.isConnected ? anchor.getBoundingClientRect().top - before : 0;
    window.scrollTo(data.preserve ? left : 0, data.preserve ? top + shift : 0);
  });
  api.postMessage('ready');
}
