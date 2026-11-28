/**
 * Single-shot loopback HTTP server for the PKCE auth flow.
 *
 * Per RFC 8252:
 *  - Bind to `127.0.0.1` (NOT `localhost` — DNS spoofing risk).
 *  - Use an OS-assigned ephemeral port (`port: 0`).
 *  - Handle exactly one request, then close the listener.
 *
 * The server understands two response shapes from the sign-in page:
 *   `?code=<code>&state=<state>&iss=<issuer>`    → success
 *   `?error=<code>&state=<state>&iss=<issuer>`   → not approved (`access_denied`), or not finished (any other)
 *
 * An error is told in a fixed message per code, the same in the terminal and on the browser's page: never
 * the `error_description` from the address bar, which anyone can write.
 *
 * It CSRF-checks the returned `state` against the value the caller
 * generated, and requires the issuer the page names (`iss`, RFC 9207) to be
 * the one the CLI signs in to, so a code from another issuer is never traded.
 */
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface LoopbackResult {
  code: string;
  state: string;
}

export interface RunLoopbackOptions {
  /** The CSRF state the caller generated; must match what the page echoes. */
  expectedState: string;
  /** The issuer: the callback must name it (`iss`, RFC 9207). */
  expectedIssuer?: string;
  /** Body of the success page rendered to the browser. */
  successHtml?: string;
  /** Total time (ms) we'll wait for the redirect before giving up; {@link StartedLoopback.expireIn} sets it again. */
  timeoutMs?: number;
}

export interface StartedLoopback {
  /** The redirect URI to pass to the sign-in page, e.g. `http://127.0.0.1:54321/callback`. */
  redirectUri: string;
  /** Resolves with the verified `{ code, state }` once the redirect arrives. */
  result: Promise<LoopbackResult>;
  /** Force-close the server (e.g. on Ctrl-C or a token-exchange failure). */
  close: () => void;
  /**
   * Gives up `ms` from now instead: when the sign-in request expires, so the CLI never waits longer than the
   * request lives, and stops at the moment an approval could no longer reach it.
   */
  expireIn: (ms: number) => void;
}

/** What to do after any sign-in that did not finish: said in the terminal and on the browser's page alike. */
export const SIGN_IN_AGAIN_HINT = 'Run `bridge auth login` again.';

/** The fixed message for each way a browser sign-in ends without a code. */
export function messageForError(error: string): { title: string; message: string } {
  if (error === 'access_denied') return { title: 'Sign-in was not approved', message: 'Sign-in was not approved in the browser.' };
  if (error === 'timeout') return { title: 'Sign-in request expired', message: 'The sign-in request expired before it was approved.' };
  if (error === 'temporarily_unavailable') return { title: 'Sign-in was not finished', message: 'Sign-in was not finished: Bridge could not be reached while approving it.' };
  return { title: 'Sign-in was not finished', message: 'Sign-in was not finished: Bridge could not complete it.' };
}

/**
 * Bridge wordmark — inlined SVG so the page renders without any network fetch.
 * `fill="currentColor"` makes it themable via CSS `color`.
 */
