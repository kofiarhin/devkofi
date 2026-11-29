import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "../../src/Pages/Home/Home";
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

describe("Home full-bleed video hero", () => {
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
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute("loop");
    expect(video).toHaveAttribute("playsinline");
    expect(video).toHaveAttribute("autoplay");
    expect(video).toHaveClass("home-hero__video");
    expect(playSpy).toHaveBeenCalled();
  });

  it("contains only the film: no visible heading, copy, CTAs, captions or panels", async () => {
    await renderHome();
    const hero = getHero();

    expect(within(hero).queryAllByRole("link")).toHaveLength(0);
    expect(hero.querySelector("figure, figcaption, details, .site-eyebrow, .site-actions, .home-film")).toBeNull();
    // Every text node in the hero sits inside a visually hidden element.
    const walker = document.createTreeWalker(hero, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim()) continue;
      expect(node.parentElement.closest(".site-visually-hidden")).not.toBeNull();
    }
  });

  it("keeps one visually hidden h1 that names the hero", async () => {
    await renderHome();
    const heading = within(getHero()).getByRole("heading", { level: 1 });

    expect(heading).toHaveTextContent("AI that works inside the systems you already run.");
    expect(heading).toHaveClass("site-visually-hidden");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("provides an accessible name and a text equivalent of the silent film", async () => {
    await renderHome();
    const hero = getHero();
    const video = getVideo();

    expect(video).toHaveAttribute("aria-label", homeHeroVideo.label);
    const summary = hero.querySelector(`#${video.getAttribute("aria-describedby")}`);
    expect(summary).toHaveTextContent(/silent/i);
    expect(summary.closest(".site-visually-hidden")).not.toBeNull();
    homeHeroVideo.scenes.forEach((scene) => {
      expect(within(hero).getByText(scene)).toBeInTheDocument();
    });
  });

  it("keeps an icon-only pause/play control for the autoplaying film", async () => {
    const user = userEvent.setup();
    await renderHome();

    const pause = screen.getByRole("button", { name: /pause film/i });
    expect(pause).toHaveClass("home-hero__toggle");
    expect(pause.textContent.trim()).toBe("");

    await user.click(pause);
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

  it("falls back to the still end-card image when the film is unavailable", async () => {
    await renderHome();
    fireEvent.error(getVideo());
    const hero = getHero();

    expect(hero.querySelector("video")).toBeNull();
    const still = within(hero).getByRole("img", { name: homeHeroVideo.label });
    expect(still).toHaveAttribute("src", homeHeroVideo.poster);
    expect(still).toHaveClass("home-hero__video");
    expect(within(hero).queryByRole("button")).not.toBeInTheDocument();
  });
});
