// How a rebase looks: the form that explains it, then how it goes and how it ended. A rebase is plain data, taken one
// event at a time, so it can be drawn whenever its pop-up is opened again: looking elsewhere loses nothing.
import type { RebaseEvent } from '../model/packages';
import { esc } from '../ui/html';
import type { PackageGroup } from './groups';
import { chosenIn, cidHtml, listActions, packageList, wirePackageList, type PackageList } from './picker';

/** A package's name for people: its nickname, or the modules it holds. As text, not HTML. */
export type TitleOf = (cid: string) => string;

const named = (cid: string, title: TitleOf) => `<b>${esc(title(cid))}</b> ${cidHtml(cid)}`;

// ---------- The form ----------

export interface RebaseForm {
    /** The package to rebase. */
    root: string;
    /** Every package in its tree, without itself. */
    tree: string[];
    /** Every package Revival has. */
    groups: PackageGroup[];
}

const only = (groups: PackageGroup[], wanted: (cid: string) => boolean): PackageGroup[] =>
    groups.map((g) => ({ ...g, packages: g.packages.filter((p) => wanted(p.cid)) }));

const fromList = (o: RebaseForm): PackageList => ({
    id: 'r-from',
    label: 'the package to swap out',
    choice: 'one',
    parts: [{ groups: only(o.groups, (c) => o.tree.includes(c)) }],
    chosen: o.tree.length === 1 ? o.tree : [],
});

/** What can take the place of `from`: first the packages that hold a module it holds, since those likely fit. */
function toList(o: RebaseForm, from: string | undefined): PackageList {
    const held = new Set(o.groups.find((g) => g.packages.some((p) => p.cid === from))?.modules);
    const others = only(o.groups, (c) => c !== from && c !== o.root);
    const alike = (g: PackageGroup) => g.modules.some((m) => held.has(m));
    return {
        id: 'r-to',
        label: 'the package to use instead',
        choice: 'one',
        parts: from
            ? [
                  { title: 'Holding the same modules', groups: others.filter(alike) },
                  { title: 'Every other package', groups: others.filter((g) => !alike(g)) },
              ]
            : [],
        empty: from ? 'There is no other package to use.' : 'First choose what to swap out.',
    };
}

const WHY =
    'Makes a new package from this one, using another package in place of one it depends on. This one stays as it is.';
const MORE =
    'Every package in between is made again too, from the bottom up, and Unilog checks each. The first that ' +
    "doesn't check stops the rebase: those made before it stay pinned.";

export function rebaseForm(o: RebaseForm, title: TitleOf): string {
    const head =
        `<div class="side-head"><h2>Rebase</h2><button type="button" class="x" data-act="pkg-of" data-pkg="${esc(o.root)}" aria-label="Close">×</button></div>` +
        `<p class="rebase-of">${named(o.root, title)}</p>`;
    if (!o.tree.length)
        return `<div class="rebase">${head}<p class="note">It depends on nothing, so there is nothing to swap.</p></div>`;
    return (
        `<form id="rform" class="pform rebase" autocomplete="off">${head}<p class="note">${WHY}</p><details class="more" data-more="rebase"><summary>More</summary><p class="note">${MORE}</p></details>` +
        `<h3>Swap out</h3>${packageList(fromList(o))}` +
        `<h3>Use instead</h3><div id="r-to-list">${packageList(toList(o, o.tree.length === 1 ? o.tree[0] : undefined))}</div>` +
        `<p class="status" id="r-status" aria-live="polite"></p>` +
        listActions(`<button type="submit" class="primary" id="r-go" disabled>Rebase</button>`) +
        `</form>`
    );
}

/** What is chosen in the form, once both are. */
export function rebaseChoice(form: Element): { from: string; to: string } | null {
    const [from] = chosenIn(form.querySelector('#r-from')!);
    const [to] = chosenIn(form.querySelector('#r-to')!);
    return from && to ? { from, to } : null;
}

/** Makes a drawn form work: its lists, the second following the first, and its button, once both are chosen. */
export function wireRebaseForm(form: HTMLElement, o: RebaseForm): void {
    const from = form.querySelector<HTMLElement>('#r-from')!;
    const to = form.querySelector<HTMLElement>('#r-to-list')!;
    const go = form.querySelector<HTMLButtonElement>('#r-go')!;
    wirePackageList(from);
    wirePackageList(to.querySelector<HTMLElement>('#r-to')!);
    form.addEventListener('change', (e) => {
        if (e.target instanceof HTMLInputElement && e.target.name === 'r-from') {
            to.innerHTML = packageList(toList(o, e.target.value));
            wirePackageList(to.querySelector<HTMLElement>('#r-to')!);
        }
        go.disabled = !rebaseChoice(form);
    });
}

// ---------- A rebase under way, and how it ended ----------

export interface RebaseRun {
    root: string;
    from: string;
    to: string;
    /** The packages it makes again, in order: none until it has said which. */
    steps: { cid: string; state: 'waiting' | 'checking' | 'made' | 'failed'; made?: string; message?: string }[];
    /** How it ended, once it has. */
    end?: { k: 'done'; root: string } | { k: 'failed'; cid: string } | { k: 'error'; message: string };
}

