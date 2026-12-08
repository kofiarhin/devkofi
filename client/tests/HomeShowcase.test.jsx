import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Home from "../src/Pages/Home/Home";
import AiIntegration from "../src/Pages/AiIntegration/AiIntegration";
import Mentorship from "../src/Pages/Mentorship/Mentorship";
import Work from "../src/Pages/Work/Work";
import About from "../src/Pages/About/About";
import useProjects from "../src/hooks/useProjects";

vi.mock("../src/hooks/useProjects", () => ({ default: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderPage = (Page) => {
  vi.mocked(useProjects).mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
  return render(<MemoryRouter><Page /></MemoryRouter>);
};

const sectionByHeading = (name) => screen.getByRole("heading", { level: 2, name }).closest("section");

const siteStyles = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/components/Site/site.styles.scss"),
  "utf-8",
);

// Returns the brace-delimited body that follows `selector` in `source`.
const blockAfter = (source, selector) => {
  const start = source.indexOf(`${selector} {`);
  if (start === -1) return "";
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}" && (depth -= 1) === 0) return source.slice(source.indexOf("{", start) + 1, i);
  }
  return "";
};

describe("public page decorative borders", () => {
  it("uses spacing and surfaces instead of visible section and card outlines", () => {
    const readStyles = (relativePath) => fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), relativePath), "utf-8");
    const visibleBorder = /border(?:-block|-top|-bottom|-left|-right)?:\s*[1-9]\d*px\s+solid/;
    expect(blockAfter(siteStyles, ".site-card")).not.toMatch(visibleBorder);
    expect(blockAfter(siteStyles, ".site-final-cta")).not.toMatch(visibleBorder);
    expect(blockAfter(siteStyles, ".site-faq")).not.toMatch(visibleBorder);
    expect(readStyles("../src/Pages/Mentorship/mentorship.styles.scss")).not.toMatch(visibleBorder);
    expect(readStyles("../src/Pages/About/about.styles.scss")).not.toMatch(visibleBorder);
  });
});

describe("Home", () => {
  it("leads with a visually hidden positioning heading and no hero CTAs", () => {
    renderPage(Home);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("AI that works inside the systems you already run.");
    expect(heading).toHaveClass("site-visually-hidden");
    expect(screen.queryByRole("link", { name: "See the work" })).not.toBeInTheDocument();
  });

  it("leads with the Cloudinary hero film instead of the old portrait", () => {
    renderPage(Home);
    expect(screen.queryByAltText("Kofi Arhin, AI engineer and founder of DevKofi")).not.toBeInTheDocument();
    const film = screen.getByLabelText("DevKofi autonomous AI factory film");
    expect(film.tagName).toBe("VIDEO");
    expect(film.getAttribute("src")).toMatch(/^https:\/\/res\.cloudinary\.com\/dlsiabgiw\/video\/upload\/.+\.mp4$/);
  });

  it("fills the viewport below the nav with an uncropped, unstretched film and no frame chrome", () => {
    const hero = blockAfter(siteStyles, ".home-hero");
    expect(hero).not.toBe("");
    expect(hero).toMatch(/width:\s*100%/);
    expect(hero).toMatch(/height:\s*calc\(100svh - 73px\)/);
    expect(blockAfter(hero, "@media (max-width: 1020px)")).toMatch(/height:\s*calc\(100svh - 65px\)/);
    expect(hero).toMatch(/padding:\s*0/);
    expect(hero).not.toContain("100vw");
    const video = blockAfter(hero, "&__video");
    const frame = hero.replace(blockAfter(hero, "&__toggle"), "");
    expect(frame).not.toMatch(/border-radius|border:\s*1px/);
    expect(video).not.toMatch(/border|padding|radius/);
    expect(video).toMatch(/width:\s*100%/);
    expect(video).toMatch(/height:\s*100%/);
    expect(video).toMatch(/object-fit:\s*contain/);
    expect(siteStyles).not.toContain(".home-film");
  });

  it("follows the approved section order", () => {
    renderPage(Home);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual([
      "Building AI that works in the real world.",
      "See what an integration does.",
      "Built for businesses first. Mentorship for developers.",
      "Real systems, built and shipped.",
      "Three steps from first call to real progress.",
      "Questions people ask first.",
      "Let's talk about what you want to build.",
    ]);
  });

  it("introduces the engineer immediately after the film", () => {
    renderPage(Home);
    const intro = sectionByHeading("Building AI that works in the real world.");
    expect(intro.previousElementSibling).toContainElement(screen.getByLabelText("DevKofi autonomous AI factory film"));
    expect(intro.nextElementSibling).toBe(sectionByHeading("See what an integration does."));
    expect(within(intro).getByRole("img", { name: "Kofi Arhin" })).toHaveAttribute("src", expect.stringContaining("ssklwevepeqd9j4abvgl.jpg"));
    expect(within(intro).getByRole("link", { name: "More about me" })).toHaveAttribute("href", "/about");
  });

  it("shows four engineer capabilities and a primary About action", () => {
    renderPage(Home);
    const intro = sectionByHeading("Building AI that works in the real world.");
    expect(within(intro).getByRole("list", { name: "Areas of expertise" })).toBeInTheDocument();
    expect(within(intro).getAllByRole("listitem")).toHaveLength(4);
    expect(within(intro).getByRole("link", { name: "More about me" })).toHaveClass("site-button--primary");
  });

  it("features AI integration first, then the two mentorship services", () => {
    renderPage(Home);
    const services = within(sectionByHeading("Built for businesses first. Mentorship for developers.")).getAllByRole("article");
    expect(services.map((card) => within(card).getByRole("heading", { level: 3 }).textContent)).toEqual([
      "AI integration into existing systems",
      "AI engineering mentorship",
      "MERN stack mentorship",
    ]);
    expect(services[0]).toHaveClass("site-service--featured");
  });

  it("teases the three case studies with links into Work", () => {
    renderPage(Home);
    const teasers = within(sectionByHeading("Real systems, built and shipped.")).getAllByRole("article");
    expect(teasers.map((card) => within(card).getByRole("heading", { level: 3 }).textContent)).toEqual(["Hibachi", "Brain", "EscoWear"]);
    expect(within(teasers[2]).getByRole("link", { name: "Read the case study" })).toHaveAttribute("href", "/work#escowear");
  });

  it("runs the AI demo as a local simulation and lets visitors switch examples", () => {
    vi.useFakeTimers();
    renderPage(Home);
    const demo = sectionByHeading("See what an integration does.");
    expect(within(demo).getByText(/no real data and no ai calls/i)).toBeInTheDocument();
    expect(within(demo).getByRole("button", { name: "Support inbox" })).toHaveAttribute("aria-pressed", "true");

    act(() => within(demo).getByRole("button", { name: "Ask your docs" }).click());
    expect(within(demo).getByRole("button", { name: "Ask your docs" })).toHaveAttribute("aria-pressed", "true");

    act(() => vi.advanceTimersByTime(20000));
    expect(within(demo).getByText("Answer delivered with source links. Nothing in your systems was changed.", { selector: "span" }))
      .toBeInTheDocument();

    act(() => within(demo).getByRole("button", { name: "Pause demo animation" }).click());
    expect(within(demo).getByRole("button", { name: "Play demo animation" })).toBeInTheDocument();
  });
});

