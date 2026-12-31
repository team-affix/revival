// What the window and its pages know of each other. A page never imports another: it goes there with `nav.go`.
import type { Host } from '../model/packages';
import type { Session } from '../session/session';
import type { PackagesData } from '../packages/data';
import type { Parts } from './parts';
import type { UiState, View } from './state';

/** Somewhere to go in the window: a page, and what to show there. */
export type Target =
    /** A package's theorems: all of them, one module's, or one theorem. */
    | { view: 'theorems'; pkg: string; module?: string; key?: string }
    | { view: 'modules'; id: string | null }
    | { view: 'packages'; pkg: string | null };

/** Going from one page to another, and drawing the window again. */
export interface Nav {
    go(to: Target): void;
    setView(v: View, fit?: boolean): void;
    /** Draws the page shown again; `fit` frames its graph afresh. */
    render(fit?: boolean): void;
    /** Draws Revival again after something arrived. A form stays as it is. */
    redraw(fit?: boolean): void;
    /** Works in another belief set, opening it if need be, with nothing in it selected. */
    activate(r: string): void;
    /** Opens belief sets beside the others, and works in the first. */
    show(names: string[]): void;
    /** Asks the IPFS node what it keeps, and draws Revival again if that changed anything (unless `draw` is false). */
    askNode(draw?: boolean): Promise<void>;
    /** Puts away the form that is open, before something else is shown in its place. What was typed in it is kept. */
    putFormAway(): void;
}

/** What a button with `data-act` does, by that name. The names are the window's: no two pages use the same one. */
export type Acts = Record<string, (el: HTMLElement) => void>;

/** One of the three pages. */
export interface Page {
    /** Draws it: its graph, framed afresh if `fit`, and its pop-up. */
    render(fit?: boolean): void;
    /** Puts away what its pop-up shows. */
    close(): void;
    acts: Acts;
}

/** What every part of the window is given. */
export interface App {
    host: Host;
    session: Session;
    state: UiState;
    nav: Nav;
    parts: Parts;
    packages: PackagesData;
}