const BRIDGE_LOGO = `<svg viewBox="0 0 818 148" xmlns="http://www.w3.org/2000/svg" aria-label="The Bridge" role="img"><path d="M668.241 0.0799866C684.368 0.0801786 696.657 3.98507 705.105 11.7929C713.026 19.1143 717.515 29.8687 718.572 44.0547C718.691 45.659 717.471 47.0329 715.868 47.1651L686.915 49.5511C685.213 49.6914 683.752 48.3801 683.562 46.6823C682.997 41.6277 681.537 37.8701 679.183 35.4091C676.367 32.3372 672.272 30.8008 666.896 30.8007C661.392 30.8007 656.783 32.5927 653.071 36.1767C649.487 39.6326 646.8 44.5604 645.008 50.9599C643.216 57.2319 642.319 64.5929 642.319 73.0409C642.319 81.4885 643.279 88.657 645.199 94.5448C647.119 100.433 649.936 104.977 653.648 108.177C657.36 111.248 661.776 112.785 666.896 112.785C672.656 112.785 677.135 110.734 680.334 106.639C683.534 102.543 685.136 96.5923 685.136 88.7851C685.136 87.8304 684.362 87.0565 683.408 87.0565H661.447C659.79 87.0565 658.447 85.7134 658.447 84.0565V62.9833C658.447 61.3265 659.79 59.9833 661.447 59.9833H716.695C718.352 59.9833 719.695 61.3265 719.695 62.9833V143.96C719.695 145.617 718.352 146.96 716.695 146.96H692.4C690.803 146.96 689.487 145.709 689.404 144.115L687.838 113.854C687.83 113.685 687.69 113.553 687.521 113.553C687.364 113.553 687.231 113.668 687.207 113.823C685.525 124.573 681.955 132.931 676.497 138.897C671.121 144.913 663.566 147.921 653.838 147.921C644.111 147.921 635.536 144.782 628.113 138.511C620.817 132.239 615.12 123.537 611.024 112.401C607.056 101.137 605.071 88.2723 605.071 73.8085C605.071 59.0885 607.439 46.2237 612.175 35.2157C617.039 24.0798 624.145 15.4408 633.489 9.29678C642.961 3.153 654.545 0.0799866 668.241 0.0799866Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M245.083 1.04092C254.682 1.041 262.683 2.63982 269.083 5.83975C275.482 9.03973 280.154 13.3281 283.098 18.704C286.17 24.0797 287.706 29.9675 287.707 36.3671C287.707 44.5587 285.21 51.855 280.218 58.2548C275.401 64.5932 268.511 68.7991 259.55 70.8689C259.398 70.9041 259.289 71.0397 259.289 71.1961C259.289 71.3696 259.423 71.5143 259.596 71.5302C269.811 72.4674 277.582 75.9152 282.905 81.871C288.409 87.759 291.161 95.9522 291.161 106.448C291.161 119.12 286.489 129.04 277.145 136.208C267.929 143.376 255.257 146.96 239.129 146.96H187.986C186.329 146.96 184.986 145.617 184.986 143.96V4.04093C184.986 2.38407 186.329 1.04092 187.986 1.04092H245.083ZM221.657 112.472C221.657 114.128 223 115.472 224.657 115.472H235.866C241.754 115.472 246.104 114.191 248.92 111.631C251.864 108.943 253.338 105.231 253.338 100.495C253.338 95.7595 251.864 92.1125 248.92 89.5526C246.104 86.8649 241.753 85.5214 235.866 85.5214H224.657C223 85.5214 221.657 86.8645 221.657 88.5214V112.472ZM221.657 60.4403C221.657 62.0972 223 63.4403 224.657 63.4403H235.098C240.729 63.4403 244.953 62.0964 247.769 59.4091C250.585 56.5931 251.994 52.7506 251.994 47.8866C251.993 42.8953 250.585 39.0549 247.769 36.3671C244.953 33.6797 240.729 32.3359 235.098 32.3358H224.657C223 32.3358 221.657 33.679 221.657 35.3358V60.4403Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M365.258 1.04092C379.849 1.04104 390.793 4.23949 398.088 10.6386C405.384 17.0386 409.034 25.5527 409.034 36.1767C409.034 45.0084 406.537 52.7533 401.545 59.4091C396.593 65.8845 388.87 70.5342 378.376 73.357C378.227 73.397 378.123 73.5319 378.123 73.6857C378.123 73.8626 378.259 74.0098 378.436 74.0249C384.683 74.5595 389.507 76.0248 392.906 78.4169C396.489 80.8489 399.176 84.4331 400.968 89.1689C402.76 93.7768 404.362 100.562 405.77 109.521C407.434 119.12 408.905 126.863 410.185 132.751C411.588 138.62 413.246 143.283 415.158 146.735C415.171 146.758 415.177 146.783 415.177 146.809C415.177 146.892 415.11 146.96 415.026 146.96H377.595C376.304 146.96 375.152 146.135 374.778 144.899C373.912 142.04 373.171 139.015 372.553 135.824C371.913 131.728 371.019 126.031 369.867 118.735C368.715 110.288 367.689 104.335 366.793 100.879C365.897 97.4234 364.361 94.8639 362.185 93.2001C360.009 91.5363 356.746 90.7041 352.394 90.704H345.026C343.369 90.704 342.026 92.0472 342.026 93.704V143.96C342.026 145.617 340.683 146.96 339.026 146.96H308.355C306.698 146.96 305.355 145.617 305.355 143.96V4.04093C305.355 2.38407 306.698 1.04092 308.355 1.04092H365.258ZM342.026 62.1689C342.026 63.8257 343.369 65.1689 345.026 65.1689H354.313C360.073 65.1689 364.554 63.7602 367.754 60.9442C370.954 58.0003 372.553 53.9674 372.553 48.8476C372.553 43.7278 370.954 39.6948 367.754 36.7509C364.554 33.8069 360.073 32.3358 354.313 32.3358H345.026C343.369 32.3358 342.026 33.679 342.026 35.3358V62.1689Z" fill="currentColor"/><path d="M463.892 143.96C463.892 145.617 462.549 146.96 460.892 146.96H430.221C428.564 146.96 427.221 145.617 427.221 143.96V4.04093C427.221 2.38407 428.564 1.04092 430.221 1.04092H460.892C462.549 1.04092 463.892 2.38407 463.892 4.04092V143.96Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M526.892 1.04092C540.716 1.04106 552.556 4.11101 562.412 10.2548C572.395 16.3987 579.947 24.9756 585.067 35.9833C590.315 46.9913 592.939 59.6005 592.939 73.8085C592.939 88.6562 590.315 101.584 585.067 112.592C579.947 123.599 572.395 132.111 562.412 138.127C552.556 144.015 540.716 146.96 526.892 146.96H484.962C483.306 146.96 481.962 145.617 481.962 143.96V4.04093C481.962 2.38407 483.306 1.04092 484.962 1.04092H526.892ZM518.443 111.127C518.443 112.784 519.786 114.127 521.443 114.127H526.315C535.531 114.127 542.699 110.929 547.819 104.529C553.067 98.1293 555.691 87.8882 555.691 73.8085C555.691 60.1128 553.067 50.065 547.819 43.6649C542.571 37.1369 535.403 33.871 526.315 33.871H521.443C519.786 33.871 518.443 35.2141 518.443 36.871V111.127Z" fill="currentColor"/><path d="M817.409 29.3358C817.409 30.9927 816.066 32.3358 814.409 32.3358H775.866C774.209 32.3358 772.866 33.679 772.866 35.3358V55.6386C772.866 57.2954 774.209 58.6386 775.866 58.6386H811.722C813.379 58.6386 814.722 59.9817 814.722 61.6386V84.247C814.722 85.9038 813.379 87.247 811.722 87.247H775.866C774.209 87.247 772.866 88.5901 772.866 90.247V112.472C772.866 114.128 774.209 115.472 775.866 115.472H814.602C816.259 115.472 817.602 116.815 817.602 118.472V143.96C817.602 145.617 816.259 146.96 814.602 146.96H739.385C737.728 146.96 736.385 145.617 736.385 143.96V4.04093C736.385 2.38407 737.728 1.04092 739.385 1.04092H814.409C816.066 1.04092 817.409 2.38407 817.409 4.04092V29.3358Z" fill="currentColor"/><path d="M24.978 46.28C6.738 46.28 0.21 38.024 0.402 30.536C0.402 22.856 7.122 14.792 17.682 14.792C23.826 14.792 28.434 17.48 29.586 21.512C29.586 21.896 29.778 22.28 29.778 22.472C29.778 23.432 29.01 23.816 27.282 23.432C25.938 23.048 25.362 22.664 23.634 22.664C18.834 22.664 16.338 25.736 16.338 28.616C16.146 33.416 22.098 34.568 27.858 34.568C30.162 34.568 32.466 34.376 34.194 34.184C51.858 32.264 106.194 19.4 135.378 19.4C142.482 19.4 147.666 20.168 150.546 21.704C151.314 22.088 151.698 22.472 151.698 22.856C151.698 23.24 150.93 23.624 149.394 23.816C96.786 29.96 58.194 43.016 33.042 45.704C30.354 46.088 27.666 46.28 24.978 46.28ZM134.226 141.896C128.274 141.896 123.666 139.208 122.514 135.176C122.514 134.792 122.322 134.408 122.322 134.024C122.322 133.064 123.09 132.872 124.818 133.256C126.162 133.448 126.738 134.024 128.466 134.024C133.266 134.024 135.762 130.952 135.762 127.88C135.762 123.272 130.002 122.12 124.242 122.12C121.938 122.12 119.634 122.312 117.906 122.504C100.242 124.424 45.906 137.096 16.722 137.096C9.618 137.096 4.434 136.52 1.362 134.792C0.786 134.408 0.402 134.024 0.402 133.832C0.402 133.448 1.17 133.064 2.706 132.872C55.314 126.728 93.906 113.672 119.058 110.792C121.746 110.6 124.434 110.408 127.122 110.408C145.362 110.408 151.89 118.472 151.698 126.152C151.698 133.64 144.978 141.896 134.226 141.896Z" fill="currentColor"/></svg>`;

