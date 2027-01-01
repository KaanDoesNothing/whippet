/**
 * `cn()` and `variants()` (decision 0654): class joining like clsx, conflicts like tailwind-merge for the utilities
 * the shadcn port uses, and cva-shaped variants.
 */
import { describe, expect, test } from "bun:test";
import { cn, variants, type VariantProps } from "../../src/ui/index";

describe("cn joins", () => {
  test("strings, numbers, arrays and objects; skips falsy values and repeats", () => {
    expect(cn("a", 0, 1n, ["b", ["c", null]], { d: true, e: false, f: 1 }, undefined, false, true, "")).toBe(
      "a 0 1 b c d f",
    );
    expect(cn("  a   b ", "a")).toBe("b a");
    expect(cn()).toBe("");
  });
});

describe("cn resolves conflicts", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["px-4 py-2 px-2", "py-2 px-2"],
    ["p-4 px-2", "p-4 px-2"],
    ["px-2 p-4", "p-4"],
    ["py-1 pt-3 py-2", "py-2"],
    ["m-2 -mx-1", "m-2 -mx-1"],
    ["mx-2 -mx-1", "-mx-1"],
    ["mt-2 my-4", "my-4"],
    ["gap-2 gap-x-4", "gap-2 gap-x-4"],
    ["gap-x-4 gap-2", "gap-2"],
    ["h-9 w-4 size-8", "size-8"],
    ["size-8 h-4", "size-8 h-4"],
    ["min-w-0 min-w-8 max-w-sm max-w-lg min-h-4", "min-w-8 max-w-lg min-h-4"],
    ["block flex hidden", "hidden"],
    ["relative absolute", "absolute"],
    ["inset-0 top-2", "inset-0 top-2"],
    ["top-2 left-1 inset-0", "inset-0"],
    ["inset-x-0 left-2", "inset-x-0 left-2"],
    ["right-2 inset-x-0", "inset-x-0"],
    ["inset-y-0 top-1 start-2 end-1 bottom-0 z-10 z-50", "inset-y-0 top-1 start-2 end-1 bottom-0 z-50"],
    ["bg-primary hover:bg-primary/90 bg-destructive", "hover:bg-primary/90 bg-destructive"],
    ["bg-[#fff] bg-red-500", "bg-red-500"],
    [
      "bg-cover bg-red-500 bg-center bg-no-repeat bg-fixed bg-none bg-clip-text",
      "bg-cover bg-red-500 bg-center bg-no-repeat bg-fixed bg-none bg-clip-text",
    ],
    ["text-sm text-muted-foreground text-lg", "text-muted-foreground text-lg"],
    ["text-left text-center text-red-500 text-white", "text-center text-white"],
    ["text-[14px] text-[#333] text-base text-[1rem]", "text-[#333] text-[1rem]"],
    ["leading-none text-sm", "text-sm"],
    ["text-sm leading-none", "text-sm leading-none"],
    ["font-medium font-semibold font-mono font-sans", "font-semibold font-sans"],
    ["rounded-md rounded-lg", "rounded-lg"],
    ["rounded-t-lg rounded-md", "rounded-md"],
    ["rounded-tl-sm rounded-t-lg", "rounded-t-lg"],
    ["rounded-md rounded-t-none", "rounded-md rounded-t-none"],
    [
      "rounded-full rounded-[4px] rounded-r-lg rounded-tr-none rounded-b rounded-bl-md rounded-l-none rounded-s rounded-e rounded-br-sm",
      "rounded-[4px] rounded-r-lg rounded-tr-none rounded-b rounded-l-none rounded-s rounded-e rounded-br-sm",
    ],
    ["border border-2 border-input border-destructive", "border-2 border-destructive"],
    ["border-t border border-b-2", "border border-b-2"],
    ["border-x border-l-2", "border-x border-l-2"],
    ["border-l-2 border-x", "border-x"],
    ["border-t-2 border-y", "border-y"],
    ["border-dashed border-solid border-transparent border-border", "border-solid border-border"],
    ["border-[3px] border", "border"],
    [
      "ring ring-2 ring-ring ring-ring/50 ring-[3px] ring-inset ring-offset-2 ring-offset-1 ring-offset-background",
      "ring-ring/50 ring-[3px] ring-inset ring-offset-1 ring-offset-background",
    ],
    [
      "outline outline-none outline-2 outline-1 outline-ring outline-offset-2 outline-offset-4",
      "outline-none outline-1 outline-ring outline-offset-4",
    ],
    ["shadow-xs shadow-md shadow-red-500 shadow-black/50", "shadow-md shadow-black/50"],
    ["opacity-50 opacity-70 cursor-pointer cursor-default", "opacity-70 cursor-default"],
    ["overflow-x-auto overflow-hidden", "overflow-hidden"],
    [
      "overflow-hidden overflow-x-auto overflow-y-scroll overflow-y-auto",
      "overflow-hidden overflow-x-auto overflow-y-auto",
    ],
    ["flex-1 flex-none grow shrink-0 basis-1/2 flex", "flex-none grow shrink-0 basis-1/2 flex"],
    ["grow shrink basis-0 flex-auto", "flex-auto"],
    ["flex-row flex-col flex-wrap flex-nowrap", "flex-col flex-nowrap"],
    [
      "items-center items-start justify-between justify-center justify-items-start justify-self-end",
      "items-start justify-center justify-items-start justify-self-end",
    ],
    [
      "self-start self-end content-center content-start place-items-center place-content-start place-self-end",
      "self-end content-start place-items-center place-content-start place-self-end",
    ],
    [
      "grid-cols-2 grid-cols-3 grid-rows-1 grid-flow-row auto-rows-min auto-cols-fr col-span-2 col-start-1 col-end-3 row-span-2 row-start-1 row-end-2 col-auto row-auto",
      "grid-cols-3 grid-rows-1 grid-flow-row auto-rows-min auto-cols-fr col-start-1 col-end-3 row-start-1 row-end-2 col-auto row-auto",
    ],
    ["order-1 order-2 space-x-2 space-x-4 space-y-1 space-x-reverse", "order-2 space-x-4 space-y-1 space-x-reverse"],
    [
      "tracking-tight tracking-wide whitespace-nowrap whitespace-normal break-words break-all line-clamp-1 line-clamp-2",
      "tracking-wide whitespace-normal break-all line-clamp-2",
    ],
    [
      "truncate text-clip text-wrap text-balance italic not-italic uppercase lowercase",
      "text-clip text-balance not-italic lowercase",
    ],
    ["underline no-underline underline-offset-4 underline-offset-2", "no-underline underline-offset-2"],
    [
      "pointer-events-none pointer-events-auto select-none select-text resize resize-none appearance-none",
      "pointer-events-auto select-text resize-none appearance-none",
    ],
    [
      "transition transition-colors duration-100 duration-200 ease-in ease-out delay-75 animate-pulse animate-spin",
      "transition-colors duration-200 ease-out delay-75 animate-spin",
    ],
    [
      "aspect-square aspect-video object-cover object-contain object-center fill-primary fill-none stroke-2 stroke-1 stroke-white",
      "aspect-video object-contain object-center fill-none stroke-1 stroke-white",
    ],
    [
      "list-disc list-none sr-only not-sr-only visible invisible isolate box-border box-content",
      "list-none not-sr-only invisible isolate box-content",
    ],
    ["scroll-my-1 scroll-my-2 scroll-p-2 scroll-p-4", "scroll-my-2 scroll-p-4"],
    ["static fixed sticky", "sticky"],
  ];
  for (const [input, output] of cases) {
    test(input, () => {
      expect(cn(input)).toBe(output);
    });
  }

  test("variants are separate: hover, dark and breakpoints keep their own classes, in any order", () => {
    expect(cn("hover:bg-accent dark:hover:bg-accent/50 bg-transparent", "hover:bg-muted")).toBe(
      "dark:hover:bg-accent/50 bg-transparent hover:bg-muted",
    );
    expect(cn("dark:hover:bg-red-500", "hover:dark:bg-blue-500")).toBe("hover:dark:bg-blue-500");
    expect(cn("md:text-sm text-base", "md:text-lg")).toBe("text-base md:text-lg");
    expect(cn("data-[state=open]:bg-accent", "data-[state=open]:bg-muted")).toBe("data-[state=open]:bg-muted");
    expect(cn("[&_svg]:size-4", "[&_svg]:size-3")).toBe("[&_svg]:size-3");
  });

  test("important classes do not conflict with plain ones", () => {
    expect(cn("!p-2 p-4")).toBe("!p-2 p-4");
    expect(cn("p-2! !p-4")).toBe("!p-4");
  });

  test("unknown classes are always kept", () => {
    expect(cn("btn card", "my-plugin-thing", "has-[>svg]:px-3")).toBe("btn card my-plugin-thing has-[>svg]:px-3");
  });
});

