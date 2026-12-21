import { render, screen } from "@testing-library/react";
import { useTheme } from "next-themes";

import { ThemeProvider } from "../ThemeProvider";

function ShowTheme() {
  const { theme } = useTheme();
  return <span data-testid="theme">{theme}</span>;
}

// jsdom has no matchMedia; next-themes reads it for the system theme. Report
// a dark OS so the default test proves light wins over the system setting.
beforeAll(() => {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query.includes("dark"),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
  }));
});

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
});

describe("ThemeProvider", () => {
  it("defaults to light for a visitor who has not chosen a theme", () => {
    render(
      <ThemeProvider>
        <ShowTheme />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("light");
  });

  it("keeps a theme the visitor chose earlier", () => {
    localStorage.setItem("theme", "dark");
    render(
      <ThemeProvider>
        <ShowTheme />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
  });
});
