import { describe, expect, it } from 'vitest';
import stylesheet from './index.css?raw';

type Tokens = Record<string, string>;

type Pair = readonly [foreground: string, background: string, minimum: number];

const TEXT = 4.5;
const CONTROL = 3;

const TONES = ['success', 'warning', 'danger', 'info'];

const DOTS = [...TONES, 'neutral'].map(tone => `${tone}-dot`);

const PAIRS: Pair[] = [
  ['foreground', 'background', TEXT],
  ['foreground', 'muted', TEXT],
  ['card-foreground', 'card', TEXT],
  ['popover-foreground', 'popover', TEXT],
  ['secondary-foreground', 'secondary', TEXT],
  ['accent-foreground', 'accent', TEXT],
  ['muted-foreground', 'background', TEXT],
  ['muted-foreground', 'card', TEXT],
  ['muted-foreground', 'muted', TEXT],
  ['primary-foreground', 'primary', TEXT],
  ['destructive-foreground', 'destructive', TEXT],
  ['link', 'background', TEXT],
  ['link', 'card', TEXT],
  ['link', 'muted', TEXT],
  ...TONES.flatMap(tone => [
    [tone, 'background', TEXT] as const,
    [tone, 'card', TEXT] as const,
    [tone, `${tone}-subtle`, TEXT] as const,
    ['foreground', `${tone}-subtle`, TEXT] as const,
    [tone, 'muted', CONTROL] as const,
  ]),
  ['danger', 'warning-subtle', TEXT],
  ...DOTS.flatMap(dot => [
    [dot, 'background', CONTROL] as const,
    [dot, 'card', CONTROL] as const,
    [dot, 'muted', CONTROL] as const,
  ]),
  ['primary', 'background', CONTROL],
  ['primary', 'card', CONTROL],
  ['ring', 'background', CONTROL],
  ['ring', 'card', CONTROL],
  ['control', 'background', CONTROL],
  ['control', 'card', CONTROL],
];

function declarations(selector: string): Tokens {
  const escaped = selector.replace(/[.]/g, '\\.');
  const block = stylesheet.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!block) {
    throw new Error(`index.css has no ${selector} block`);
  }
  return Object.fromEntries(
    [...block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value.trim(),
    ])
  );
}

const THEMES: Record<string, Tokens> = {
  light: declarations(':root'),
  dark: { ...declarations(':root'), ...declarations('.dark') },
};

function rgb(hsl: string): [number, number, number] {
  const [hue, saturation, lightness] = hsl
    .split(/\s+/)
    .map(part => parseFloat(part));
  const s = saturation / 100;
  const l = lightness / 100;
  const chroma = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return l - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function luminance(hsl: string): number {
  const [r, g, b] = rgb(hsl).map(value =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort(
    (a, b) => b - a
  );
  return (lighter + 0.05) / (darker + 0.05);
}

describe.each(Object.entries(THEMES))('the %s theme', (_, tokens) => {
  it.each(PAIRS)(
    'keeps %s on %s at %s:1 or more',
    (foreground, background, minimum) => {
      expect(tokens[foreground]).toBeDefined();
      expect(tokens[background]).toBeDefined();
      expect(
        contrast(tokens[foreground], tokens[background])
      ).toBeGreaterThanOrEqual(minimum);
    }
  );

  it('draws the focus ring in the primary colour', () => {
    expect(tokens.ring).toBe(tokens.primary);
  });
});

describe('contrast', () => {
  it('matches the WCAG ratios of known colours', () => {
    expect(contrast('0 0% 100%', '0 0% 0%')).toBeCloseTo(21, 5);
    expect(contrast('0 0% 100%', '0 0% 100%')).toBeCloseTo(1, 5);
    expect(contrast('0 0% 100%', '210 100% 50%')).toBeCloseTo(3.81, 2);
  });
});
