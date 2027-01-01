// What a package is called wherever it is shown: the nickname the user gave it, or else its short CID.
import { nicknames } from '../model/nicknames';
import type { Session } from '../session/session';

export interface Named {
    /** What to show: the nickname, or a draft's name, or the short CID. Text, not HTML. */
    name: string;
    /** The nickname, if it has one: then show `title` beside it, since two packages can share a nickname. */
    nickname?: string;
    /** A draft's name, or the short CID. */
    title: string;
}

/**
 * Names packages and drafts as they are called now. Ask once for each drawing, not once for each package: the
 * nicknames are read from the browser when this is called.
 */
export function namesNow(session: Pick<Session, 'titleOf' | 'isLocal'>, all = nicknames().all()) {
    return (id: string): Named => {
        const title = session.titleOf(id);
        const nickname = session.isLocal(id) ? undefined : all.get(id);
        return nickname ? { name: nickname, nickname, title } : { name: title, title };
    };
}
