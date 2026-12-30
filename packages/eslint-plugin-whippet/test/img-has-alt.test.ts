import { rules } from "../src";
import { whipTester } from "./rule-tester";

whipTester().run("img-has-alt", rules["img-has-alt"], {
  valid: [
    'img(src="/a.png" alt="A chart")',
    'img(src="/a.png" alt="")',
    "img(src={url} {alt})",
    "img({...attrs})",
    'IMG(src="/a.png" ALT="x")',
    'p(alt="not an image")',
  ],
  invalid: [
    { code: 'img(src="/a.png")', errors: [{ messageId: "missing", line: 1, column: 1, endColumn: 4 }] },
    { code: 'p\n  img.photo(src="/a.png")', errors: [{ messageId: "missing", line: 2, column: 3, endColumn: 12 }] },
  ],
});