describe("variants", () => {
  const button = variants("inline-flex h-9 px-4", {
    variants: {
      variant: { default: "bg-primary", outline: "border bg-background" },
      size: { default: "", sm: "h-8 px-3", lg: ["h-10", "px-6"] },
      block: { true: "w-full", false: "" },
    },
    defaultVariants: { variant: "default", size: "default", block: false },
    compoundVariants: [
      { variant: "outline", size: ["sm", "lg"], class: "shadow-xs" },
      { variant: "default", block: true, className: "justify-center" },
    ],
  });

  test("defaults, chosen values, booleans and the caller's class", () => {
    expect(button()).toBe("inline-flex h-9 px-4 bg-primary");
    expect(button({ variant: "outline", size: "sm" })).toBe("inline-flex border bg-background h-8 px-3 shadow-xs");
    expect(button({ size: "lg", variant: "outline" })).toBe("inline-flex border bg-background h-10 px-6 shadow-xs");
    expect(button({ block: true })).toBe("inline-flex h-9 px-4 bg-primary w-full justify-center");
    expect(button({ class: "px-8 bg-red-500", className: "h-12" })).toBe("inline-flex px-8 bg-red-500 h-12");
    expect(button({ variant: null, size: undefined })).toBe("inline-flex h-9 px-4 bg-primary");
  });

  test("an unknown value adds nothing; no config is the base alone", () => {
    // A value from outside the type, as a template might pass through a cast.
    const loose: Parameters<typeof button>[0] = JSON.parse('{"variant":"nope"}') as Parameters<typeof button>[0];
    expect(button(loose)).toBe("inline-flex h-9 px-4");
    expect(variants("a b")({ class: "c" })).toBe("a b c");
  });

  test("VariantProps names the variants", () => {
    const props: VariantProps<typeof button> = { variant: "outline", size: "sm", block: true };
    expect(button(props)).toContain("w-full");
  });
});

