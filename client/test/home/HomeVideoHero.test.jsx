import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "../../src/Pages/Home/Home";
import { BOOK_CALL_PATH } from "../../src/constants/booking";
import { homeHeroVideo } from "../../src/constants/homeHeroVideo";

const motion = vi.hoisted(() => ({ reduced: false }));

vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useReducedMotion: () => motion.reduced };
});

const renderHome = async () => {
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );
  // Flush the autoplay play() promise.
  await act(async () => {});
};

const getHero = () => screen.getByRole("region", { name: /ai that works inside the systems/i });
const getVideo = () => getHero().querySelector("video");

describe("Home video hero", () => {
  let playSpy;
  let pauseSpy;

  beforeEach(() => {
    motion.reduced = false;
    playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function play() {
      Object.defineProperty(this, "paused", { configurable: true, value: false });
      return Promise.resolve();
    });
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function pause() {
      Object.defineProperty(this, "paused", { configurable: true, value: true });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses the verified Cloudinary film as a muted, looping, inline, autoplaying video", async () => {
    await renderHome();
    const video = getVideo();

    expect(homeHeroVideo.src).toBe(
      "https://res.cloudinary.com/dlsiabgiw/video/upload/v1795916284/devkofi/hero/devkofi-hero-final-60s.mp4",
    );
    expect(video).toHaveAttribute("src", homeHeroVideo.src);
    expect(video).toHaveAttribute("poster", homeHeroVideo.poster);
    expect(homeHeroVideo.poster).toMatch(/^https:\/\/res\.cloudinary\.com\//);
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute("loop");
    expect(video).toHaveAttribute("playsinline");
    expect(video).toHaveAttribute("autoplay");
    expect(video).toHaveAttribute("width", "1280");
    expect(video).toHaveAttribute("height", "720");
    expect(playSpy).toHaveBeenCalled();
  });

  it("removes the old portrait-led hero and hero points", async () => {
    await renderHome();
    const hero = getHero();

    expect(within(hero).queryByRole("img", { name: /kofi arhin/i })).not.toBeInTheDocument();
    expect(hero.querySelector(".site-hero-points")).toBeNull();
    expect(hero.querySelector(".site-portrait")).toBeNull();
  });

  it("keeps the semantic heading, summary and CTAs", async () => {
    await renderHome();
    const hero = getHero();

    expect(within(hero).getByRole("heading", { level: 1, name: /ai that works inside the systems you already run/i })).toBeInTheDocument();
    expect(within(hero).getByText(/i integrate ai into existing software/i)).toBeInTheDocument();
    expect(within(hero).getByRole("link", { name: /book/i })).toHaveAttribute("href", BOOK_CALL_PATH);
    expect(within(hero).getByRole("link", { name: /see the work/i })).toHaveAttribute("href", "/work");
  });

  it("provides a text equivalent of the silent film", async () => {
    await renderHome();
    const hero = getHero();
    const video = getVideo();

    const describedBy = video.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(hero.querySelector(`#${describedBy}`)).toHaveTextContent(/silent/i);
    homeHeroVideo.scenes.forEach((scene) => {
      expect(within(hero).getByText(scene)).toBeInTheDocument();
    });
  });

  it("lets the visitor pause and resume the film", async () => {
    const user = userEvent.setup();
    await renderHome();

    await user.click(screen.getByRole("button", { name: /pause film/i }));
    expect(pauseSpy).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /play film/i }));
    expect(screen.getByRole("button", { name: /pause film/i })).toBeInTheDocument();
  });

  it("shows a play control when autoplay is blocked", async () => {
    playSpy.mockImplementation(() => Promise.reject(new DOMException("blocked", "NotAllowedError")));
    await renderHome();

    expect(screen.getByRole("button", { name: /play film/i })).toBeInTheDocument();
  });

  it("does not autoplay when the visitor prefers reduced motion", async () => {
    motion.reduced = true;
    await renderHome();
    const video = getVideo();

    expect(video).not.toHaveAttribute("autoplay");
    expect(playSpy).not.toHaveBeenCalled();
    expect(video).toHaveAttribute("poster", homeHeroVideo.poster);
    expect(screen.getByRole("button", { name: /play film/i })).toBeInTheDocument();
  });

  it("falls back to a static panel with working CTAs when the film is unavailable", async () => {
    await renderHome();
    fireEvent.error(getVideo());
    const hero = getHero();

    expect(hero.querySelector("video")).toBeNull();
    expect(within(hero).getByText(/film couldn.t load/i)).toBeInTheDocument();
    expect(within(hero).queryByRole("button", { name: /(play|pause) film/i })).not.toBeInTheDocument();
    expect(within(hero).getByRole("link", { name: /see the work/i })).toHaveAttribute("href", "/work");
  });
});