/**
 * The pages' look: the dashboard's (its theme's tokens, light mode), so the last
 * page of a sign-in looks like the approval page before it. Its tokens as plain hex, the dashboard's card
 * (rounded-lg, border, shadow-sm, p-6 header), and its font: the font stack the dashboard renders (Tailwind's font-sans,
 * the system's own sans-serif), named in the same order; nothing is fetched, ever. The page
 * runs no script and loads nothing: the styles are inline and the logo is inline SVG, which {@link PAGE_HEADERS}' policy
 * enforces.
 */
const SHARED_STYLES = `
  :root {
    --background: #ffffff;
    --foreground: #020617;
    --card: #ffffff;
    --muted: #f1f5f9;
    --muted-foreground: #64748b;
    --border: #e2e8f0;
    --success: #16a34a;
    --success-soft: #dcfce7;
    --destructive: #dc2626;
    --destructive-soft: #fee2e2;
    --radius: 0.625rem;
    color-scheme: light;
  }
  * { box-sizing: border-box; }
  html { background: var(--background); }
  body {
    font-family: ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji";
    background: var(--background);
    color: var(--foreground);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100vh;
    margin: 0;
    padding: 1rem;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
  .logo { color: var(--foreground); width: 7.5rem; margin: 0 0 1.5rem; display: block; }
  .logo svg { display: block; width: 100%; height: auto; }
  .card {
    width: 100%;
    max-width: 28rem;
    border-radius: var(--radius);
    background: var(--card);
    border: 1px solid var(--border);
    box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1);
  }
  .header { display: flex; flex-direction: column; gap: 0.375rem; padding: 1.5rem; }
  .title { display: flex; align-items: center; gap: 0.625rem; }
  .icon { width: 1.75rem; height: 1.75rem; flex: none; }
  h1 { font-size: 1.5rem; font-weight: 600; line-height: 1; letter-spacing: -0.025em; margin: 0; }
  p { margin: 0; font-size: 0.875rem; line-height: 1.5; color: var(--muted-foreground); }
  .content { padding: 0 1.5rem 1.5rem; }
  .next { color: var(--foreground); }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.8125rem; background: var(--muted); border-radius: 0.25rem; padding: 0.125rem 0.3rem; }
`;

