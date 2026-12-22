import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FogVisionPanel } from "../components/FogVisionPanel";

function createFakeStream() {
  const stopSpy = vi.fn();
  const track = { stop: stopSpy, kind: "video" } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stopSpy };
}

function makeSharpFoggyPixels(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = (x + y) % 2 === 0 ? 185 : 172;
      const idx = (y * width + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe("FogVisionPanel", () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalIsSecureContext = window.isSecureContext;

  beforeEach(() => {
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: true,
    });
    vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(320);
    vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(240);
    vi.spyOn(HTMLVideoElement.prototype, "play").mockResolvedValue(undefined);

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      return {
        drawImage: vi.fn(),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          width: w,
          height: h,
          data: makeSharpFoggyPixels(w, h),
        }),
      } as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64," + "A".repeat(2048),
    );
  });

  afterEach(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices,
    });
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: originalIsSecureContext,
    });
    vi.restoreAllMocks();
  });

  it("never accesses camera until Open FogVision is clicked, then captures, stops tracks, analyzes, and retakes", async () => {
    const user = userEvent.setup();
    const first = createFakeStream();
    const second = createFakeStream();
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(first.stream)
      .mockResolvedValueOnce(second.stream);

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: "videoinput", deviceId: "cam-1" },
          { kind: "videoinput", deviceId: "cam-2" },
        ]),
      },
    });

    render(<FogVisionPanel weatherVisibilityM={8000} weatherObservationTime="2026-12-22T05:00:00Z" />);

    expect(getUserMedia).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /open fogvision/i }));
    expect(await screen.findByTestId("fogvision-video")).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: false,
        video: expect.objectContaining({
          facingMode: { ideal: "environment" },
        }),
      }),
    );

    // Capture stops the active live camera stream immediately.
    await user.click(screen.getByRole("button", { name: /capture frame/i }));
    expect(await screen.findByAltText(/captured road preview/i)).toBeInTheDocument();
    expect(first.stopSpy).toHaveBeenCalledTimes(1);

    // Local analysis runs and displays separate comparison against weather visibility.
    await user.click(screen.getByRole("button", { name: /analyse image/i }));
    expect(await screen.findByText(/weather vs\. camera comparison/i)).toBeInTheDocument();
    expect(screen.getByText("8.0 km")).toBeInTheDocument();
    expect(screen.getByText(/not a scientifically validated fog detector/i)).toBeInTheDocument();
    expect(screen.getByText(/cannot determine actual road visibility in metres/i)).toBeInTheDocument();

    // Retake reopens camera stream cleanly.
    await user.click(screen.getByRole("button", { name: /retake/i }));
    expect(await screen.findByTestId("fogvision-video")).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("handles permission denied error clearly", async () => {
    const user = userEvent.setup();
    const deniedErr = new DOMException("Permission denied", "NotAllowedError");
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn().mockRejectedValueOnce(deniedErr) },
    });

    render(<FogVisionPanel weatherVisibilityM={null} />);
    await user.click(screen.getByRole("button", { name: /open fogvision/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/permission was denied/i);
  });

  it("handles no camera available and stream failure errors", async () => {
    const user = userEvent.setup();
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("Missing device", "NotFoundError"))
      .mockRejectedValueOnce(new DOMException("Device busy", "NotReadableError"));

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });

    render(<FogVisionPanel weatherVisibilityM={null} />);
    await user.click(screen.getByRole("button", { name: /open fogvision/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no camera device was found/i);

    await user.click(screen.getByRole("button", { name: /open fogvision/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/already in use/i);
  });

  it("stops all active camera tracks on close and on unmount", async () => {
    const user = userEvent.setup();
    const streamA = createFakeStream();
    const streamB = createFakeStream();
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(streamA.stream)
      .mockResolvedValueOnce(streamB.stream);

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });

    const { unmount } = render(<FogVisionPanel weatherVisibilityM={null} />);

    // Close stops tracks
    await user.click(screen.getByRole("button", { name: /open fogvision/i }));
    await screen.findByTestId("fogvision-video");
    await user.click(screen.getByRole("button", { name: /close fogvision/i }));
    expect(streamA.stopSpy).toHaveBeenCalledTimes(1);

    // Unmount stops tracks
    await user.click(screen.getByRole("button", { name: /open fogvision/i }));
    await screen.findByTestId("fogvision-video");
    unmount();
    await waitFor(() => expect(streamB.stopSpy).toHaveBeenCalledTimes(1));
  });
});
