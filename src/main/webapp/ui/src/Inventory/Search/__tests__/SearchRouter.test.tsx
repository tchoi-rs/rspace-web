import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useContext } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NavigateContext from "../../../stores/contexts/Navigate";

const { search, uiStore, navigate } = vi.hoisted(() => ({
  search: {
    activeResult: null,
    filteredResults: [{}],
    fetcher: { generateQuery: vi.fn(() => new URLSearchParams()) },
    overrideSearchOnFilter: undefined as unknown,
    setActiveResult: vi.fn(() => Promise.resolve()),
    setupAndPerformInitialSearch: vi.fn(() => Promise.resolve()),
  },
  uiStore: {
    addAlert: vi.fn(),
    isSmall: false,
    isVerySmall: false,
    setVisiblePanel: vi.fn(),
  },
  navigate: vi.fn(),
}));

vi.mock("../../../stores/use-stores", () => ({
  default: () => ({ searchStore: { search }, uiStore }),
}));
vi.mock("../../../hooks/api/useUiPreference", () => ({
  UiPreferences: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../components/Layout/Header", () => ({ default: () => null }));
vi.mock("../../components/Layout/Layout2x1", () => ({ default: () => null }));
vi.mock("../../components/Layout/Sidebar", () => ({ default: () => null }));
vi.mock("../../Main", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("../LeftPanelView", () => ({ default: () => null }));
vi.mock("../RightPanelView", () => ({ default: () => null }));

import MainSearchNavigationContext from "../MainSearchNavigationContext";
import { SearchRouter } from "../SearchRouter";

function location(searchValue: string) {
  return { hash: "", pathname: "/inventory/search", search: searchValue, state: null, key: "test" };
}

function RouterAt({ searchValue }: { searchValue: string }) {
  return (
    <NavigateContext.Provider
      value={{
        useNavigate: () => navigate,
        useLocation: () => location(searchValue),
      }}
    >
      <SearchRouter />
    </NavigateContext.Provider>
  );
}

function NavigationButton() {
  const { useNavigate } = useContext(NavigateContext);
  const navigateWithinSearch = useNavigate();
  const label = "Navigate";
  return (
    <button type="button" onClick={() => navigateWithinSearch("/inventory/search?query=next")}>
      {label}
    </button>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  search.activeResult = null;
  search.filteredResults = [{}];
});

describe("SearchRouter URL ownership", () => {
  it("runs one search per URL query and preserves first-result selection", async () => {
    const { rerender } = render(<RouterAt searchValue="?query=first" />);

    await waitFor(() => expect(search.setupAndPerformInitialSearch).toHaveBeenCalledTimes(1));
    expect(search.setActiveResult).toHaveBeenCalledTimes(1);
    expect(uiStore.setVisiblePanel).toHaveBeenLastCalledWith("right");

    rerender(<RouterAt searchValue="?query=second" />);

    await waitFor(() => expect(search.setupAndPerformInitialSearch).toHaveBeenCalledTimes(2));
    expect(search.setActiveResult).toHaveBeenCalledTimes(2);
  });

  it("lets navigation update the URL without starting a second search", async () => {
    const user = userEvent.setup();
    render(
      <NavigateContext.Provider value={{ useNavigate: () => navigate, useLocation: () => location("") }}>
        <MainSearchNavigationContext>
          <NavigationButton />
        </MainSearchNavigationContext>
      </NavigateContext.Provider>,
    );

    await user.click(screen.getByRole("button", { name: "Navigate" }));

    expect(navigate).toHaveBeenCalledOnce();
    expect(search.setupAndPerformInitialSearch).not.toHaveBeenCalled();
  });
});
