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
const BRIDGE_LOGO = `<svg viewBox="0 0 818 148" xmlns="http://www.w3.org/2000/svg" aria-label="The Bridge" role="img"><path d="M668.241 0.0799866C684.368 0.0801786 696.657 3.98507 705.105 11.7929C713.026 19.1143 717.515 29.8687 718.572 44.0547C718.691 45.659 717.471 47.0329 715.868 47.1651L686.915 49.5511C685.213 49.6914 683.752 48.3801 683.562 46.6823C682.997 41.6277 681.537 37.8701 679.183 35.4091C676.367 32.3372 672.272 30.8008 666.896 30.8007C661.392 30.8007 656.783 32.5927 653.071 36.1767C649.487 39.6326 646.8 44.5604 645.008 50.9599C643.216 57.2319 642.319 64.5929 642.319 73.0409C642.319 81.4885 643.279 88.657 645.199 94.5448C647.119 100.433 649.936 104.977 653.648 108.177C657.36 111.248 661.776 112.785 666.896 112.785C672.656 112.785 677.135 110.734 680.334 106.639C683.534 102.543 685.136 96.5923 685.136 88.7851C685.136 87.8304 684.362 87.0565 683.408 87.0565H661.447C659.79 87.0565 658.447 85.7134 658.447 84.0565V62.9833C658.447 61.3265 659.79 59.9833 661.447 59.9833H716.695C718.352 59.9833 719.695 61.3265 719.695 62.9833V143.96C719.695 145.617 718.352 146.96 716.695 146.96H692.4C690.803 146.96 689.487 145.709 689.404 144.115L687.838 113.854C687.83 113.685 687.69 113.553 687.521 113.553C687.364 113.553 687.231 113.668 687.207 113.823C685.525 124.573 681.955 132.931 676.497 138.897C671.121 144.913 663.566 147.921 653.838 147.921C644.111 147.921 635.536 144.782 628.113 138.511C620.817 132.239 615.12 123.537 611.024 112.401C607.056 101.137 605.071 88.2723 605.071 73.8085C605.071 59.0885 607.439 46.2237 612.175 35.2157C617.039 24.0798 624.145 15.4408 633.489 9.29678C642.961 3.153 654.545 0.0799866 668.241 0.0799866Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M245.083 1.04092C254.682 1.041 262.683 2.63982 269.083 5.83975C275.482 9.03973 280.154 13.3281 283.098 18.704C286.17 24.0797 287.706 29.9675 287.707 36.3671C287.707 44.5587 285.21 51.855 280.218 58.2548C275.401 64.5932 268.511 68.7991 259.55 70.8689C259.398 70.9041 259.289 71.0397 259.289 71.1961C259.289 71.3696 259.423 71.5143 259.596 71.5302C269.811 72.4674 277.582 75.9152 282.905 81.871C288.409 87.759 291.161 95.9522 291.161 106.448C291.161 119.12 286.489 129.04 277.145 136.208C267.929 143.376 255.257 146.96 239.129 146.96H187.986C186.329 146.96 184.986 145.617 184.986 143.96V4.04093C184.986 2.38407 186.329 1.04092 187.986 1.04092H245.083ZM221.657 112.472C221.657 114.128 223 115.472 224.657 115.472H235.866C241.754 115.472 246.104 114.191 248.92 111.631C251.864 108.943 253.338 105.231 253.338 100.495C253.338 95.7595 251.864 92.1125 248.92 89.5526C246.104 86.8649 241.753 85.5214 235.866 85.5214H224.657C223 85.5214 221.657 86.8645 221.657 88.5214V112.472ZM221.657 60.4403C221.657 62.0972 223 63.4403 224.657 63.4403H235.098C240.729 63.4403 244.953 62.0964 247.769 59.4091C250.585 56.5931 251.994 52.7506 251.994 47.8866C251.993 42.8953 250.585 39.0549 247.769 36.3671C244.953 33.6797 240.729 32.3359 235.098 32.3358H224.657C223 32.3358 221.657 33.679 221.657 35.3358V60.4403Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M365.258 1.04092C379.849 1.04104 390.793 4.23949 398.088 10.6386C405.384 17.0386 409.034 25.5527 409.034 36.1767C409.034 45.0084 406.537 52.7533 401.545 59.4091C396.593 65.8845 388.87 70.5342 378.376 73.357C378.227 73.397 378.123 73.5319 378.123 73.6857C378.123 73.8626 378.259 74.0098 378.436 74.0249C384.683 74.5595 389.507 76.0248 392.906 78.4169C396.489 80.8489 399.176 84.4331 400.968 89.1689C402.76 93.7768 404.362 100.562 405.77 109.521C407.434 119.12 408.905 126.863 410.185 132.751C411.588 138.62 413.246 143.283 415.158 146.735C415.171 146.758 415.177 146.783 415.177 146.809C415.177 146.892 415.11 146.96 415.026 146.96H377.595C376.304 146.96 375.152 146.135 374.778 144.899C373.912 142.04 373.171 139.015 372.553 135.824C371.913 131.728 371.019 126.031 369.867 118.735C368.715 110.288 367.689 104.335 366.793 100.879C365.897 97.4234 364.361 94.8639 362.185 93.2001C360.009 91.5363 356.746 90.7041 352.394 90.704H345.026C343.369 90.704 342.026 92.0472 342.026 93.704V143.96C342.026 145.617 340.683 146.96 339.026 146.96H308.355C306.698 146.96 305.355 145.617 305.355 143.96V4.04093C305.355 2.38407 306.698 1.04092 308.355 1.04092H365.258ZM342.026 62.1689C342.026 63.8257 343.369 65.1689 345.026 65.1689H354.313C360.073 65.1689 364.554 63.7602 367.754 60.9442C370.954 58.0003 372.553 53.9674 372.553 48.8476C372.553 43.7278 370.954 39.6948 367.754 36.7509C364.554 33.8069 360.073 32.3358 354.313 32.3358H345.026C343.369 32.3358 342.026 33.679 342.026 35.3358V62.1689Z" fill="currentColor"/><path d="M463.892 143.96C463.892 145.617 462.549 146.96 460.892 146.96H430.221C428.564 146.96 427.221 145.617 427.221 143.96V4.04093C427.221 2.38407 428.564 1.04092 430.221 1.04092H460.892C462.549 1.04092 463.892 2.38407 463.892 4.04092V143.96Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M526.892 1.04092C540.716 1.04106 552.556 4.11101 562.412 10.2548C572.395 16.3987 579.947 24.9756 585.067 35.9833C590.315 46.9913 592.939 59.6005 592.939 73.8085C592.939 88.6562 590.315 101.584 585.067 112.592C579.947 123.599 572.395 132.111 562.412 138.127C552.556 144.015 540.716 146.96 526.892 146.96H484.962C483.306 146.96 481.962 145.617 481.962 143.96V4.04093C481.962 2.38407 483.306 1.04092 484.962 1.04092H526.892ZM518.443 111.127C518.443 112.784 519.786 114.127 521.443 114.127H526.315C535.531 114.127 542.699 110.929 547.819 104.529C553.067 98.1293 555.691 87.8882 555.691 73.8085C555.691 60.1128 553.067 50.065 547.819 43.6649C542.571 37.1369 535.403 33.871 526.315 33.871H521.443C519.786 33.871 518.443 35.2141 518.443 36.871V111.127Z" fill="currentColor"/><path d="M817.409 29.3358C817.409 30.9927 816.066 32.3358 814.409 32.3358H775.866C774.209 32.3358 772.866 33.679 772.866 35.3358V55.6386C772.866 57.2954 774.209 58.6386 775.866 58.6386H811.722C813.379 58.6386 814.722 59.9817 814.722 61.6386V84.247C814.722 85.9038 813.379 87.247 811.722 87.247H775.866C774.209 87.247 772.866 88.5901 772.866 90.247V112.472C772.866 114.128 774.209 115.472 775.866 115.472H814.602C816.259 115.472 817.602 116.815 817.602 118.472V143.96C817.602 145.617 816.259 146.96 814.602 146.96H739.385C737.728 146.96 736.385 145.617 736.385 143.96V4.04093C736.385 2.38407 737.728 1.04092 739.385 1.04092H814.409C816.066 1.04092 817.409 2.38407 817.409 4.04092V29.3358Z" fill="currentColor"/><path d="M24.9781 46.2801C6.73814 46.2801 0.210141 38.0241 0.402141 30.5361C0.402141 22.8561 7.12214 14.7921 17.6821 14.7921C23.8261 14.7921 28.4341 17.4801 29.5861 21.5121C29.5861 21.8961 29.7781 22.2801 29.7781 22.4721C29.7781 23.4321 29.0101 23.8161 27.2821 23.4321C25.9381 23.0481 25.3621 22.6641 23.6341 22.6641C18.8341 22.6641 16.3381 25.7361 16.3381 28.6161C16.1461 33.4161 22.0981 34.5681 27.8581 34.5681C30.1621 34.5681 32.4661 34.3761 34.1941 34.1841C51.8581 32.2641 106.194 19.4001 135.378 19.4001C142.482 19.4001 147.666 20.1681 150.546 21.7041C151.314 22.0881 151.698 22.4721 151.698 22.8561C151.698 23.2401 150.93 23.6241 149.394 23.8161C96.7861 29.9601 58.1941 43.0161 33.0421 45.7041C30.3541 46.0881 27.6661 46.2801 24.9781 46.2801ZM109.65 95.0481L109.074 95.2401C108.69 95.2401 107.73 95.6241 107.346 95.0481C107.346 94.8561 107.346 94.8561 107.346 94.6641C107.346 94.2801 107.73 93.7041 108.306 93.1281C109.842 91.4001 110.802 89.8641 110.994 88.1361C111.186 86.0241 111.186 84.2961 111.186 82.1841C111.378 80.2641 111.186 78.5361 111.186 76.8081C111.186 74.3121 111.186 71.8161 111.378 69.1281C111.378 66.8241 111.378 65.4801 111.378 64.1361C111.378 63.1761 111.186 62.4081 111.186 61.4481C111.186 59.3361 111.186 56.8401 111.186 54.1521C110.994 52.4241 109.842 50.5041 107.73 49.1601C107.346 48.9681 107.346 48.5841 107.538 48.3921C107.538 48.2001 107.73 48.0081 108.498 47.6241C108.69 47.6241 109.074 47.4321 109.65 47.4321C109.842 47.2401 110.034 47.2401 110.034 47.2401H110.226C111.57 47.0481 112.722 46.6641 114.066 46.4721L115.026 46.2801C115.602 46.0881 116.178 46.0881 116.754 45.8961C117.522 45.7041 118.098 45.7041 118.866 45.5121C119.442 45.3201 120.21 45.1281 120.978 45.1281L121.362 44.9361C123.282 44.5521 125.394 44.1681 127.506 43.7841C129.618 43.4001 131.538 43.0161 133.266 42.6321C134.418 42.2481 135.378 42.0561 136.338 41.8641C138.258 41.4801 140.178 41.0961 141.906 40.7121C142.29 40.7121 142.482 40.7121 142.674 40.5201C142.866 40.5201 143.25 40.5201 143.442 40.5201L143.634 40.3281C144.21 40.3281 144.594 40.3281 144.786 40.7121C144.978 40.9041 144.978 41.0961 144.978 41.4801V41.6721C144.978 42.2481 144.978 42.8241 144.978 43.4001C144.786 43.9761 144.786 44.5521 144.786 45.1281V45.8961C144.978 46.8561 144.978 47.8161 144.978 48.7761C144.978 49.1601 144.978 49.7361 144.786 50.1201C144.594 50.8881 144.018 51.0801 143.826 51.0801C143.442 51.0801 143.25 51.0801 143.058 51.0801C140.946 49.9281 138.45 49.5441 136.146 49.9281C132.498 50.6961 129.426 51.2721 126.546 51.8481C125.778 52.0401 125.202 52.2321 124.434 52.2321C124.242 52.4241 124.05 52.6161 123.858 52.8081C123.858 53.1921 123.858 53.3841 123.858 53.5761C123.858 55.8801 123.858 57.9921 123.858 60.2961C123.858 61.4481 124.05 62.6001 124.05 63.7521C124.05 63.9441 124.242 64.1361 124.434 63.9441C125.01 63.9441 125.394 63.7521 126.162 63.7521L130.578 62.7921C132.114 62.4081 133.842 62.0241 135.378 61.8321H135.57C135.762 61.6401 135.954 61.6401 136.146 61.6401C136.914 61.6401 136.914 62.2161 136.914 62.6001C136.914 62.7921 136.914 63.1761 136.914 63.3681V63.7521C136.914 64.3281 136.914 65.0961 136.914 65.8641V66.6321C136.914 66.8241 136.914 67.2081 136.914 67.4001V67.9761C136.914 67.9761 136.914 67.9761 136.914 68.1681C136.914 68.7441 136.53 69.1281 135.762 69.1281H135.57C135.57 69.3201 135.378 69.3201 135.186 69.3201C134.994 69.3201 134.802 69.5121 134.61 69.5121H134.418C133.65 69.7041 132.69 69.8961 131.922 70.0881C130.386 70.2801 129.042 70.6641 127.698 70.8561C126.738 71.0481 125.586 71.2401 124.434 71.6241H124.05C124.05 72.3921 123.858 73.1601 123.858 73.9281C123.858 74.6961 123.858 75.4641 123.858 76.2321C123.858 77.0001 123.858 77.7681 123.858 78.7281C123.858 79.4961 123.858 80.2641 123.858 81.4161V83.7201C123.858 83.9121 124.242 84.1041 124.434 84.1041L125.586 83.7201C126.93 83.5281 128.466 83.1441 129.81 82.9521C132.69 82.3761 134.61 81.8001 137.106 81.2241C139.218 80.4561 140.946 79.4961 142.866 77.9601C143.442 77.1921 144.018 76.8081 144.594 76.8081C144.786 76.6161 144.978 76.8081 145.17 76.8081C145.554 77.0001 145.746 77.3841 145.746 77.9601C145.554 78.5361 145.746 79.1121 145.746 79.4961C145.746 80.0721 145.746 80.8401 145.554 81.8001C145.554 82.1841 145.746 82.7601 145.746 83.3361C145.746 83.7201 145.746 84.1041 145.746 84.4881C145.746 85.0641 145.746 85.8321 145.746 86.6001C145.554 87.1761 145.17 87.5601 144.786 87.7521C144.402 87.9441 144.018 88.1361 143.634 88.1361C141.714 88.5201 139.794 88.9041 137.874 89.2881C136.914 89.4801 135.954 89.6721 134.994 89.8641C134.034 90.0561 133.074 90.2481 132.114 90.4401C130.578 90.8241 129.618 91.0161 128.466 91.2081C127.698 91.4001 126.738 91.5921 125.778 91.7841H125.394C124.434 91.9761 123.474 92.1681 122.514 92.3601C122.514 92.5521 122.514 92.5521 122.514 92.5521C122.13 92.5521 121.554 92.7441 121.17 92.7441C120.786 92.9361 120.21 92.9361 119.826 93.1281C119.442 93.1281 117.138 93.7041 114.642 94.0881L113.874 94.2801C112.722 94.4721 111.954 94.6641 111.186 94.8561C110.61 94.8561 110.226 95.0481 109.65 95.0481ZM54.9301 106.376L54.3541 106.568C53.9701 106.568 53.0101 106.76 52.6261 106.376C52.6261 106.184 52.6261 106.184 52.6261 105.992C52.6261 105.608 53.0101 105.032 53.5861 104.456C55.1221 102.728 55.8901 101.192 56.2741 99.4641C56.4661 97.3521 56.4661 95.6241 56.4661 93.5121C56.4661 92.7441 56.6581 92.1681 56.6581 91.4001C56.6581 90.4401 56.6581 89.4801 56.6581 88.7121C56.6581 87.5601 56.6581 86.6001 56.6581 85.6401C56.6581 84.4881 56.4661 83.3361 56.4661 81.9921C56.4661 78.7281 56.6581 77.0001 56.6581 75.4641C56.4661 74.6961 56.4661 74.1201 56.4661 73.3521C56.4661 71.0481 56.4661 68.3601 56.4661 65.4801C56.2741 63.7521 55.1221 61.8321 53.0101 60.4881C52.6261 60.2961 52.6261 59.9121 52.8181 59.7201C52.8181 59.5281 53.0101 59.3361 53.7781 58.9521C53.9701 58.9521 54.3541 58.7601 54.9301 58.7601C55.1221 58.5681 55.1221 58.5681 55.3141 58.5681H55.5061C56.6581 58.3761 58.0021 57.9921 59.3461 57.8001L60.3061 57.6081C60.8821 57.4161 61.4581 57.4161 61.8421 57.2241H62.0341C63.3781 57.0321 64.7221 56.6481 66.0661 56.4561L66.6421 56.2641C67.7941 56.0721 68.5621 55.8801 69.3301 55.6881C69.9061 55.6881 70.2901 55.4961 70.8661 55.4961L71.4421 55.3041C71.8261 55.1121 72.7861 54.9201 73.1701 55.4961C73.1701 55.6881 73.1701 55.6881 73.1701 55.8801C73.1701 56.2641 72.7861 56.8401 72.2101 57.4161C70.6741 59.1441 69.9061 60.6801 69.7141 62.4081C69.3301 64.5201 69.3301 66.2481 69.3301 68.3601C69.3301 70.0881 69.3301 71.6241 69.3301 73.5441L71.2501 73.1601C72.0181 72.9681 72.7861 72.7761 73.9381 72.5841L78.5461 71.6241C79.3141 71.4321 80.0821 71.2401 81.0421 71.0481C81.2341 71.0481 81.6181 70.8561 81.6181 70.6641V70.2801C81.4261 69.3201 81.4261 68.5521 81.4261 67.5921C81.4261 65.4801 81.4261 62.9841 81.4261 60.2961C81.2341 58.5681 80.0821 56.6481 77.9701 55.4961C77.5861 55.1121 77.5861 54.7281 77.7781 54.5361C77.7781 54.3441 77.9701 54.1521 78.7381 53.7681C78.9301 53.7681 79.3141 53.5761 79.8901 53.5761C80.0821 53.5761 80.2741 53.3841 80.2741 53.3841H80.4661C81.6181 53.1921 82.7701 53.0001 83.9221 52.6161L85.4581 52.4241C87.5701 52.0401 89.6821 51.4641 91.6021 51.0801C92.7541 50.8881 93.5221 50.6961 94.2901 50.5041C94.8662 50.5041 95.2501 50.3121 95.8262 50.3121L96.4021 50.1201C96.7861 50.1201 97.7461 49.9281 98.1301 50.3121C98.1301 50.5041 98.1301 50.5041 98.1301 50.6961C98.1301 51.0801 97.7461 51.6561 97.1701 52.2321C95.6341 53.9601 94.8662 55.4961 94.6741 57.2241C94.2901 59.3361 94.2901 61.0641 94.2901 63.1761C94.2901 63.9441 94.2901 64.7121 94.0982 65.4801C94.0982 66.6321 94.0982 67.4001 94.0982 68.5521C94.0982 69.3201 94.0982 70.4721 94.0982 71.4321C94.2901 72.5841 94.2901 73.7361 94.2901 74.8881C94.2901 78.1521 94.0982 79.6881 94.2901 81.2241C94.2901 82.1841 94.2901 82.9521 94.2901 83.9121C94.2901 86.0241 94.2901 88.5201 94.4821 91.2081C94.4821 92.9361 95.6341 94.8561 97.7461 96.2001C98.1301 96.3921 98.1301 96.7761 98.1301 96.9681C97.9381 97.1601 97.7461 97.3521 97.1701 97.7361C96.7861 97.7361 96.4021 97.9281 95.8262 97.9281C95.8262 98.1201 95.6341 98.1201 95.4421 98.1201H95.2501C94.0982 98.3121 92.7541 98.6961 91.4102 98.8881L90.4502 99.0801C90.0661 99.2721 89.4901 99.2721 88.9141 99.4641H88.7222C87.3781 99.6561 86.0341 100.04 84.6901 100.232L84.1141 100.424C83.7301 100.616 83.3461 100.616 83.1541 100.616C82.3861 100.808 81.8101 100.808 81.4261 101C80.8501 101 80.4661 101.192 79.8901 101.192L79.3141 101.384C78.9301 101.384 77.9701 101.768 77.5861 101.192C77.5861 101 77.5861 101 77.5861 100.808C77.5861 100.424 77.9701 99.8481 78.5461 99.2721C80.0821 97.5441 81.0421 96.0081 81.2341 94.2801C81.4261 92.1681 81.4261 90.4401 81.4261 88.3281C81.6181 86.4081 81.6181 84.6801 81.4261 82.9521C81.4261 81.6081 81.4261 80.2641 81.4261 78.9201C81.4261 78.7281 81.2341 78.5361 81.0421 78.7281C80.6581 78.7281 80.2741 78.7281 79.8901 78.9201C78.5461 79.1121 77.0101 79.4961 75.6661 79.6881C74.7061 79.8801 73.5541 80.2641 72.2101 80.4561C71.2501 80.6481 70.2901 80.8401 69.3301 81.0321V81.4161C69.1381 83.7201 69.3301 85.0641 69.3301 86.4081C69.3301 87.1761 69.3301 88.1361 69.3301 89.0961C69.3301 91.2081 69.3301 93.7041 69.5221 96.3921C69.5221 98.1201 70.6741 100.04 72.7861 101.192C73.1701 101.576 73.1701 101.768 73.1701 101.96C72.9781 102.152 72.7861 102.536 72.2101 102.728C71.8261 102.92 71.4421 103.112 71.0581 103.112C70.8661 103.112 70.6741 103.112 70.4821 103.304C69.1381 103.496 67.9861 103.688 66.8341 103.88L65.2981 104.264C63.3781 104.648 61.2661 105.032 59.1541 105.608C58.0021 105.8 57.2341 105.992 56.4661 106.184C55.8901 106.184 55.5061 106.376 54.9301 106.376ZM17.8741 114.056L17.2981 114.248C16.9141 114.248 15.9541 114.44 15.5701 114.056C15.5701 113.864 15.5701 113.864 15.5701 113.672C15.5701 113.288 15.9541 112.712 16.5301 112.136C18.0661 110.408 18.8341 108.68 19.0261 107.144C19.4101 105.032 19.4101 103.304 19.4101 101.192C19.4101 98.6961 19.6021 96.2001 19.6021 93.7041C19.4101 93.1281 19.4101 92.5521 19.4101 91.9761C19.4101 91.2081 19.4101 90.4401 19.4101 89.6721C19.4101 86.2161 19.6021 84.6801 19.4101 83.1441C19.4101 82.3761 19.4101 81.6081 19.4101 80.8401V79.1121C19.4101 78.3441 19.4101 77.5761 19.4101 76.6161C19.4101 76.0401 19.4101 75.4641 19.4101 74.8881C19.4101 74.5041 19.4101 74.1201 19.4101 73.9281C19.2181 73.5441 18.8341 73.7361 18.6421 73.7361C18.2581 73.7361 17.8741 73.9281 17.4901 73.9281C16.7221 74.1201 16.1461 74.3121 15.3781 74.5041C12.6901 75.0801 10.0021 77.0001 8.27414 78.7281C8.08214 78.9201 7.69814 79.1121 7.50614 79.1121C7.31414 79.1121 6.73814 79.1121 6.54614 78.5361C6.35414 78.1521 6.35414 77.5761 6.35414 77.1921C6.35414 76.0401 6.35414 75.0801 6.35414 74.1201V73.3521C6.35414 72.7761 6.35414 72.3921 6.35414 72.0081C6.35414 71.4321 6.35414 70.6641 6.35414 70.0881C6.35414 69.7041 6.54614 69.3201 6.73814 68.9361C7.31414 68.5521 7.89014 68.3601 8.46614 68.3601L14.6101 67.0161C18.0661 66.2481 21.5221 65.6721 24.7861 64.9041C26.8981 64.5201 29.2021 63.9441 31.3141 63.5601H31.6981C32.4661 63.3681 33.2341 63.1761 34.0021 62.9841C34.7701 62.9841 35.5381 62.7921 36.1141 62.6001L43.2181 61.0641C43.7941 61.0641 45.1381 60.6801 45.1381 62.0241C45.1381 63.3681 45.1381 64.9041 45.3301 66.2481C45.3301 67.2081 45.3301 67.7841 45.3301 68.3601C45.1381 68.7441 45.1381 69.1281 45.1381 69.5121C45.1381 70.4721 45.1381 70.8561 44.7541 71.2401C44.5621 71.4321 44.3701 71.6241 44.1781 71.6241C43.6021 71.8161 43.0261 71.6241 42.2581 71.2401C40.3381 70.2801 38.6101 69.8961 36.6901 70.0881C35.3461 70.2801 34.0021 70.6641 32.8501 70.8561C32.4661 70.8561 32.2741 71.0481 32.2741 71.2401C32.2741 72.5841 32.2741 73.7361 32.2741 74.8881V76.0401C32.0821 77.7681 32.0821 79.6881 32.2741 81.4161C32.2741 83.9121 32.2741 86.4081 32.0821 89.0961C32.0821 91.4001 32.0821 92.7441 32.0821 94.0881C32.0821 94.8561 32.0821 95.8161 32.0821 96.7761C32.0821 98.8881 32.2741 101.384 32.2741 104.072C32.2741 105.8 33.6181 107.72 35.7301 108.872C36.1141 109.256 36.1141 109.448 35.9221 109.64C35.9221 110.024 35.7301 110.216 34.9621 110.408C34.7701 110.6 34.3861 110.792 33.8101 110.792C33.6181 110.792 33.4261 110.984 33.4261 110.984H33.2341C32.0821 111.176 30.9301 111.368 29.7781 111.56L28.2421 111.944C26.1301 112.328 24.0181 112.712 22.0981 113.288C21.7141 113.288 21.3301 113.48 20.9461 113.48C20.3701 113.672 19.7941 113.672 19.2181 113.864C18.8341 113.864 18.4501 114.056 17.8741 114.056ZM134.226 141.896C128.274 141.896 123.666 139.208 122.514 135.176C122.514 134.792 122.322 134.408 122.322 134.024C122.322 133.064 123.09 132.872 124.818 133.256C126.162 133.448 126.738 134.024 128.466 134.024C133.266 134.024 135.762 130.952 135.762 127.88C135.762 123.272 130.002 122.12 124.242 122.12C121.938 122.12 119.634 122.312 117.906 122.504C100.242 124.424 45.9061 137.096 16.7221 137.096C9.61814 137.096 4.43414 136.52 1.36214 134.792C0.786141 134.408 0.402141 134.024 0.402141 133.832C0.402141 133.448 1.17014 133.064 2.70614 132.872C55.3141 126.728 93.9061 113.672 119.058 110.792C121.746 110.6 124.434 110.408 127.122 110.408C145.362 110.408 151.89 118.472 151.698 126.152C151.698 133.64 144.978 141.896 134.226 141.896Z" fill="currentColor"/></svg>`;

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
