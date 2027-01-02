// @vitest-environment happy-dom
// Dark mode: dark unless the phone chose light. Flipping the switch recolours the page at
// once (data-theme on <html>), updates the browser's bar colour, and is remembered.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { savedTheme } from "../storage";
import { ThemeSwitch } from "./theme-switch";

beforeEach(() => {
  document.head.innerHTML = '<meta name="theme-color" content="#1d1a17" />';
  document.documentElement.dataset.theme = "dark";
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const barColor = () => document.querySelector('meta[name="theme-color"]')?.getAttribute("content");

describe("ThemeSwitch", () => {
  it("starts dark, and switches to light and back", () => {
    render(<ThemeSwitch />);
    const toggle = screen.getByRole("switch", { name: "Dark mode" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(barColor()).toBe("#fbf6ec");
    expect(savedTheme()).toBe("light");

    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(barColor()).toBe("#1d1a17");
    expect(savedTheme()).toBe("dark");
  });

  it("shows a choice of light saved on this phone", () => {
    localStorage.setItem("fg:theme", "light");
    render(<ThemeSwitch />);
    expect(screen.getByRole("switch", { name: "Dark mode" }).getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("keeps every switch on the page in step", () => {
    render(
      <>
        <ThemeSwitch />
        <ThemeSwitch />
      </>,
    );
    const [a, b] = screen.getAllByRole("switch", { name: "Dark mode" });
    fireEvent.click(a as HTMLElement);
    expect(b?.getAttribute("aria-checked")).toBe("false");
  });
});