const SUCCESS_ICON = `<svg class="icon" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#dcfce7" stroke="#16a34a" stroke-width="1.5"/><path d="M8.5 14.5l3.5 3.5 7.5-8" fill="none" stroke="#16a34a" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const FAILURE_ICON = `<svg class="icon" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#fee2e2" stroke="#dc2626" stroke-width="1.5"/><path d="M10 10l8 8M18 10l-8 8" fill="none" stroke="#dc2626" stroke-width="2.25" stroke-linecap="round"/></svg>`;

/**
 * Every answer of the loopback: a page that loads nothing and runs nothing (no script, no frame, no form, no
 * resource but its inline styles and `data:` images), is never kept, sends no `Referer` (its address holds the code),
 * and is never read as anything but what it says it is.
 */
export const PAGE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  Connection: 'close',
};

/** What to do once the browser's part is over: said on every page, the terminal says the rest. */
const CLOSE_THE_TAB = 'You can close this tab and go back to the terminal.';

/** A page in the dashboard's look: the logo, then one card with what happened and what to do next. Every text is the CLI's own. */
function page(kind: 'success' | 'failure', title: string, message: string, next: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>${escapeHtml(title)} · The Bridge</title>
  <style>${SHARED_STYLES}</style>
</head>
<body>
  <span class="logo">${BRIDGE_LOGO}</span>
  <main class="card" data-bridge-cli-page="${kind}">
    <div class="header">
      <div class="title">${kind === 'success' ? SUCCESS_ICON : FAILURE_ICON}<h1>${escapeHtml(title)}</h1></div>
      <p>${escapeHtml(message)}</p>
    </div>
    <div class="content"><p class="next">${next}</p></div>
  </main>
</body>
</html>`;
}

const DEFAULT_SUCCESS_HTML = page('success', 'Signed in', 'The Bridge CLI is signed in.', CLOSE_THE_TAB);

/** A sign-in that ended without a code: the terminal's own words (fixed per error), and to run the command again. */
const FAILURE_HTML = (title: string, msg: string) =>
  page('failure', title, msg, `Run <code>bridge auth login</code> again in your terminal. ${CLOSE_THE_TAB}`);

/**
 * What the browser's page says when a sign-in ends without a code: for an answer from Bridge, the terminal's own words;
 * for an answer that is not this sign-in's (another state or issuer, a broken address), that it is not, in
 * plain words. Always fixed text: nothing from the address is ever shown.
 */
export function failurePage(err: LoopbackError | null, terminal: string): { title: string; message: string } {
  if (err === null || err.kind === 'state_mismatch' || err.kind === 'invalid_callback' || err.kind.startsWith('issuer_')) {
    return { title: 'Sign-in failed', message: 'This answer does not belong to the sign-in your terminal started, so nothing was signed in.' };
  }
  return { title: messageForError(err.kind).title, message: terminal };
}

/**
 * Parses the loopback callback URL to extract `code`, `state`, `error`, and
 * `error_description` query parameters.
 *
 * Exposed for unit testing.
 */
export function parseCallbackUrl(rawUrl: string): {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
  iss?: string;
  pathname: string;
} {
  // The `?` at the front is enough; we don't care about base validity.
  const url = new URL(rawUrl, 'http://127.0.0.1');
  return {
    code: url.searchParams.get('code') ?? undefined,
    state: url.searchParams.get('state') ?? undefined,
    error: url.searchParams.get('error') ?? undefined,
    errorDescription: url.searchParams.get('error_description') ?? undefined,
    iss: url.searchParams.get('iss') ?? undefined,
    pathname: url.pathname,
  };
}

/**
 * Validates a parsed callback against the expected CSRF state. Returns the
 * verified `{code, state}` or throws a friendly error.
 */
export function verifyCallback(
  parsed: ReturnType<typeof parseCallbackUrl>,
  expectedState: string,
  expectedIssuer?: string,
): LoopbackResult {
  // The state first: an error from a request this process never made is not reported as its own.
  if (parsed.state && !constantTimeEqual(parsed.state, expectedState)) {
    throw new LoopbackError('State mismatch on the sign-in callback (possible CSRF).', 'state_mismatch');
  }
  if (parsed.error) {
    // The browser came back with an error from Bridge: said in its own fixed words, whatever the address says.
    // An error naming another issuer is not this sign-in's.
    if (expectedIssuer !== undefined && parsed.iss !== undefined && parsed.iss !== expectedIssuer) {
      throw new LoopbackError('The sign-in callback names another issuer.', 'issuer_mismatch');
    }
    const kind = parsed.error === 'access_denied' || parsed.error === 'temporarily_unavailable' ? parsed.error : 'not_finished';
    throw new LoopbackError(messageForError(parsed.error).message, kind);
  }
  if (!parsed.code) {
    throw new LoopbackError('Authorization callback was missing the `code` parameter.', 'invalid_callback');
  }
  if (!parsed.state) {
    throw new LoopbackError('Authorization callback was missing the `state` parameter.', 'invalid_callback');
  }
  if (!constantTimeEqual(parsed.state, expectedState)) {
    throw new LoopbackError('State mismatch on the sign-in callback (possible CSRF).', 'state_mismatch');
  }
  // RFC 9207: the callback must name its issuer, and it must be the one this sign-in is for.
  if (expectedIssuer !== undefined) {
    if (parsed.iss === undefined) throw new LoopbackError('The sign-in callback does not name its issuer (iss).', 'issuer_missing');
    if (parsed.iss !== expectedIssuer) throw new LoopbackError('The sign-in callback names another issuer.', 'issuer_mismatch');
  }
  return { code: parsed.code, state: parsed.state };
}

/**
 * Boots the single-shot loopback listener on a random ephemeral port.
 *
 * Returns immediately with `{ redirectUri, result }`. The caller passes
 * `redirectUri` to the sign-in page, then awaits `result` for the verified `{code, state}`.
 *
 * The server:
 *  - Closes itself after the first GET to `/callback` completes its response.
 *  - Closes itself if the token-exchange caller invokes `close()` (e.g. on a
 *    later failure that wants to abort the wait).
 *  - Times out after `timeoutMs` (default 5 minutes), or when `expireIn` says: the sign-in request's own lifetime.
 */
export async function startLoopback(opts: RunLoopbackOptions): Promise<StartedLoopback> {
  const {
    expectedState,
    expectedIssuer,
    successHtml = DEFAULT_SUCCESS_HTML,
    timeoutMs = 5 * 60_000,
  } = opts;

  let resolveResult!: (r: LoopbackResult) => void;
  let rejectResult!: (err: Error) => void;
  const result = new Promise<LoopbackResult>((res, rej) => {
    resolveResult = res;
    rejectResult = rej;
  });

  const server = http.createServer((req, res) => {
    // Only one path matters; ignore favicon/etc.
    const parsed = parseCallbackUrl(req.url ?? '/');
    if (parsed.pathname !== '/callback') {
      res.statusCode = 404;
      for (const [name, value] of Object.entries(PAGE_HEADERS)) res.setHeader(name, value);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not found');
      return;
    }

    try {
      const verified = verifyCallback(parsed, expectedState, expectedIssuer);
      res.statusCode = 200;
      for (const [name, value] of Object.entries(PAGE_HEADERS)) res.setHeader(name, value);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(successHtml, () => {
        // Close listener AFTER the response flushes so the person actually sees the page.
        server.close();
        server.closeAllConnections();
      });
      resolveResult(verified);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const shown = failurePage(err instanceof LoopbackError ? err : null, msg);
      res.statusCode = 400;
      for (const [name, value] of Object.entries(PAGE_HEADERS)) res.setHeader(name, value);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(FAILURE_HTML(shown.title, shown.message), () => {
        server.close();
        server.closeAllConnections();
      });
      rejectResult(err instanceof Error ? err : new Error(msg));
    }
  });

  // Bind on 127.0.0.1 explicitly (RFC 8252). port: 0 → OS picks a free port.
  await new Promise<void>((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rej);
      res();
    });
  });

  const addr = server.address() as AddressInfo;
  const redirectUri = `http://127.0.0.1:${addr.port}/callback`;

  // Hard timeout — never leave a port bound forever.
  let settled = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const expireIn = (ms: number) => {
    if (settled) return;
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    timeoutHandle = setTimeout(() => {
      rejectResult(new LoopbackError(messageForError('timeout').message, 'timeout'));
      server.close();
      server.closeAllConnections();
    }, ms);
    // Don't keep the process alive for the timeout once the server closes.
    timeoutHandle.unref?.();
  };
  expireIn(timeoutMs);

  // Make sure the timeout is cleared whichever way the promise settles.
  result
    .finally(() => {
      settled = true;
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    })
    .catch(() => {
      /* swallow — we only attached this for cleanup */
    });

  return {
    redirectUri,
    result,
    close: () => {
      try {
        server.close();
        server.closeAllConnections();
      } catch {
        // server already closed; ignore.
      }
    },
    expireIn,
  };
}

export class LoopbackError extends Error {
  readonly kind: string;
  constructor(message: string, kind: string) {
    super(message);
    this.name = 'LoopbackError';
    this.kind = kind;
  }
}

/** Constant-time string comparison for CSRF state checking. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
