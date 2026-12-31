// Choosing folders: the folder picker, and the drafts folder, which is chosen with it. Nobody types a path.
import type { FolderList, Host } from '../model/packages';
import { esc } from '../ui/html';

// The drafts folder: where Revival makes new drafts. The browser remembers it; Revival keeps no file of its own.
const AREA = 'revival.drafts';
export const draftsArea = () => {
    try {
        return localStorage.getItem(AREA) ?? '';
    } catch {
        return '';
    }
};
const keepArea = (area: string) => {
    try {
        localStorage.setItem(AREA, area);
    } catch {
        // No storage: it is asked again next time.
    }
};
const areaNow = () => {
    const area = draftsArea();
    return area ? `<code id="x-area">${esc(area)}</code>` : `<span id="x-area" class="none">Not chosen yet</span>`;
};

export const areaField = () =>
    `<label>Drafts folder <span>where new drafts go</span></label>
      <div class="picked">${areaNow()}<button type="button" class="ghost small" data-act="pick-area">Choose…</button></div>`;

export interface Pick {
    title: string;
    /** The choose button's text. */
    choose: string;
    /** Whether this folder can be chosen: true, or why not. */
    can: (l: FolderList) => true | string;
    /** Whether to offer + New folder. */
    newFolder?: boolean;
}

export function createPicker(host: Host) {
    // Where the picker was last: it opens there again, until Revival closes.
    let pickerAt: string | undefined;

    /**
     * Asks for a folder, in a dialog over the window: it starts at `start` (or the home folder), and each folder in
     * it is a click away. Gives the folder chosen, or null.
     */
    function pickFolder(p: Pick, start?: string): Promise<string | null> {
        const opener = document.activeElement as HTMLElement | null;
        return new Promise((done) => {
            const back = document.createElement('div');
            back.id = 'picker';
            back.className = 'picker-back';
            back.innerHTML = `<div class="picker" role="dialog" aria-modal="true" aria-labelledby="picker-title">
          <div class="side-head"><h2 id="picker-title">${esc(p.title)}</h2><button type="button" class="x" data-pick="cancel" aria-label="Close">×</button></div>
          <nav class="crumbs" aria-label="Where you are"></nav>
          <ul class="picker-list"></ul>
          <p class="status" aria-live="polite"></p>
          <div class="actions">${p.newFolder ? `<button type="button" class="ghost" data-pick="new">+ New folder</button>` : ''}<span class="grow"></span><button type="button" class="ghost" data-pick="cancel">Cancel</button><button type="button" class="primary" data-pick="choose" disabled>${esc(p.choose)}</button></div>
        </div>`;
            document.body.append(back);
            const q = <T extends HTMLElement>(sel: string) => back.querySelector<T>(sel)!;
            const say = (text: string, cls = '') => {
                q('.status').className = `status ${cls}`;
                q('.status').textContent = text;
            };
            let list: FolderList | undefined;
            const draw = (l: FolderList) => {
                list = l;
                pickerAt = l.path;
                back.dataset.path = l.path;
                q('.crumbs').innerHTML =
                    `<button type="button" class="home" data-go="${esc(l.home)}">Home</button>` +
                    l.crumbs
                        .map(
                            (c, i) =>
                                `<button type="button" data-go="${esc(c.path)}"${i === l.crumbs.length - 1 ? ' aria-current="true"' : ''}>${esc(c.name)}</button>`,
                        )
                        .join('<span aria-hidden="true">›</span>');
                q('.picker-list').innerHTML = l.folders.length
                    ? l.folders
                          .map(
                              (f) =>
                                  `<li><button type="button" data-go="${esc(f.path)}" data-name="${esc(f.name)}"><span class="folder" aria-hidden="true"></span>${esc(f.name)}${f.package ? `<span class="tag">draft</span>` : ''}</button></li>`,
                          )
                          .join('')
                    : `<li class="none">No folders in here.</li>`;
                const ok = p.can(l);
                q<HTMLButtonElement>('[data-pick="choose"]').disabled = ok !== true;
                say(ok === true ? '' : ok);
            };
            const go = async (to?: string) => {
                try {
                    draw(await host.folders(to));
                } catch (e) {
                    // Where it would start is gone: start at home instead.
                    if (!list && to !== undefined) return go();
                    say((e as Error).message, 'bad');
                }
            };
            const newFolder = () => {
                if (!list || back.querySelector('.new-folder')) return;
                const row = document.createElement('li');
                row.innerHTML = `<form class="new-folder" autocomplete="off" spellcheck="false"><span class="folder" aria-hidden="true"></span><input aria-label="The new folder's name" value="drafts"><button type="submit" class="primary small">Make it</button></form>`;
                q('.picker-list').prepend(row);
                const input = row.querySelector('input')!;
                input.select();
                row.querySelector('form')!.addEventListener('submit', (e) => {
                    e.preventDefault();
                    host.makeFolder(list!.path, input.value).then(
                        (made) => go(made),
                        (err: Error) => say(err.message, 'bad'),
                    );
                });
            };
            const close = (chosen: string | null) => {
                back.remove();
                document.removeEventListener('keydown', key, true);
                opener?.focus();
                done(chosen);
            };
            const key = (e: KeyboardEvent) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                close(null);
            };
            document.addEventListener('keydown', key, true);
            back.addEventListener('click', (e) => {
                if (e.target === back) return close(null);
                const b = (e.target as Element).closest<HTMLElement>('[data-go], [data-pick]');
                if (!b) return;
                if (b.dataset.go) return void go(b.dataset.go);
                if (b.dataset.pick === 'cancel') close(null);
                if (b.dataset.pick === 'choose' && list) close(list.path);
                if (b.dataset.pick === 'new') newFolder();
            });
            void go(start).then(() =>
                back.querySelector<HTMLElement>('.picker-list button, [data-pick="cancel"]')?.focus(),
            );
        });
    }

    /** Asks for the folder to open: a draft's. */
    const pickDraft = () =>
        pickFolder(
            {
                title: 'Open a draft folder',
                choose: 'Open',
                can: (l) => (l.package ? true : 'Choose a draft folder: they are marked draft.'),
            },
            pickerAt ?? (draftsArea() || undefined),
        );
    /** Asks for the drafts folder, keeps it, and shows it in the form that asked. Whether one was chosen. */
    async function pickArea(): Promise<boolean> {
        const dir = await pickFolder(
            {
                title: 'Choose the drafts folder',
                choose: 'Use this folder',
                newFolder: true,
                can: (l) => (l.package ? "That's a draft, so it can't hold drafts: choose another folder." : true),
            },
            draftsArea() || pickerAt,
        );
        if (!dir) return false;
        keepArea(dir);
        const el = document.getElementById('x-area');
        if (el) el.outerHTML = areaNow();
        return true;
    }
    return { pickDraft, pickArea };
}
export type Picker = ReturnType<typeof createPicker>;
