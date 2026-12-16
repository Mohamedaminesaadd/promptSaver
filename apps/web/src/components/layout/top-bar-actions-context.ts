import { createContext } from "react";

/** The TopBar element that receives page actions rendered with <TopBarActions>. */
export const TopBarActionsContext = createContext<HTMLElement | null>(null);
