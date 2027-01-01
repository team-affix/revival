// What every part of the window is given, and how it goes from one thing to another: with `nav.go`.
import type { Host } from '../model/packages';
import type { Session } from '../session/session';
import type { PackagesData } from '../packages/data';
import type { Parts } from './parts';
import type { UiState } from './state';

/** Something to go to on the map. */
export type Target =
    /** A package's theorems: all of them, one module's, or one theorem. */
    | { view: 'theorems'; pkg: string; module?: string; key?: string }
    | { view: 'modules'; id: string | null }
    | { view: 'packages'; pkg: string | null };

/** Going to something, and drawing the window again. */
export interface Nav {
    go(to: Target): void;
    /** Draws the window again; `fit` frames the map afresh. */
    render(fit?: boolean): void;
    /** Draws Revival again after something arrived. A form stays as it is. */
    redraw(fit?: boolean): void;
    /** Works in another belief set, opening it if need be, with nothing in it selected. */
    activate(r: string): void;
    /** Opens belief sets beside the others, and works in the first. */
    show(names: string[]): void;
    /** Asks the IPFS node for its packages, and draws Revival again if that changed anything (unless `draw` is false). */
    askNode(draw?: boolean): Promise<void>;
    /** Puts away the form that is open, before something else is shown in its place. What was typed in it is kept. */
    putFormAway(): void;
    /** Another drafts folder was chosen: its drafts are put on the map. */
    findDrafts(): void;
}

/** What a button with `data-act` does, by that name. The names are the window's: no two parts use the same one. */
export type Acts = Record<string, (el: HTMLElement) => void>;

/** What every part of the window is given. */
export interface App {
    host: Host;
    session: Session;
    state: UiState;
    nav: Nav;
    parts: Parts;
    packages: PackagesData;
}
