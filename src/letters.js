// The emails Tend writes, other than the daily reminder (that's digest.js). Pure.
import { escHtml, frame } from './digest.js';

// "12345678" is easier to carry from one screen to another as "1234 5678".
export const spaced = (code) => (code.length > 5 ? `${code.slice(0, Math.ceil(code.length / 2))} ${code.slice(Math.ceil(code.length / 2))}` : code);

// No link on purpose. A link opened inside a mail app signs you in there and not in your browser, and
// some mail systems open every link themselves first, which uses it up.
export function codeLetter(code) {
  const shown = spaced(code);
  const why = 'You’re getting this because somebody typed your address into Tend. If that wasn’t you, ignore it: without the code, nothing happens.';
  return {
    subject: `${shown} is your Tend code`,
    text: `Your Tend code is ${shown}\n\nType it into the page you came from. It works for one hour.\n\n${why}`,
    html: frame(`<p style="margin:0 6px 4px;font-size:17px">Your code for Tend</p>
<p style="margin:0 0 14px;padding:20px 24px;border-radius:28px;background:#fffbf7;font-size:38px;line-height:1.1;font-weight:700;letter-spacing:.02em">${escHtml(shown)}</p>
<p style="margin:0 6px 0">Type it into the page you came from. It works for one hour.</p>
<p style="margin:18px 6px 0;color:#6f5a50;font-size:15.5px">${why}</p>`),
  };
}