export const startRebase = (root: string, from: string, to: string): RebaseRun => ({ root, from, to, steps: [] });

/** The rebase after one more event. An event about a package it didn't plan changes nothing. */
export function rebaseAfter(run: RebaseRun, e: RebaseEvent): RebaseRun {
    const step = (cid: string, to: Partial<RebaseRun['steps'][number]>) =>
        run.steps.map((s) => (s.cid === cid ? { ...s, ...to } : s));
    if (e.k === 'plan') return { ...run, steps: e.order.map((cid) => ({ cid, state: 'waiting' })) };
    if (e.k === 'check') return { ...run, steps: step(e.cid, { state: 'checking' }) };
    if (e.k === 'made') return { ...run, steps: step(e.cid, { state: 'made', made: e.made }) };
    if (e.k === 'failed')
        return {
            ...run,
            steps: step(e.cid, { state: 'failed', message: e.message }),
            end: { k: 'failed', cid: e.cid },
        };
    if (e.k === 'done') return { ...run, end: { k: 'done', root: e.root } };
    return { ...run, end: { k: 'error', message: e.message } };
}

const packages = (n: number) => `${n} package${n === 1 ? '' : 's'}`;
const madeOf = (run: RebaseRun) => run.steps.filter((s) => s.state === 'made').length;

/** What is left behind when a rebase stops partway. */
const leftBehind = (made: number) =>
    made
        ? `${packages(made)} ${made === 1 ? 'was' : 'were'} made before that, and ${made === 1 ? 'is' : 'are'} pinned.`
        : 'Nothing was made.';

/**
 * A rebase, in its pop-up: under way, finished, stopped at a package that doesn't check, or broken off. The buttons:
 * data-act="pkg-of" shows a package, "rebase" opens the form again, and "rebase-close" puts the pop-up away.
 */
export function rebaseView(run: RebaseRun, title: TitleOf): string {
    const { end } = run;
    const made = madeOf(run);
    const total = run.steps.length;
    const [cls, status] = !end
        ? ['', total ? `Rebasing: ${made} of ${total} made…` : 'Getting what it needs…']
        : end.k === 'done'
          ? ['ok', `Done: ${packages(made)} rebuilt. The new package is ${named(end.root, title)}.`]
          : end.k === 'failed'
            ? ['bad', `The rebase stopped at ${named(end.cid, title)}, which doesn't check. ${leftBehind(made)}`]
            : ['bad', `The rebase stopped: ${esc(end.message)}${total ? ` ${leftBehind(made)}` : ''}`];
    const steps = run.steps
        .map((s) => {
            const at = s.state === 'checking' && end ? 'waiting' : s.state;
            const said = {
                waiting: end ? 'not made' : 'waiting',
                checking: 'checking with Unilog…',
                made: `checks: now ${cidHtml(s.made ?? '')}`,
                failed: `doesn't check: ${esc(s.message ?? '')}`,
            }[at];
            const mark = { waiting: '', checking: 'doing', made: 'ok', failed: 'bad' }[at];
            return `<li class="${mark}" data-cid="${esc(s.cid)}">${named(s.cid, title)} <span>${said}</span></li>`;
        })
        .join('');
    const again = `<button type="button" class="ghost" data-act="rebase" data-pkg="${esc(run.root)}">Choose another package</button>`;
    const actions = !end
        ? ''
        : end.k === 'done'
          ? `<button type="button" class="ghost" data-copy="${esc(end.root)}">Copy its CID</button><button type="button" class="primary" data-act="pkg-of" data-pkg="${esc(end.root)}">Show the new package</button>`
          : again;
    return (
        `<div class="rebase"><div class="side-head"><h2>Rebase</h2><button type="button" class="x" data-act="rebase-close" aria-label="Close">×</button></div>` +
        `<p class="rebase-of">${named(run.root, title)}</p>` +
        `<p class="note">With ${named(run.to, title)} in place of ${named(run.from, title)}</p>` +
        `<p class="status ${cls}" id="r-status" aria-live="polite">${status}</p>` +
        (steps ? `<ol class="rebase-steps" id="r-steps">${steps}</ol>` : '') +
        (end ? '' : `<p class="note">You can look at something else meanwhile: it goes on.</p>`) +
        (end?.k === 'done' ? `<p class="note">The package you started from is unchanged.</p>` : '') +
        (actions ? `<div class="rebase-done">${listActions(actions)}</div>` : '') +
        `</div>`
    );
}

/** The same in one line, for while its pop-up is away: data-act="rebase-show" opens it again. */
export function rebaseLine(run: RebaseRun, title: TitleOf): string {
    const total = run.steps.length;
    const [cls, said] = !run.end
        ? [
              '',
              total
                  ? `Rebasing ${esc(title(run.root))}: ${madeOf(run)} of ${total}`
                  : `Rebasing ${esc(title(run.root))}…`,
          ]
        : run.end.k === 'done'
          ? ['ok', `Rebased ${esc(title(run.root))}`]
          : ['bad', `The rebase of ${esc(title(run.root))} stopped`];
    return `<button type="button" class="rebase-line ${cls}" data-act="rebase-show">${said}</button>`;
}
