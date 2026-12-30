/**
 * Finds `{expr}` interpolation written inside a `@style` section (WHIP4002). Styles never interpolate
 * (decision 0005): braces are CSS. A brace pair holding nothing but a TypeScript-looking name, member access or
 * call, such as `{accent}` or `{theme.color}`, is not CSS either, so it is almost certainly an attempt to
 * interpolate. Sass `#{...}` and Less `@{...}` interpolation are the preprocessor's own and are left alone.
 */
import { skipAtom } from "./lex";

const EXPRESSION = /^\s*[A-Za-z_$][\w$]*(?:\s*\??\.\s*[A-Za-z_$][\w$]*|\[[^\]\n]*\]|\([^)\n]*\))*\s*$/;

/** A `{...}` found in a stylesheet; offsets are into the stylesheet text, `end` just past the `}`. */
export interface Interpolation {
  readonly start: number;
  readonly end: number;
}

/**
 * Every brace pair in `css` that looks like template interpolation.
 *
 * @example
 * ```ts
 * findInterpolations(".a { color: {accent} }"); // [{ start: 12, end: 20 }]
 * findInterpolations(".a { width: #{$w} }"); // []
 * ```
 */
export function findInterpolations(css: string): Interpolation[] {
  const found: Interpolation[] = [];
  let i = 0;
  while (i < css.length) {
    const skipped = skipAtom(css, i, css.length);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    if (css[i] === "{" && css[i - 1] !== "#" && css[i - 1] !== "@") {
      const close = css.indexOf("}", i);
      const newline = css.indexOf("\n", i);
      if (close !== -1 && (newline === -1 || close < newline) && EXPRESSION.test(css.slice(i + 1, close))) {
        found.push({ start: i, end: close + 1 });
        i = close + 1;
        continue;
      }
    }
    i += 1;
  }
  return found;
}
