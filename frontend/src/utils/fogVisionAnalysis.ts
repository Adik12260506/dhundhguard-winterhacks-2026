/**
 * Local, explainable in-browser visual haze analysis for FOGVISION.
 *
 * IMPORTANT:
 * - Runs strictly client-side on HTML canvas ImageData. No images leave the browser.
 * - Produces a heuristic visual haze indicator — NOT a scientifically validated fog detector.
 * - A single image CANNOT determine actual road visibility in metres.
 */

export type HazeClassification = "low_haze" | "moderate_haze" | "elevated_haze" | "heavy_haze";
export type ImageQualityRating = "good" | "fair" | "poor";
export type AnalysisConfidenceLevel = "high" | "moderate" | "low";

export interface FogVisionMetrics {
  width: number;
  height: number;
  meanBrightness: number; // 0..255
  brightnessStdDev: number;
  p05Intensity: number; // 0..255 (raised dark floor suggests atmospheric veil)
  p95Intensity: number; // 0..255
  dynamicRange: number; // p95 - p05
  localContrast: number; // mean 8x8 block std dev
  edgeStrength: number; // mean Sobel magnitude
  sharpnessVariance: number; // discrete Laplacian variance (blur detection)
  darkPixelRatio: number; // fraction <= 30
  brightPixelRatio: number; // fraction >= 235
  midBrightVeilRatio: number; // fraction in [140..230]
  contrastDegradationScore: number; // 0..100 heuristic
}

export interface FogVisionAnalysisResult {
  status: "analyzed" | "inconclusive";
  analyzedAt: string;
  hazeIndicator: number | null; // 0..100 heuristic; null when inconclusive
  hazeClassification: HazeClassification | null;
  imageQuality: ImageQualityRating;
  analysisConfidence: number; // 0..100
  confidenceLevel: AnalysisConfidenceLevel;
  inconclusiveReason: string | null;
  metrics: FogVisionMetrics;
  detectedCharacteristics: string[];
  limitations: string[];
}

export const FOGVISION_LIMITATIONS: string[] = [
  "This heuristic visual haze indicator is NOT a scientifically validated fog detector.",
  "A single camera image cannot determine actual road visibility in metres.",
  "Lighting, dirty windshields, lens glare, tinted glass, rain droplets, and night headlights can skew results.",
  "Images are processed locally in your browser and are never uploaded or saved by default.",
];

export const MIN_CAPTURE_WIDTH = 160;
export const MIN_CAPTURE_HEIGHT = 120;
export const MAX_CAPTURE_WIDTH = 4096;
export const MAX_CAPTURE_HEIGHT = 4096;
export const MAX_CAPTURE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ANALYSIS_THRESHOLDS = {
  tooDarkMean: 40,
  tooDarkRatio: 0.7,
  overexposedMean: 235,
  overexposedRatio: 0.75,
  blurLaplacianVariance: 35,
  lowLightWarnMean: 65,
  highBrightnessWarnMean: 215,
} as const;

