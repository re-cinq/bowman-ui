import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Ratios are measured as docs/design-notes.md § Theming measures them: each token's declared
// fallback, Tailwind v4's oklch palette converted to sRGB and clipped to its gamut, and WCAG 2.2's
// relative luminance. A token whose fallback moves changes the ratio these tests read.
const stylesheet = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
const palette = readFileSync(resolve(process.cwd(), "node_modules/tailwindcss/theme.css"), "utf8");

const paletteColourOf = (token: string): string => {
  const declared = new RegExp(`^/\\* ${token}: var\\(--color-([a-z]+(?:-\\d+)?)\\) - `, "m").exec(
    stylesheet
  );

  if (declared === null) {
    throw new Error(`${token} declares no palette fallback in src/styles.css`);
  }

  return declared[1];
};

const linearRgbOf = (colour: string): number[] => {
  if (colour === "white") {
    return [1, 1, 1];
  }

  const value = new RegExp(
    `--color-${colour}:\\s*oklch\\(([\\d.]+)%\\s+([\\d.]+)\\s+([\\d.]+)\\)`
  ).exec(palette);

  if (value === null) {
    throw new Error(`Tailwind's theme declares no oklch --color-${colour}`);
  }

  const lightness = Number(value[1]) / 100;
  const chroma = Number(value[2]);
  const hue = (Number(value[3]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((channel) => Math.min(1, Math.max(0, channel)));
};

const luminanceOf = (token: string): number => {
  const [red, green, blue] = linearRgbOf(paletteColourOf(token));

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const ratioOf = (foreground: string, background: string): number => {
  const lighter = Math.max(luminanceOf(foreground), luminanceOf(background));
  const darker = Math.min(luminanceOf(foreground), luminanceOf(background));

  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
};

describe("contrast measured from the declared fallbacks", () => {
  it("success on success-soft measures 2.93:1 and danger on danger-soft 3.90:1, below the 4.5:1 text needs", () => {
    expect({
      success: ratioOf("--bowman-success", "--bowman-success-soft"),
      danger: ratioOf("--bowman-danger", "--bowman-danger-soft"),
    }).toEqual({ success: 2.93, danger: 3.9 });
  });

  it("success, danger and the accent each meet the 3:1 non-text minimum on SURFACE in both modes", () => {
    const onSurface = (token: string, mode: "light" | "dark") =>
      ratioOf(
        mode === "light" ? token : `${token}-dark`,
        mode === "light" ? "--bowman-surface" : "--bowman-surface-dark"
      );

    expect({
      success: [onSurface("--bowman-success", "light"), onSurface("--bowman-success", "dark")],
      danger: [onSurface("--bowman-danger", "light"), onSurface("--bowman-danger", "dark")],
      accent: [onSurface("--bowman-accent", "light"), onSurface("--bowman-accent", "dark")],
    }).toEqual({
      success: [3.22, 10.05],
      danger: [4.76, 6.17],
      accent: [5.26, 3.4],
    });
  });

  it("white text on the accent fill measures 5.26:1 and on its hover 6.82:1 in both modes, above 4.5:1", () => {
    expect({
      fill: [
        ratioOf("--bowman-text-on-accent", "--bowman-accent"),
        ratioOf("--bowman-text-on-accent", "--bowman-accent-dark"),
      ],
      hover: [
        ratioOf("--bowman-text-on-accent", "--bowman-accent-hover"),
        ratioOf("--bowman-text-on-accent", "--bowman-accent-hover-dark"),
      ],
    }).toEqual({ fill: [5.26, 5.26], hover: [6.82, 6.82] });
  });
});