describe("public pages", () => {
  it.each([
    ["Home", Home],
    ["AI Integration", AiIntegration],
    ["Mentorship", Mentorship],
    ["Work", Work],
    ["About", About],
  ])("%s ends with a call to action for the free intro call and shows no prices", (_name, Page) => {
    const { container } = renderPage(Page);
    const sections = container.querySelectorAll("main > section");
    const lastSection = sections[sections.length - 1];
    expect(within(lastSection).getByRole("link", { name: "Book a free intro call" })).toHaveAttribute("href", "/book-a-call");
    expect(container.textContent).not.toMatch(/[£$€]\s?\d/);
    expect(container.textContent).not.toMatch(/stripe|per (month|hour|session)/i);
    // CALENDLY_INTRO_URL is null until Kofi creates a free intro event, so no Calendly link renders.
    expect(screen.queryByRole("link", { name: /calendly/i })).not.toBeInTheDocument();
    expect(container.querySelector('a[href*="calendly.com"]')).toBeNull();
  });

  it("presents a compact mentorship introduction with a natural portrait and working links", () => {
    renderPage(Mentorship);
    const hero = screen.getByRole("region", { name: "Build real software." });
    expect(within(hero).getByText("AI engineering and the MERN stack.")).toBeInTheDocument();
    expect(within(hero).getByRole("img", { name: "Kofi Arhin, mentor" })).toHaveAttribute("src", expect.stringContaining("ssklwevepeqd9j4abvgl.jpg"));
    expect(within(hero).getByRole("link", { name: "Book a free intro call" })).toHaveAttribute("href", "/book-a-call");
    expect(within(hero).getByRole("link", { name: "See what we cover" })).toHaveAttribute("href", "/mentorship#tracks");
  });

  it("puts AI engineering and MERN mentorship on one page without prices", () => {
    renderPage(Mentorship);
    expect(document.getElementById("ai-engineering")).toHaveTextContent("AI engineering mentorship");
    expect(document.getElementById("mern")).toHaveTextContent("MERN stack mentorship");
    expect(screen.getAllByText(/format and pricing are agreed on the free intro call/i).length).toBeGreaterThan(0);
  });
});
