import type React from "react";
import { useContext } from "react";
import NavigateContext from "../../stores/contexts/Navigate";

type MainSearchNavigationContextArgs = {
  children: React.ReactNode;
};

/**
 * This NavigationContext forwards navigation from Inventory's main search UI.
 * SearchRouter observes the resulting URL and is the sole owner of executing
 * URL-driven searches.
 */
export default function MainSearchNavigationContext({ children }: MainSearchNavigationContextArgs): React.ReactNode {
  const { useNavigate, useLocation } = useContext(NavigateContext);
  const navigate = useNavigate();

  const newUseNavigate =
    () =>
    (
      url: string,
      opts?: {
        skipToParentContext?: boolean;
        modifyVisiblePanel?: boolean;
      } | null,
    ) => {
      const { skipToParentContext = false, modifyVisiblePanel = true } = opts ?? {
        skipToParentContext: false,
        modifyVisiblePanel: true,
      };
      navigate(url, { skipToParentContext, modifyVisiblePanel });
    };

  return (
    <NavigateContext.Provider
      value={{
        useNavigate: newUseNavigate,
        useLocation,
      }}
    >
      {children}
    </NavigateContext.Provider>
  );
}