export interface RawImageLike {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface CaptureValidationResult {
  valid: boolean;
  error?: string;
}

export function validateCaptureDimensionsAndSize(
  width: number,
  height: number,
  byteSize: number,
): CaptureValidationResult {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { valid: false, error: "Captured image has invalid dimensions." };
  }
  if (width < MIN_CAPTURE_WIDTH || height < MIN_CAPTURE_HEIGHT) {
    return {
      valid: false,
      error: `Captured image is too small (${width}x${height}). Minimum is ${MIN_CAPTURE_WIDTH}x${MIN_CAPTURE_HEIGHT}.`,
    };
  }
  if (width > MAX_CAPTURE_WIDTH || height > MAX_CAPTURE_HEIGHT) {
    return {
      valid: false,
      error: `Captured image exceeds maximum allowed dimensions (${MAX_CAPTURE_WIDTH}x${MAX_CAPTURE_HEIGHT}).`,
    };
  }
  if (byteSize <= 0) {
    return { valid: false, error: "Captured image appears to be empty." };
  }
  if (byteSize > MAX_CAPTURE_BYTES) {
    return {
      valid: false,
      error: `Captured image is too large (${(byteSize / (1024 * 1024)).toFixed(1)} MB). Maximum is 10 MB.`,
    };
  }
  return { valid: true };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function computePercentile(histogram: Uint32Array, total: number, percentile: number): number {
  const target = total * percentile;
  let cumulative = 0;
  for (let i = 0; i < 256; i++) {
    cumulative += histogram[i];
    if (cumulative >= target) {
      return i;
    }
  }
  return 255;
}

function classifyHaze(score: number): HazeClassification {
  if (score >= 72) return "heavy_haze";
  if (score >= 48) return "elevated_haze";
  if (score >= 25) return "moderate_haze";
  return "low_haze";
}

function classifyConfidence(score: number): AnalysisConfidenceLevel {
  if (score >= 75) return "high";
  if (score >= 50) return "moderate";
  return "low";
}

export function labelForHazeClassification(cls: HazeClassification | null): string {
  switch (cls) {
    case "heavy_haze":
      return "Heavy Visual Haze Indicator";
    case "elevated_haze":
      return "Elevated Visual Haze Indicator";
    case "moderate_haze":
      return "Moderate Visual Haze Indicator";
    case "low_haze":
      return "Low Visual Haze Indicator";
    default:
      return "Inconclusive";
  }
}

export function analyzeFogImageData(image: RawImageLike): FogVisionAnalysisResult {
  const nowIso = new Date().toISOString();
  const { width, height, data } = image;
  const pixelCount = width * height;

  if (
    width < MIN_CAPTURE_WIDTH ||
    height < MIN_CAPTURE_HEIGHT ||
    data.length < pixelCount * 4
  ) {
    return {
      status: "inconclusive",
      analyzedAt: nowIso,
      hazeIndicator: null,
      hazeClassification: null,
      imageQuality: "poor",
      analysisConfidence: 10,
      confidenceLevel: "low",
      inconclusiveReason: `Image dimensions (${width}x${height}) are too small or invalid for analysis.`,
      metrics: {
        width,
        height,
        meanBrightness: 0,
        brightnessStdDev: 0,
        p05Intensity: 0,
        p95Intensity: 0,
        dynamicRange: 0,
        localContrast: 0,
        edgeStrength: 0,
        sharpnessVariance: 0,
        darkPixelRatio: 0,
        brightPixelRatio: 0,
        midBrightVeilRatio: 0,
        contrastDegradationScore: 0,
      },
      detectedCharacteristics: ["Insufficient resolution to extract visual statistics."],
      limitations: FOGVISION_LIMITATIONS,
    };
  }

  // 1. Grayscale conversion & histogram
  const gray = new Float32Array(pixelCount);
  const histogram = new Uint32Array(256);
  let sum = 0;
  let darkCount = 0;
  let brightCount = 0;
  let veilCount = 0;

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    gray[i] = lum;
    sum += lum;
    const bucket = clamp(Math.round(lum), 0, 255);
    histogram[bucket]++;
    if (lum <= 30) darkCount++;
    if (lum >= 235) brightCount++;
    if (lum >= 140 && lum <= 230) veilCount++;
  }

  const meanBrightness = sum / pixelCount;
  let varianceSum = 0;
  for (let i = 0; i < pixelCount; i++) {
    const d = gray[i] - meanBrightness;
    varianceSum += d * d;
  }
  const brightnessStdDev = Math.sqrt(varianceSum / pixelCount);
  const p05Intensity = computePercentile(histogram, pixelCount, 0.05);
  const p95Intensity = computePercentile(histogram, pixelCount, 0.95);
  const dynamicRange = p95Intensity - p05Intensity;
  const darkPixelRatio = darkCount / pixelCount;
  const brightPixelRatio = brightCount / pixelCount;
  const midBrightVeilRatio = veilCount / pixelCount;

  // 2. Local contrast across non-overlapping 16x16 blocks
  const blockSize = 16;
  const blockPixels = blockSize * blockSize;
  let blockStdSum = 0;
  let blockCount = 0;
  for (let by = 0; by + blockSize <= height; by += blockSize) {
    for (let bx = 0; bx + blockSize <= width; bx += blockSize) {
      let bSum = 0;
      for (let y = 0; y < blockSize; y++) {
        const row = (by + y) * width + bx;
        for (let x = 0; x < blockSize; x++) {
          bSum += gray[row + x];
        }
      }
      const bMean = bSum / blockPixels;
      let bVar = 0;
      for (let y = 0; y < blockSize; y++) {
        const row = (by + y) * width + bx;
        for (let x = 0; x < blockSize; x++) {
          const diff = gray[row + x] - bMean;
          bVar += diff * diff;
        }
      }
      blockStdSum += Math.sqrt(bVar / blockPixels);
      blockCount++;
    }
  }
  const localContrast = blockCount > 0 ? blockStdSum / blockCount : 0;