describe("remembered answers (decision 0890)", () => {
  test("cn gives the same answer from memory, also after more lists than it keeps", () => {
    const lists = ["px-4 py-2 px-2", "bg-primary hover:bg-primary/90 bg-destructive", "text-sm text-lg", "p-4 px-2"];
    const first = lists.map((list) => cn(list));
    expect(first).toEqual(["py-2 px-2", "hover:bg-primary/90 bg-destructive", "text-lg", "p-4 px-2"]);
    // More distinct lists than the 1,024 kept, with bases it has not seen, so both memories drop their oldest.
    for (let i = 0; i < 3000; i += 1) expect(cn(`p-${String(i)} p-1 w-${String(i)}`)).toBe(`p-1 w-${String(i)}`);
    expect(lists.map((list) => cn(list))).toEqual(first);
    // The same tokens given in other shapes are the same list.
    expect(cn(["px-4", ["py-2"]], { "px-2": true })).toBe("py-2 px-2");
    expect(cn("  px-4\tpy-2\npx-2 ")).toBe("py-2 px-2");
  });

  test("variants remembers selections with text classes and computes the others each time", () => {
    const badge = variants("inline-flex px-2", {
      variants: { tone: { plain: "", loud: "font-bold px-3" } },
      compoundVariants: [{ tone: "loud", class: "uppercase" }],
    });
    // A name only a compound variant tests is part of what is remembered.
    const config = { compoundVariants: [{ extra: "yes", class: "uppercase" }] };
    const loose = variants("a", config as Parameters<typeof variants>[1]);
    const pick = (value: string) => JSON.parse(JSON.stringify({ extra: value })) as Parameters<typeof loose>[0];
    expect(loose(pick("yes"))).toBe("a uppercase");
    expect(loose(pick("no"))).toBe("a");
    expect(loose(pick("yes"))).toBe("a uppercase");
    expect(badge({ tone: "loud" })).toBe("inline-flex font-bold px-3 uppercase");
    expect(badge({ tone: "loud", class: "px-1" })).toBe("inline-flex font-bold uppercase px-1");
    expect(badge({ tone: "loud", class: "px-5" })).toBe("inline-flex font-bold uppercase px-5");
    expect(badge({ tone: "plain", class: ["px-6", { "px-7": true }] })).toBe("inline-flex px-7");
    expect(badge({ tone: "plain", class: ["px-6"] })).toBe("inline-flex px-6");
    for (let i = 0; i < 600; i += 1) expect(badge({ class: `w-${String(i)}` })).toBe(`inline-flex px-2 w-${String(i)}`);
    expect(badge({ tone: "loud", class: "px-1" })).toBe("inline-flex font-bold uppercase px-1");
  });
});
