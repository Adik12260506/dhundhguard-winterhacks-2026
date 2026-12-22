import { describe, expect, it } from "vitest";

import {
  FOGVISION_LIMITATIONS,
  analyzeFogImageData,
  validateCaptureDimensionsAndSize,
} from "../utils/fogVisionAnalysis";

function createImage(width: number, height: number, pixelFn: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = Math.max(0, Math.min(255, Math.round(pixelFn(x, y))));
      const idx = (y * width + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  return { width, height, data };
}

describe("fogVisionAnalysis", () => {
  it("validates capture dimensions and byte sizes", () => {
    expect(validateCaptureDimensionsAndSize(640, 480, 50_000).valid).toBe(true);
    expect(validateCaptureDimensionsAndSize(100, 80, 10_000).valid).toBe(false);
    expect(validateCaptureDimensionsAndSize(5000, 3000, 50_000).valid).toBe(false);
    expect(validateCaptureDimensionsAndSize(640, 480, 0).valid).toBe(false);
    expect(validateCaptureDimensionsAndSize(640, 480, 15 * 1024 * 1024).valid).toBe(false);
  });

  it("classifies a sharp high-contrast scene as low haze", () => {
    const img = createImage(320, 240, (x, y) => {
      const checker = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0);
      return checker ? 20 : 230;
    });

    const result = analyzeFogImageData(img);

    expect(result.status).toBe("analyzed");
    expect(result.hazeIndicator).not.toBeNull();
    expect(result.hazeIndicator!).toBeLessThan(25);
    expect(result.hazeClassification).toBe("low_haze");
    expect(result.imageQuality).toBe("good");
    expect(result.limitations).toEqual(FOGVISION_LIMITATIONS);
  });

  it("classifies a sharp low-contrast veiled scene as elevated/heavy haze", () => {
    // Narrow mid-bright gray veil (165..195) with alternating high-frequency texture
    // so sharpnessVariance passes blur guard while dynamic range & local contrast stay veiled.
    const img = createImage(320, 240, (x, y) => {
      const fine = (x + y) % 2 === 0 ? 182 : 172;
      const band = Math.floor(y / 16) % 2 === 0 ? 6 : -6;
      return fine + band;
    });

    const result = analyzeFogImageData(img);

    expect(result.status).toBe("analyzed");
    expect(result.hazeIndicator).not.toBeNull();
    expect(result.hazeIndicator!).toBeGreaterThanOrEqual(55);
    expect(["elevated_haze", "heavy_haze"]).toContain(result.hazeClassification);
    expect(result.limitations.some((l) => l.includes("NOT a scientifically validated"))).toBe(true);
    expect(result.limitations.some((l) => l.includes("cannot determine actual road visibility"))).toBe(
      true,
    );
  });

  it("returns inconclusive for dark low-light images", () => {
    const img = createImage(200, 150, (x, y) => ((x + y) % 2 === 0 ? 10 : 25));

    const result = analyzeFogImageData(img);

    expect(result.status).toBe("inconclusive");
    expect(result.hazeIndicator).toBeNull();
    expect(result.inconclusiveReason?.toLowerCase()).toContain("dark");
  });

  it("returns inconclusive for heavily overexposed frames", () => {
    const img = createImage(200, 150, () => 248);

    const result = analyzeFogImageData(img);

    expect(result.status).toBe("inconclusive");
    expect(result.hazeIndicator).toBeNull();
    expect(result.inconclusiveReason?.toLowerCase()).toContain("overexposed");
  });

  it("returns inconclusive for blurry smooth low-sharpness frames", () => {
    const img = createImage(200, 150, (x, y) => 90 + (x / 200) * 60 + (y / 150) * 20);

    const result = analyzeFogImageData(img);

    expect(result.status).toBe("inconclusive");
    expect(result.hazeIndicator).toBeNull();
    expect(result.inconclusiveReason?.toLowerCase()).toContain("blurry");
  });

  it("returns inconclusive for tiny invalid image dimensions", () => {
    const img = createImage(64, 48, () => 128);

    const result = analyzeFogImageData(img);

    expect(result.status).toBe("inconclusive");
    expect(result.hazeIndicator).toBeNull();
    expect(result.inconclusiveReason).toContain("64x48");
  });
});