  // 3. Edge strength (Sobel magnitude) and sharpness (Laplacian variance)
  let sobelSum = 0;
  let lapSum = 0;
  let lapSqSum = 0;
  let interiorCount = 0;

  for (let y = 1; y < height - 1; y++) {
    const rowAbove = (y - 1) * width;
    const rowCurr = y * width;
    const rowBelow = (y + 1) * width;
    for (let x = 1; x < width - 1; x++) {
      const nw = gray[rowAbove + x - 1];
      const n = gray[rowAbove + x];
      const ne = gray[rowAbove + x + 1];
      const w = gray[rowCurr + x - 1];
      const c = gray[rowCurr + x];
      const e = gray[rowCurr + x + 1];
      const sw = gray[rowBelow + x - 1];
      const s = gray[rowBelow + x];
      const se = gray[rowBelow + x + 1];

      const gx = -nw + ne - 2 * w + 2 * e - sw + se;
      const gy = -nw - 2 * n - ne + sw + 2 * s + se;
      sobelSum += Math.abs(gx) + Math.abs(gy);

      const lap = 4 * c - n - s - e - w;
      lapSum += lap;
      lapSqSum += lap * lap;
      interiorCount++;
    }
  }

  const edgeStrength = interiorCount > 0 ? sobelSum / interiorCount : 0;
  const lapMean = interiorCount > 0 ? lapSum / interiorCount : 0;
  const sharpnessVariance =
    interiorCount > 0 ? Math.max(0, lapSqSum / interiorCount - lapMean * lapMean) : 0;

  // 4. Contrast degradation heuristic (0 = crisp high contrast, 100 = strongly degraded/veiled)
  const rangeLoss = clamp(((180 - dynamicRange) / 140) * 100, 0, 100);
  const localContrastLoss = clamp(((40 - localContrast) / 34) * 100, 0, 100);
  const edgeLoss = clamp(((120 - edgeStrength) / 100) * 100, 0, 100);
  const raisedDarkFloor = clamp(((p05Intensity - 25) / 110) * 100, 0, 100);
  const contrastDegradationScore = round1(
    0.3 * rangeLoss + 0.3 * localContrastLoss + 0.2 * edgeLoss + 0.2 * raisedDarkFloor,
  );

  const metrics: FogVisionMetrics = {
    width,
    height,
    meanBrightness: round1(meanBrightness),
    brightnessStdDev: round1(brightnessStdDev),
    p05Intensity,
    p95Intensity,
    dynamicRange,
    localContrast: round1(localContrast),
    edgeStrength: round1(edgeStrength),
    sharpnessVariance: round1(sharpnessVariance),
    darkPixelRatio: round1(darkPixelRatio * 100) / 100,
    brightPixelRatio: round1(brightPixelRatio * 100) / 100,
    midBrightVeilRatio: round1(midBrightVeilRatio * 100) / 100,
    contrastDegradationScore,
  };

  const characteristics: string[] = [];
  if (meanBrightness < ANALYSIS_THRESHOLDS.tooDarkMean || darkPixelRatio > ANALYSIS_THRESHOLDS.tooDarkRatio) {
    return {
      status: "inconclusive",
      analyzedAt: nowIso,
      hazeIndicator: null,
      hazeClassification: null,
      imageQuality: "poor",
      analysisConfidence: 15,
      confidenceLevel: "low",
      inconclusiveReason:
        "Image is too dark (low-light/night frame). Heuristic haze analysis requires adequate ambient daylight.",
      metrics,
      detectedCharacteristics: [
        `Low mean brightness (${metrics.meanBrightness}/255).`,
        `${Math.round(darkPixelRatio * 100)}% of pixels are near-black.`,
      ],
      limitations: FOGVISION_LIMITATIONS,
    };
  }

  if (
    meanBrightness > ANALYSIS_THRESHOLDS.overexposedMean ||
    brightPixelRatio > ANALYSIS_THRESHOLDS.overexposedRatio
  ) {
    return {
      status: "inconclusive",
      analyzedAt: nowIso,
      hazeIndicator: null,
      hazeClassification: null,
      imageQuality: "poor",
      analysisConfidence: 18,
      confidenceLevel: "low",
      inconclusiveReason:
        "Image is heavily overexposed or washed out by glare. Retake pointing away from direct sun or bright reflections.",
      metrics,
      detectedCharacteristics: [
        `High mean brightness (${metrics.meanBrightness}/255).`,
        `${Math.round(brightPixelRatio * 100)}% of pixels are saturated white/glare.`,
      ],
      limitations: FOGVISION_LIMITATIONS,
    };
  }

  if (sharpnessVariance < ANALYSIS_THRESHOLDS.blurLaplacianVariance) {
    return {
      status: "inconclusive",
      analyzedAt: nowIso,
      hazeIndicator: null,
      hazeClassification: null,
      imageQuality: "poor",
      analysisConfidence: 20,
      confidenceLevel: "low",
      inconclusiveReason:
        "Image appears blurry, out of focus, or heavily obscured by a smooth flat surface. Blur cannot be reliably separated from fog.",
      metrics,
      detectedCharacteristics: [
        `Very low sharpness variance (${metrics.sharpnessVariance}).`,
        `Weak edge gradient strength (${metrics.edgeStrength}).`,
      ],
      limitations: FOGVISION_LIMITATIONS,
    };
  }

  // 5. Heuristic visual haze indicator (0..100)
  const veilBoost = midBrightVeilRatio >= 0.45 ? 12 : midBrightVeilRatio >= 0.3 ? 6 : 0;
  const hazeIndicator = round1(clamp(contrastDegradationScore + veilBoost, 0, 100));
  const hazeClassification = classifyHaze(hazeIndicator);

  // Build explainable characteristics directly tied to metrics.
  if (dynamicRange < 100) {
    characteristics.push(`Compressed intensity dynamic range (${dynamicRange}/255).`);
  } else {
    characteristics.push(`Healthy intensity dynamic range (${dynamicRange}/255).`);
  }

  if (p05Intensity >= 75) {
    characteristics.push(
      `Elevated dark floor (p05=${p05Intensity}/255), consistent with an atmospheric veil or glare.`,
    );
  }

  if (localContrast < 18) {
    characteristics.push(`Low local contrast (${metrics.localContrast}) across 16×16 image blocks.`);
  } else if (localContrast >= 28) {
    characteristics.push(`Strong local contrast (${metrics.localContrast}) across scene textures.`);
  }

  if (edgeStrength < 55) {
    characteristics.push(`Attenuated edge strength (${metrics.edgeStrength}).`);
  } else {
    characteristics.push(`Clear structural edge strength (${metrics.edgeStrength}).`);
  }

  if (midBrightVeilRatio >= 0.45) {
    characteristics.push(
      `${Math.round(midBrightVeilRatio * 100)}% of pixels cluster in the mid-bright gray veil band.`,
    );
  }

  // 6. Image quality & analysis confidence (independent of haze severity)
  let confidence = 85;
  let quality: ImageQualityRating = "good";

  if (
    meanBrightness < ANALYSIS_THRESHOLDS.lowLightWarnMean ||
    meanBrightness > ANALYSIS_THRESHOLDS.highBrightnessWarnMean
  ) {
    confidence -= 18;
    quality = "fair";
    characteristics.push("Borderline ambient lighting lowers analysis reliability.");
  }

  if (sharpnessVariance < 120) {
    confidence -= 15;
    quality = quality === "good" ? "fair" : quality;
  }

  if (width < 240 || height < 180) {
    confidence -= 12;
    quality = "fair";
  }

  if (confidence < 50) {
    quality = "poor";
  }

  confidence = round1(clamp(confidence, 25, 92));

  return {
    status: "analyzed",
    analyzedAt: nowIso,
    hazeIndicator,
    hazeClassification,
    imageQuality: quality,
    analysisConfidence: confidence,
    confidenceLevel: classifyConfidence(confidence),
    inconclusiveReason: null,
    metrics,
    detectedCharacteristics: characteristics,
    limitations: FOGVISION_LIMITATIONS,
  };
}

/**
 * Downscale a captured HTMLCanvasElement to a bounded analysis canvas and evaluate pixels locally.
 */
export function analyzeCanvasElement(
  sourceCanvas: HTMLCanvasElement,
  maxDimension = 256,
): FogVisionAnalysisResult {
  const { width, height } = sourceCanvas;
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = targetWidth;
  workCanvas.height = targetHeight;
  const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Unable to initialize 2D canvas context for local image analysis.");
  }

  ctx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);
  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  return analyzeFogImageData(imageData);
}
