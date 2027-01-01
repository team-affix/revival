# Design: Revival version 1

Status: in progress. Steps 1 and 3 of the delivery plan are built, in the browser for now; so is
most of step 5; the rest is a proposal. The folders it opens are real DPM projects on disk, which it reads and writes,
and the packages are those in your IPFS node, through DPM's library. The [README](../../README.md) says what is there
now.

This is what the first version of Revival does, and no more. [Revival](revival.md) and
[the Revival experience](revival-experience.md) describe where it may go later. Where they differ from this
document, this one wins.

## Principles

1. **Heresy is allowed.** Revival exists so that people can state what they actually believe, however
   unpopular. Nothing in Revival filters, judges or ranks beliefs by how acceptable they are, and nothing
   needs anyone's permission.
2. **No built-in AI.** Most AI people use is run by a few large providers, and what users tell them can be
   demanded by governments. A system for honest belief can't send people's beliefs there. Version 1 has no
   AI at all. A later version may let users plug in a model of their own choosing, including one on their
   own computer ([below](#ai-later)).
3. **Revival works on DPM packages.** DPM (the Distributed Package Manager) was built for Unilog: a package
   can be held by many nodes and registries at once, so ideas someone wants gone are hard to eradicate.
   Revival opens the source folder of a DPM package, and relies on DPM's layout.
4. **The package is the whole state.** Everything Revival knows about what you believe is in the package's
   Unilog files. Revival stores nothing else that matters. Open the same package on another computer, and
   Revival shows exactly the same thing.
5. **Most of Revival works offline, without DPM or IPFS.** Viewing, searching, taking stances, writing
   beliefs and finding conflicts need only the files. Publishing and fetching need DPM and a running IPFS
   node (Kubo), and Revival says so when they're missing. Version control is up to the user.
6. **Files and Revival are two views of the same thing.** Whatever you do in Revival is written into the
   Unilog files, and whatever you save to the files from an editor shows up in Revival at once. Nobody has
   to leave Revival, and nobody is stopped from using an editor.
7. **Private until published.** No accounts, no telemetry. Nothing leaves your computer until you publish.

## Two kinds of use

Revival is for two things, and anyone can do both:

- **Creating:** writing statements, meaning beliefs, rules and arguments, for yourself and for others to take
  a stance on. Done with **Create theorem under this** (a name, a proposition and, optionally, a proof), or in any editor.
- **Taking stances:** reading statements other people wrote, and clicking **Agree** or **Disagree**.

Both happen on the same screen. There is no separate creator mode.

## Your belief package

Revival opens the source folder of a DPM package:

```
my-beliefs/
├── (DPM's manifest)     the package's dependencies, by CID
├── unilog.json          { "roots": [".", "deps/*"], "check": ["Beliefs.ul", "Stances.ul"] }
├── Beliefs.ul           theorems you wrote yourself, in Revival or an editor
├── Stances.ul           your Agree and Disagree on other people's statements
└── deps/<cid>/…         the packages it depends on, installed by DPM
```

Revival reads the package's own modules and its manifest here, and never `deps/`: what it depends on comes from the
IPFS node ([below](#where-packages-come-from)). Each package's
manifest says what it depends on, which is how Revival draws the dependency tree.

A new package has no modules: you add them, and name them as you like. Revival keeps `unilog.json`'s `check`
list in step with the modules you add and delete, for the `unilog` command.

### What you believe

**Everything in the package you have open, and in everything it depends on: every axiom and every theorem in
every Unilog file in the package and in the packages it depends on.** There is no other kind of belief. Hidden
folders, such as `.git`, are skipped.

Two reasons settle it:

- **Derivation forces it.** Anyone can infer a new theorem from what is in their dependencies, and the
  theorem then sits in their own package, so they believe it. A theorem is only as good as the axioms it
  rests on, so they believe those axioms too. Belief can't stop at the edge of their own files.
- **It is simple.** What you believe is exactly what is in your tree. Revival never has to guess, and you
  never have to remember which parts of a dependency you meant.

It holds for every package alike. Someone maintaining a mathematics library opens it in Revival, and what it
shows as believed is that library and everything it builds on.

**So you depend only on packages you accept entirely.** There is never a reason to depend on something you
disagree with:

- **Disagreeing needs no dependency.** A denial restates the proposition (`P => false`), and symbols are
  global, so it means the same with or without the other package.
- **Vocabulary needs no dependency.** Symbols are global too. You depend on a vocabulary package only if you
  accept what it says about its symbols, such as "nothing is both wrong and permitted".
- **Reasoning about a view you don't hold needs no dependency either.** State it conditionally. This holds
  without believing Kant's rule, and rests on no axioms at all:

  ```
  if_kant_then_wrong : (\X. lies X => wrong X) => lies answering_the_murderer => wrong answering_the_murderer
      = \K L. K L;
  ```

- **A package that shows that two others conflict**, such as `Debate.Clash`, believes a contradiction by
  this rule, which is exactly what it demonstrates. Opened in Revival, it shows as a conflict. Nobody's
  worldview depends on it.

This also asks something of authors: publish small packages that each say one thing, so that people can
accept exactly what they agree with.

### Stances are lines of Unilog

Clicking Agree or Disagree on a statement from a package you are browsing writes one line to `Stances.ul`:

```
# Written by Revival. You can edit this file: Revival picks up every change you save.

agree_lie_to_murderer : lies answering_the_murderer;
disagree_lie_saves_friend : saves_lives answering_the_murderer => false;
```

| You click | Revival writes | Which means |
|---|---|---|
| **Agree** | `agree_<name> : <proposition>;` | You hold this statement: not the rest of its package, and not its author's reasons. |
| **Agree with the argument** (arguments only) | The argument and its premises, copied into your package (from `unilog proof --flat`) | You hold this argument and exactly the premises it uses. |
| **Disagree** | `disagree_<name> : (<proposition>) => false;` | You hold that it is false. |
| **Adopt package** | The package, as a dependency (with DPM) | You believe everything in it, and in everything it depends on. |
| **No stance** | Removes the line | You hold neither. |

Agree, Disagree and No stance add no dependency. Only **Adopt package** does, and before it does, Revival
shows how many statements it would add (counting the package's own dependencies) and any conflict they would
create with what you already believe.

Switching between Agree and Disagree replaces one line with the other. **Undo** puts it back.

**Revival reads stances back from the files, never from anywhere else.** For any statement *P*, your stance
is:

- **Agree** if some declaration in your package or its dependencies proves exactly *P* (Unilog's
  `find --exact`). This covers a line Revival wrote, a belief you wrote yourself that says the same thing under
  any name, and anything in a package you adopted.
- **Disagree** if some such declaration proves exactly *P* `=> false`.
- **Both:** a conflict, shown as one (below).
- **No stance** otherwise.

So the files are the only record. If you edit `Stances.ul` by hand, or write a matching belief in
`Beliefs.ul`, your stances in Revival change to match.

### Changing your mind

- **About a statement in your own files:** Revival flips or removes its line. If your own arguments use it,
  they would no longer check, so Revival lists them first: *"2 of your arguments use this. Stop believing them
  too?"* Removing a premise removes what was built on it, and **Undo** brings everything back.
- **About a statement in a dependency:** it can't be edited, since its content is its CID. Revival
  offers to drop the package and keep the rest: it removes the dependency, and copies into your package every
  other statement from it that you still hold, as a checklist with everything ticked. You end up believing
  exactly what you did before, minus the one statement, and can then disagree with it.

## What you see

### The main window

Revival has one window: the **tree** on the left, and the **map** beside it. Both hold every package and draft, the
modules in them ([below](#modules)) and the theorems in those. On a phone they are two tabs.

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Revival   my-beliefs                    [ Search statements…           ]   +   Publish (3)    │
├──────────────────────┬─────────────────────────────────────────────┬───────────────────────────┤
│  SHOW                │  Ethics.Kant  ·  dependency QmKant…         │  lying_is_wrong           │
│  ● Complete set   12 │  ╭──────────────────────╮                   │  ─────────────────────    │
│  ○ Conflicts       1 │  │ For every X: if      │                   │  For every X: if lies X,  │
│  ○ Follows from    2 │  │ lies X, then wrong X │                   │  then wrong X.            │
│    my beliefs        │  │ ✓ Adopted            │                   │  Ethics.Kant · QmKant…    │
│                      │  ╰──────────────────────╯                   │  Believed: you adopted    │
│  MY PACKAGE          │  Stances                                    │  its package.             │
│    Beliefs           │  ╭──────────────────────╮ ╭──────────────╮  │                           │
│    Stances           │  │ lies answering_the_  │ │ saves_lives  │  │  [Drop the package…]      │
│                      │  │ murderer             │ │ answering_…  │  │                           │
│  DEPENDENCIES        │  │ ✓ Agree              │ │ ✗ Disagree   │  │  SUPPORTS                 │
│    Ethics (QmKant…)  │  ╰──────────────────────╯ ╰──────────────╯  │  · wrong answering_the_   │
│                      │                                             │    murderer  (follows)    │
│  BROWSING            │  Beliefs                                    │  CONFLICTS  none          │
│    Ethics (QmShared…)│  ╭──────────────────────╮                   │                           │
│    Mill (QmMill…)    │  │ For every X: if      │                   │  Show source ▸            │
│                      │  │ harms X, then wrong X│                   │                           │
│                      │  │ ✓ Mine               │                   │                           │
│                      │  ╰──────────────────────╯                   │                           │
└──────────────────────┴─────────────────────────────────────────────┴───────────────────────────┘
```

**Little at first, and where you are looking.** Revival shows only what it is asked for, and shows it where the
click was. There is no side panel: the map has the window, but for the tree. A click on a theorem, a module or a package, in
the tree or on the map, opens a **pop-up beside it**, which says what it is, in a line or two, with what can be
done with it (**Open it**, **Edit**, **Pack**), and **More** has the rest. For a theorem, the pop-up
says it in a plain sentence, then shows its proposition, its proof (for an inference) and its name, exactly as Unilog has them; More has the
proposition laid out, the proof step by step, its description, where it is, what it rests on and what uses it.
Unilog's syntax is drawn exactly as typed: `=>` is two characters, never a font's arrow. **Several theorems at
once:** shift (or ctrl, or cmd) and a click adds a theorem to what is selected, or takes it out; shift and a drag
on the map's background draws a box, and selects the theorems in it. Each theorem selected has its own pop-up, all shown at once, each
beside its theorem and following it; where they would cover one another, each moves to the nearest free place.
Each pop-up's ×, **Edit** and **More** are its own theorem's. (On a phone, only the last one clicked shows, as
the sheet along the bottom.) The wheel goes through a pop-up to the map under it: a zoom
doesn't stop when the pointer passes over one. Only a wheel that starts over a pop-up with more to show than fits
scrolls the pop-up, and a pinch always zooms. Only theorems of the set being worked in can be selected together. Two clicks on the map's background frame it again. Once opened, More stays open for that kind
of thing. A click never moves the map: what you clicked stays where it was, and only the pop-up appears. (Going
to a theorem from elsewhere, such as a search result or a link in a pop-up, brings it into view only if it is out of
view.) The pop-up follows what it is about as the map moves, pans or zooms; on a phone it is a sheet along
the bottom of the screen. Its ×, Escape, or a click on the map's background puts it away. Forms open in the
same pop-up, beside the button that opened them (or where the pop-up was, for **Edit**), and stay where they
opened while you write. **The tree is for viewing only:** under the logo, a filter, then every draft and
package, the modules in each and the theorems in those, each opened and closed where it is. The filter matches packages
(by CID), modules and theorems, and shows what matches with what it is in expanded. A click on a row selects it, and nothing else; a click on its arrow expands or
collapses it, and nothing else. **What is selected and what is expanded is one thing for the tree and the map**, so neither can say
otherwise than the other: selecting something expands what it is in, and collapsing what the selection is in selects what was collapsed.
**Collapse all** is over the tree, and collapses both. In a filtered tree the arrows change that tree alone: the map stays as it is, and
so does what is expanded once the filter is empty. **Right-click** a place, in the tree or on the map, for what can be done there: **Create theorem under this** and
**Create module under this** on a draft's module, and the second on a draft, as a theorem needs a module. What is packed
can't be changed, so it has neither. A long press, the Menu key and Shift+F10 do the same. There are no hints under the map. A thin footer says one thing: whether the IPFS node the `dpm` command
talks to answers, and where it is, checked every few seconds. The sketch above is older, and fuller than this.

- **Left: what to show.** Scopes, so that a large draft stays readable:
  - **The whole set** (its name): everything in the package and its dependencies, grouped by package and
    module. This is the default. It isn't called "what I believe": a package can just as well be someone else's
    position, written out to steelman it.
  - **Conflicts** and **Follows from my beliefs** (below).
  - **My package**, each **dependency** and each package you're **browsing**, down to single modules.
- **Middle: the map.** One page for packages, modules and theorems, as boxes inside boxes. (It was three pages once,
  each with a force-directed graph of its own: going between them was most of the work.)
  - **A package** is a box, and a package is drawn once, however many others depend on it: its ID is its CID. An open
    draft is a box too, with its folder's name. No package's box is ever inside another's.
  - **Its modules** are boxes inside it, and **their theorems** are inside those. A closed box says how much it holds.
    It opens where it is, and only what it then covers moves.
  - **Lines go from what depends to what it depends on**, and join at the box that is closed: between packages, until
    modules are open, and between theorems once both their boxes are.
  - **It starts with everything, closed:** every draft Revival knows, and every package there is.
  - **Not pinned** shows as a glowing halo round a package, with a sign in the tree. A dependency of a draft or of a pinned
    package that isn't here has its place too: it says **Fetching**, or **Unavailable** and why, and lines go to it.
  - **Selecting** a theorem, a module or a package lights up what it rests on and what uses it, and fades the rest.
    Pointing at a theorem says it in words.
  - **One module in several packages.** From its pop-up, each package that holds it is lit up, and a
    panel says how they differ from one another: what each adds, lacks or states differently.

  Axioms are solid dots, and inferences are rings marked ∴. Drag the background to pan, and scroll to zoom.
  **Create module under this** makes a module in a draft, or under a module of it, whose name it then starts with: a name
  (letters, digits, `_` and `'`, with dots between parts) and an optional description. Revival creates the
  file the name maps to (`Critiques` → `Critiques.ul`, `Ethics.Critiques` → `Ethics/Critiques.ul`), with the description as a
  comment at its top, and Unilog checks it. Modules are added only to the root package: a dependency is what
  someone else published.
- **The pop-up: the selected statement.** What it says, **laid out**, and its description. Laid out, a "for every"
  opens an indented block, and so does any other quantifier. Unilog builds in only "for every"; another
  quantifier is a symbol handed a proposition with a gap (`exists \X. loves X lois`, `none \X. perfect X`),
  so it is shown by its own name, *exists X* or *none X*, with what follows indented under it. Unilog's
  printer would write `none \X. perfect X` as `none perfect`, the same proposition; Revival keeps the gap as
  written, so the quantifier still reads as one. A chain of implications is a rule: one line per antecedent (*if*, *and*), a
  bar, and the conclusion under it (*then*), so that a long implication, like a refutation with five
  antecedents, reads one antecedent at a time. An antecedent that is itself a rule is laid out the same way,
  inside it, and when the proof begins by assuming the antecedents, each carries the name the proof gives it.
  There is no one-sentence form in the panel: the layout is how a proposition is read there. (Lists
  and tooltips, which have one line, still say it in one line.) For an
  inference, **Proof, step by step** follows, read forwards. A step that applies a rule shows the rule as
  applied there, its "for every"s filled in as Unilog matched them (*if loves lois superman, then exists X:
  loves X superman*, by `exists_intro`), then each thing it is applied to, indented, as a step of its own, then
  *so* and what follows. A theorem or an assumption used on its own is one line, saying which it is (*by axiom
  lois_loves_superman*, *by assumption H*); a theorem's name can be clicked, and shows its general statement on
  hover. Assumptions open a scope, marked down its side, which ends with *so* the implication they make. (The
  first version went from the conclusion down, and left out the rule as applied: a premise then seemed to come
  from nowhere, and an introduction read like an elimination.) Every line's proposition comes from Unilog, as it
  checked the proof. Then the **proposition**
  and, for an inference, the **proof**, each in a box of its own as Unilog source, to read or copy (when the
  file leaves the proposition out, the box shows what Unilog works out, and says so).
  Then the stance
  buttons, what it rests on and what it supports (each with your stance), any conflict it's in, its module,
  package and file, and **Copy source** for the whole theorem. **Edit** changes one of your own theorems
  (below). A theorem in a dependency can't be changed, because its package is fixed by its CID; **Edit a
  copy** starts a new theorem in your package from it instead.

**Revival is not an editor of files.** It works one theorem at a time: there is no view of a whole file to
type into. Anything beyond one theorem (reordering a file, comments between theorems, moving a module) is
done in a text editor, and Revival picks the change up when the file is saved.

**Descriptions.** The comment lines touching a theorem, right above it, are its description; a line with only `#`
separates paragraphs. A comment further up, with a blank line below it, is about something else. It is shown
under the statement and in its tooltip. Create theorem and Edit write the description back as those comment
lines. So a description is plain Unilog, readable in any editor, and needs nothing new in the language.

**How statements read.** Version 1 has no AI, so a theorem shows as the formula itself, made readable mechanically:
`\X. lies X => wrong X` reads *"For every X: if lies X, then wrong X."* Only the logic is put into words
(`\X.` is "for every X", `=>` is "if … then", `P => false` is "not P"). Symbols are shown as written, so it can't say anything the formula doesn't. Readings for symbols ("{1} is a lie") can come later.

### Create theorem

**Create theorem under this** opens in a pop-up that stays where it opened, with the draft and the module filled in, not a dialog: the map stays live while you
write, and clicking a theorem in it puts its name in the proof. That is how a proof gets built, by picking
what it uses.

```
╭──────────────────────────────────────────────────────────╮
│  Create theorem                                          │
│                                                          │
│  Name         [ lie_harms                            ]   │
│  Proposition  [ harms answering_the_murderer         ]   │
│               (for every) (if … then) (not)              │
│               harms answering_the_murderer               │
│  Proof        [ honesty_matters lie_to_murderer      ]   │
│               optional: leave it empty for an axiom      │
│  Module       [ Beliefs ▾ ]                              │
│  harms · in 3    answering_the_murderer · in 4           │
│  ✓ Unilog: an inference. The proof checks, and it rests  │
│    on 2 axioms: lie_to_murderer, honesty_matters.        │
│                              [ Cancel ] [Create theorem] │
╰──────────────────────────────────────────────────────────╯
```

- **Name** is the theorem's tag. Revival checks that it's a valid name and not taken in the module.
- **Proposition** is what the theorem says, in Unilog. Under it, as you type: how it will read, and
  errors in plain words. Buttons insert "for every", "if … then" and "not", for people who don't know the
  syntax yet.
- **Proof** is optional. Leave it empty and the theorem is an axiom: a belief held without argument. Fill it
  in and Unilog checks it, and the theorem is an inference.
- **The proposition can be left to Unilog.** Given a proof, Unilog works out what it proves (`name = proof;`
  is a valid declaration), so the proposition may be left empty. Revival shows what Unilog works out, in words,
  with **Fill it in**. And when a proposition is given but the proof proves something else, Revival says what
  the proof does prove, with **Use that instead**.
- **Imports in one click.** When the proof uses a theorem from a module that the module being written in
  doesn't import (Unilog: *"Module Ethics.Core is not imported"*), Revival offers **Import Ethics.Core**,
  which adds `import Ethics.Core;` after the module's other imports (Unilog wants imports before
  declarations), once Unilog has checked that the import itself is fine.
- **Description** is optional: a sentence or two in the author's own words, kept as comment lines above the
  theorem.
- **Revival never decides which kind a theorem is.** Unilog does, from whether it has a proof, and Revival
  shows what Unilog reports (as `unilog summary --json` gives each declaration's `kind`). Axioms and inferences
  are drawn differently everywhere: axioms as solid bubbles, inferences as rings marked ∴.
- **Symbols** used in the proposition are listed with how widely each is used in what's loaded. A symbol used
  nowhere else is marked **new**, and one that looks like a typo of an existing one gets *"Did you mean
  `harms`?"* Shared symbols are what let beliefs meet, so this matters, and it needs no AI.
- **Create theorem** writes `name : proposition;`, `name = proof;` or `name : proposition = proof;` (with the
  description's comment lines above it) at the end of the module, and the new node appears, selected. Revival checks the result with Unilog before writing anything, so a theorem that
  doesn't check is never written: the form stays open with Unilog's error.

The same panel edits one of your theorems (**Edit**): its name, proposition, proof and description. Saving
replaces exactly that theorem's lines, and its description's, after Unilog checks the whole result, so a
change that would break something that uses the theorem is refused with Unilog's error. A problem that was there
already, elsewhere in the set, is no reason to refuse it. **Delete** removes the theorem and the comment touching it,
unless something uses it.

What is typed is never lost by going elsewhere. **×**, or opening another form, puts the form away as it is, and what opened it (**Create theorem under this** or **Create module under this** in the same place, or **Edit** on the
same theorem) brings it back; only
**Cancel** throws it away. A form put away belongs to its draft, and lives in the window alone: the browser asks before
closing it. The panel also opens prefilled from **Disagree, and say what I believe instead**.

### Search

The header holds only the search, at its right as a magnifying glass. Typing anywhere no text field is selected opens it,
with what was typed in it, and so do a click and **Ctrl+K**: then it fills the header. Escape, or leaving it empty, closes
it. It searches everything on this computer that Revival
knows: every open set and its dependencies, and every package pinned in your IPFS node, **with nothing open too**.
Up and down go through the results, **Enter** goes to one (the first, if none is chosen), and **Escape** closes the search.
Choosing a result goes to it: in the open set that has it, or else in its package, looked
at on its own. While a theorem is being written, it searches only what the proof can use, and a result is put in the
proof. Pasting the CID of a package that isn't here offers to get it through your IPFS node, to look at; the node isn't asked
to pin it. When the node doesn't answer, the results say that its packages weren't searched. Results are grouped by how
they matched:

- **Names:** declarations whose name contains the words (`lying` finds `lying_is_wrong`), and modules and
  packages by name.
- **Symbols:** every statement that uses a symbol (`lies`), with how widely each symbol is used.
- **Text:** the words anywhere in the files, comments included.
- **Formal matches,** when what you type is a proposition. Uppercase names are variables, as in Unilog:
  - **Proves this:** statements that give it directly, the same or more general (Unilog's `find`).
    `wrong bob` finds `\X. wrong X`.
  - **Matches this pattern:** statements that are special cases of it (`find` the other way round).
    `wrong X` finds `wrong answering_the_murderer`.
  - **Concludes this:** rules whose conclusion matches, whatever their premises. `wrong X` finds
    `\X. lies X => wrong X`. This is how to ask "what argues that something is wrong?"

Filters narrow the results: where (what I believe, what I'm browsing, or both), kind (beliefs or arguments),
and stance.

### Conflicts

Version 1 finds conflicts without a prover:

1. **Direct:** you hold a statement and its denial. For example, you wrote *every harmful act is wrong*,
   and disagreed with someone else's statement of the same thing.
2. **Through an argument:** you hold every premise of an argument, in any loaded package, and disagree with
   its conclusion.
3. **Written:** a declaration in any loaded package proves `false`, and rests only on beliefs you hold.

Each conflict shows the statements involved, side by side, with their stance buttons: *"These can't all be
true. Change one?"* You can leave a conflict as it is. Revival marks it and never refuses a stance.

### Drafts side by side

One Revival window can show several drafts, each with everything it depends on. Each is a package folder somewhere on your computer, and Revival is a view into its source. Your own is one;
another can be someone else's, opened to look for what's wrong with it. Revival opens them all the same way and
doesn't know which is yours: you do. Seeing them next to each other, in one window, is the
point: you reason about other people's beliefs and your own at the same time, and faults in theirs can show you
something about yours.

- **Every open set is a package folder, and Revival writes to each the same way.** A package someone else has
  published is opened the same way, once DPM has put its source in a folder. In every set, the dependencies stay
  as published: they are fixed by their CIDs.
- **Each open set is a draft and its dependencies.** On the map its draft is a box with its
  folder's name, with lines to the boxes of the packages it depends on. No box is ever inside another. A package
  that two sets both depend on is drawn once, with a line from each, and its theorems with it.
- **You work in one set at a time.** Creating under a draft or its modules moves the work there. So does clicking a draft,
  a theorem in it, or a theorem that only another set holds.
  While you write a theorem, clicking one puts its name in the proof only if your set holds it too: otherwise the panel says so, and **Copy to draft** is the way
  to bring it over.
- **Open a draft folder…** opens another package folder (chosen in the folder picker), and **New draft** makes one in
  your drafts folder: a name and what it depends on (below). Opening a set makes it a dependency
  of nothing, so none of it joins another set.
- The map shows every open set together, so shared dependencies are visible as shared.


### Importing as proof by contradiction

This is how one shows that someone's beliefs are wrong. Step into their set, and derive a contradiction there
with **inferences**: an inference makes explicit what the set already holds, so it adds nothing to what it
believes. (An axiom would add a belief. Revival doesn't stop you, since it doesn't know whose set is whose, and
the refutation stays honest anyway: an axiom the other set doesn't hold becomes one of its premises.)

A theorem that proves `false` is a contradiction, drawn red with ⊥. It means the beliefs it rests on can't all
be true together. Another set can record that without believing any of them, and without depending on the
package they come from.

On a contradiction, the panel lists the axioms it rests on, under *These can't all be true*, and offers **Import as proof by contradiction to** each other draft. Revival builds one theorem from the contradiction's proof, mechanically:

- each axiom the contradiction rests on becomes a premise, an assumption of the proof;
- each inference it goes through is written out in full, down to those axioms.

The result is a single implication, *if A1 and … and An, then false*, read as *not all of: A1; …; An*. It rests on
no axioms: it is true by logic alone, whatever anyone believes. So adding it adopts none of A1…An, adds no
import and no dependency, and is one theorem on the map, with no lines. Having a proof by contradiction is not
believing its antecedents: it only says that all of them together force `false`. With one premise it is *not
A1*. This is constructive: it is not a proof of "the opposite" of each belief, which would need excluded middle.
For a clash of Kant and Mill, it is

```
# These 5 beliefs can't all be true: together they prove false (Debate.Clash.clash, in kant-vs-mill).
# They come from Ethics.Core (bafybeigc0re7eth1cs), Ethics.Kant (bafybeik4ntl1ng1swr0ng),
# Ethics.MurdererAtTheDoor (bafybeimurd3r4tthed00r), Ethics.Mill (bafybeim1llut1l1ty).
clash_refuted : (\X. wrong X => permitted X => false) => (\X. lies X => wrong X) =>
    lies answering_the_murderer => (\X. saves_lives X => permitted X) => saves_lives answering_the_murderer => false =
    \Wrong_excludes_permitted Lying_is_wrong Lie_to_murderer Saving_lives_permitted Lie_saves_friend.
        Wrong_excludes_permitted (Lying_is_wrong Lie_to_murderer) (Saving_lives_permitted Lie_saves_friend);
```

Its description names where each premise comes from: by CID if published, by folder if not. It opens in New
theorem, filled in, in the module last written in, so it can be moved, renamed or reworded before it is added,
and Unilog checks it like anything else. Building it could later move into Unilog itself, as a command.

What it does for the set it is added to: if that set holds all of the premises but one, Revival can find *not*
that one in a step (the refutation applied to the others), so it shows which belief of the other set is at odds
with this one. If the set holds every premise, it proves `false` itself, which is a conflict Revival shows.

"Absurd" in the everyday sense works the same way: *the sky is red* is absurd only given what you believe
about the sky. Write those beliefs as axioms in your own package, and their claim leads to `false` together
with yours.

### Follows from my beliefs

Statements you haven't taken a stance on that follow from what you hold:

- **Written arguments** in loaded packages whose premises you all hold.
- **Simple steps Revival finds itself:** your rules applied to your facts, a few steps deep. If you hold
  *every lie is wrong* and *answering the murderer falsely is a lie*, Revival finds *answering the murderer
  falsely is wrong*. This is a small, bounded search, not AI, and every proof it finds is checked by Unilog
  before it is shown.

Each comes with **Agree** and **Disagree**. Agreeing writes the proof into your package, so it is part of the
record. Disagreeing creates a conflict, which shows you which premise you'd have to give up. Going back and
forth like this is how someone refines their view without writing anything.

### Modules

Every module on this computer is in the tree and on the map, in the package that holds it. Modules can be nested:
`Ethics.Core` is in `Ethics`, when its package has a module of that name, and otherwise shows by its whole name.

Revival finds what an import names the way Unilog does: in the importing package, then in the packages it
depends on. Selecting a module shows its package (with its full CID), its file, its axioms and inferences, what
it imports and what imports it, each a link, and **Open it**, which shows its theorems.

- **What isn't here.** A module that needs an unavailable package says which, and why (`Unavailable: could not be located`), never that
  it has no theorems.
- **Deleting.** A draft's module can be deleted, with its file and the theorems in it, once Revival is told twice, unless
  another module imports it.
- **Where the `unilog` command looks.** Revival finds a draft's modules from its top folder, as anything that depends on
  the package will. When the "roots" in the draft's `unilog.json` make the command look elsewhere, the map says so.

This is where packages and modules part ways. A package can depend on a package that none of its modules
imports: one holding `Ethics.Kant` depends on the one holding `Ethics.Core`, but
`Ethics.Kant` imports nothing: the line is between the packages, and none goes from the module.

### Packages

Each package is on the map and in the tree, which both have every one of them.

- **Names.** A package has no name of its own: it is its CID. So Revival shows a package by its CID, with the
  modules it holds itself under it (`Ethics.Kant`): not those of the packages it depends on, which have boxes
  of their own. Every CID DPM makes starts with `bafybei`, so the short form leaves the start out and shows its
  end (`…srk5uqru`); the full CID is in the package's details, with that end standing out. An open folder isn't published, so it has no CID yet: it is
  named by its folder.
- **Your tree.** An open draft is the root, and every package it depends on is on the map with it. Everything in the tree
  is believed.
- **On this computer.** The DPM packages pinned in your IPFS node that hold Unilog (`.ul`) files, and aren't in your tree:
  things you have, but don't believe. They are in the tree, and on the map. This part needs Kubo running. Without it, Revival shows your tree only.
- **Selecting a package** opens its details: name and CID, its modules, how many beliefs and arguments it
  holds, what it depends on, which packages in your tree depend on it, and any conflict involving it.
- **Pin** pins a package in your IPFS node, with everything it depends on. **Unpin**, clicked twice, unpins that
  package alone: what it depends on stays pinned, since something else may need it. A package says whether it is **Pinned**
  or **Not pinned**: the node may delete one that isn't, when it collects garbage.
- **Actions,** the rest of them, not all built: **Browse** (its statements, without believing them), **Adopt** (drag it into your tree, or the
  button: shows what it would add, then installs it with DPM), **Drop** (with the offer to keep the rest of
  what it says), **Open in Revival** (make it the root), and **Copy CID**.

### Starting, opening and moving

Revival opens on the map, with every draft it knows (those in your drafts folder, and those opened before) and every
package pinned in your IPFS node, each a closed box. One draft alone is opened. The drafts show as soon as they are read, and
the packages join them, moving nothing, when the node answers. Starting writes nothing and pins nothing; what the
drafts and the pinned packages depend on is fetched ([below](#where-packages-come-from)). A draft whose folder is there but doesn't load is on the map too, saying why. One whose folder is
gone isn't, and is there again at the next start once the folder is back.

Every draft on the map can be used at once. **Create theorem under this**, on one of its modules, is all it takes.
Nothing takes a draft off the map: to be rid of one, delete or move its folder.

With nothing at all to put on the map, there is a first screen instead: one sentence on what Revival is for, **New draft** and **Open a draft folder…**, and the packages pinned in your IPFS node, or why none show.
A right-click where there is nothing, in the tree or on the map, offers these at any time:

- **Open a draft folder…:** a draft on disk, chosen in the folder picker, which marks each draft folder. Further packages open beside it,
  each in a box of its own ([above](#drafts-side-by-side)).
- **New draft:** a new package folder, made in your drafts folder ([below](#drafts-and-packages-made-from-packages)).

To work from a package by CID, choose it in the tree (paste the CID in the search to get one that isn't
here) and **Unpack**.

Nobody types a path. Every folder Revival asks for (a folder to open, the drafts folder) is chosen in the
**folder picker**: a dialog that starts in the home folder (or where it was last), lists the folders in each
folder with package folders marked, and goes up by the path shown at its top. Only a package folder can be
opened; the drafts folder can't be one, and the picker can make a new, empty folder for it. In the desktop app
this can be the system's own folder dialog.

Since the package is the whole state, moving to another computer means opening it there: a copy of the folder
(a USB stick or git work fine), or its CID, once published.

Revival stores nothing of its own on disk, not even a settings file. Everything that lasts is in the package folders, and
in your IPFS node. The browser remembers your drafts folder, which drafts you opened, and the one you used last. It remembers them for the address Revival is at, port included.

### Drafts, and packages made from packages

A **draft** is a package being written: a package folder on this computer, the root of its tree,
which has no CID until it is packed. Every open set has one, drawn as a box on the map.

- **New draft** makes a folder in your **drafts folder** (which you choose once; the browser remembers it): a
  `dpm.json` with what it depends on, a module to write in, and a `unilog.json`. What it depends on is fetched
  before the folder is made, then installed (`dpm install`).
- **Dependencies**, on a draft's panel, sets what it depends on. Revival checks the set it would make with
  Unilog first, and changes nothing if it doesn't check; then it writes `dpm.json` and installs it.
- **Pack** reads the draft again, refuses it if it doesn't check, and runs `dpm pack` on it: its package goes into your
  IPFS node, pinned, with its CID, and other drafts can depend on it. The draft stays open, as it was, to keep
  working in, and its panel says what it was packed as until it changes.
- **Unpack**, on any package (the tree has those pinned in your node, even with no drafts), makes a new folder in your drafts folder with the package's files (`dpm unpack <cid>`, in the
  empty folder, then `dpm install`). Change it and pack it: a new package, made from the old one, which stays as
  it is. This is how a package is "edited": nothing published ever changes.

### Where packages come from

**Packages only ever come from the IPFS node.** A draft is read from its folder: its own files, and the CIDs in its `dpm.json`.
What those CIDs hold, Revival asks the node. It never reads a `deps/` folder, which could hold anything: `dpm install` fills it,
for the `unilog` command. What a CID holds never changes, so Revival keeps what the node gave while it runs; what is in the node,
and what is pinned, it asks each time.

- **Fetched by itself.** `dpm pack` pins a package, not what it depends on. So Revival fetches what every draft and every
  pinned package depends on, all the way down, unless the node has it: as it starts, and when a package is pinned, a
  draft's dependencies change or the node comes back. Nothing is pinned, and nothing waits for it: the map fills in as
  packages arrive. Selecting, expanding and comparing fetch nothing.
- **Unavailable.** What nobody gives in time is unavailable: it could not be located. **Try again**, in its pop-up, looks again.
  With no node, every package is unavailable, and drafts can still be read and written.

### Rebasing

A package depends on others by CID, so a new version of one of them changes nothing for the packages that use the
old one. **Rebase** brings it in: from a package's pop-up, choose a package in its tree to swap out,
and what to swap it for. Revival rebuilds every package in the tree that depends on the swapped one, directly or
not, from the bottom up: each gets the same files, with its `dpm.json` pointing at the rebuilt packages, and is
checked by Unilog in its new tree before it is packed. The rebuilt root is the result.

- **It can fail.** A rebuilt package may not check: the new version dropped a theorem it uses, say. The rebase
  stops at the first that doesn't check, and says which and why. The packages rebuilt before it stay in your
  node: they checked, so they are good packages, just not the whole way up.
- **It is about packages, not drafts.** To rebase a draft, pack it, rebase the package, then start a draft from
  the result. One step more, and much simpler.
- **One root at a time.** Every use of the swapped package under that root is swapped; nothing outside it is.
- **Why Revival, and not DPM.** Rebuilding is DPM's business, but whether each step checks is Unilog's, and a
  rebase that doesn't check must stop there, not go on to the root. Revival knows both.

Two uses: taking a new version of a package (a theorem changed, or an axiom proved and made an inference), and
**peer dependency conflicts**. Two packages in a tree that hold the same module, at different CIDs, don't load
together: Unilog says the module is ambiguous. DPM leaves this to the tools that use it, and the fix is a rebase:
swap one of the two for the other, wherever it is used.

### Finding statements to respond to

In version 1, **browse a package** from the packages view: one pinned on your computer, another package folder
on disk, or (with DPM) one fetched by CID into Revival's cache. Nothing you browse is believed, and browsing
changes nothing in your package. A stance on one of its statements writes a line in yours. Only **Adopt**
makes it a dependency.

Later: browsing over IPFS directly, without a local node, lists of what registries pin, and finding replies
to a statement ("who disagreed with this?"), which needs the indexes in the main design.

### Publishing

**Publish** is **Pack** (above): it runs `dpm pack` on the draft. Packing puts it into the IPFS node on your computer (Kubo)
and gives it its CID, and IPFS does the rest: anyone you give the CID to can fetch it. Dependencies are not
packed again. They are referred to by their CIDs, which DPM knows.

Before packing, Revival shows what changed since you last published, as statements and stances rather than
code, and says plainly that a published package can't be deleted, only replaced by newer versions. **Packing
is publishing:** once the package is in your node, anyone who learns its CID can fetch it while your node is
online. Revival then shows the new CID.

### Revival and DPM

Revival uses DPM's library, and the Kubo node the `dpm` command talks to (`dpm node`), for: making a draft with
dependencies and setting a draft's dependencies (`dpm install`), packing (`dpm pack`), starting a draft from a
package (`dpm unpack`), listing the DPM packages pinned in the node, and rebasing, which is all of these
with a Unilog check before each pack. Everything else reads the files directly, which is why drafts can be
read and written without Kubo:

| Works with only the files | Needs DPM and a running Kubo |
|---|---|
| Drafts, as far as they use no package: viewing, search, creating theorems and modules, a new draft with no dependencies | What any package holds, and so whatever in a draft uses one; packing, drafts made from packages, setting dependencies, rebasing, packages pinned on this computer |

The four calls sit behind one small interface. If people later want another package manager, the commands
Revival runs for each can be made configurable.

## Keeping the files and Revival in step

**Revival is a viewer over the files.** What it shows is what is on disk, but for a module that
stopped checking (below); a theorem or module being written isn't part of the set until it is saved. Every change Revival makes is written to the
folder, and then the folder is read again, the same way a save from any other editor is.

- **Watching.** Revival watches the package folder: the `.ul` files, `unilog.json`, and the manifests. When
  something is saved, Revival reloads with Unilog (after a short pause, so a burst of saves counts as one) and
  updates the tree and the map in place, keeping the selection.
- **Errors in a file.** If a saved file doesn't check, for example halfway through an edit, Revival keeps
  showing that file's last good state, with a banner naming the file and line. A change to that file is refused
  unless the file checks with it. Everything else keeps working, and shows what is on disk. A file that hasn't
  checked since Revival opened the folder has no good state to show: the banner names it, and its theorems aren't
  there.
- **Writing.** Revival changes as little as possible: it inserts or removes whole declarations and import lines
  at positions from Unilog's parser, and never reformats, reorders or drops comments. It checks the result in
  memory first, through Unilog's `SourceProvider`, and writes the file in one step.
- **Edits from both sides.** If a file changed on disk since Revival read it, Revival reads it again and
  applies its edit to the new version, rather than overwriting it, once Unilog has checked the result. It finds the
  theorem again by its name, or by what it says if it was renamed, never by its line. Where both changed the same part
  of the same theorem, or the theorem has gone, nothing is written: the form says so, keeps what was typed, and offers
  to use it instead, or to add it as a new theorem. An editor with unsaved changes to the same
  file sees that the file changed on disk, and asks (VS Code does), so neither side silently overwrites the
  other.
- **Names Revival writes** are `agree_<name>` and `disagree_<name>`, with a number added if taken. A line you
  wrote by hand counts exactly like one Revival wrote. Revival asks before removing a line you wrote.

## Privacy

- **No accounts, no telemetry, no crash reports.** Revival talks only to your IPFS node and the servers you
  list.
- **A package that is never published never leaves your computer.**
- **Publishing reveals your network address.** When your IPFS node publishes, it announces to the network
  that it has your package, along with its address. Anyone watching can link the package to that address.
  Running the node behind a VPN or similar avoids this. Revival says so on the publish screen, and its
  settings should make routing the node through one easy.
- **Revival never writes your name into a package.** A package holds only the module and theorem names you
  choose.

## AI later

Not in version 1. When it comes:

- **Off by default.** Nothing in Revival needs it.
- **Bring your own model.** The user points Revival at a model server of their choice: on their own computer,
  on a machine they control, or a provider they trust. Revival speaks a common interface that most local
  model servers already offer, and has no default provider, no bundled key and no service of its own in
  between. An offline model, such as the one you are building, would plug in here.
- **Shows what it sends,** before sending.
- **Drafts only.** It fills in the fields of Create theorem, for example a proposition from an English sentence. It
  never writes to the package itself: only the user's **Create theorem** does, and Unilog checks everything.

## Not in version 1

- AI of any kind.
- Proof search beyond simple steps.
- Indexes, and finding replies to a statement.
- Topic maps and live debates (in [the Revival experience](revival-experience.md)). Drafts side by side
  are the start of comparing worldviews.
- Identity, following and feeds.
- Readings for symbols, and glosses.

## What version 1 needs

**Unilog**

- Loading a project from a `SourceProvider` as a library (mostly there: `Workspace` and the commands are
  exported), with each declaration's proposition, source positions, `rests-on` and exact comparison.
- Loading **every** `.ul` file in a package and what it depends on, not only those reached by imports, since all of
  it is believed. Today `unilog check` follows imports from the modules it is told to check. A file
  outside every root in `unilog.json` can't be loaded as a module, so Revival must point it out.
- For **Agree with the argument**: copying an argument with its premises into another module, renaming what
  would clash. `unilog proof --flat` already lists everything a proof relies on, in order.
- For search: `find` the other way round (statements that are special cases of a query). Matching only the
  conclusion of a rule is Revival's own, on top of the same matching.
- The readable rendering of a proposition ("for every X: if …, then …").
- Two dependencies providing the same module are an error today. Until Unilog can tell them apart, Revival
  must refuse to adopt a package that would add such a dependency, and say why (Dependencies does: it checks
  first). The way out is a rebase (above).

**DPM**

- Packing, installing by CID into `deps/`, adding and removing dependencies, unpacking a package into an empty
  folder (`dpm unpack <cid>`, added for Revival in DPM 0.8.0), all callable from DPM's library. Revival lists
  the packages pinned in the local node itself, through the same Kubo client.
- Manifests that Revival can read without DPM installed, for the dependency tree.

## Building it

Each step can be used on its own:

1. **Viewer.** Open a package, show its modules and theorems, the detail panel, scopes, search, the
   dependency tree in the packages view, and live reload when files are saved.
2. **Stances.** Agree, Disagree and No stance, written to `Stances.ul`, and stances read back from the
   files. Changing your mind about your own statements.
3. **Create theorem.** Writing axioms and inferences, with symbol suggestions.
4. **Conflicts and consequences.** The three kinds of conflict, and what follows from your beliefs, including
   the simple search.
5. **DPM.** Publish, open and browse by CID, adopt and drop packages, and packages pinned on this computer.

Steps 1 and 3 are built, and most of step 5: drafts, dependencies, packing, drafts made from packages, the
packages pinned in your node, and rebasing. In the browser for now: the app in this repository (see [the README](../../README.md)),
with the real Unilog checker. It began as a prototype in the Unilog repository.

## Open questions

1. **Which folders to skip** when collecting beliefs: hidden ones only (recommended), or also what
   `.gitignore` lists.
2. **Electron or Tauri**, and bundling DPM, Unilog and an IPFS node (open decisions in [the main design](revival.md#open-decisions)).
3. **Introducing a symbol.** Unilog has no declaration for a new symbol: `harms` exists as soon as a
   proposition uses it. Revival flags a symbol used nowhere else as new, but a symbol can't carry a
   description of its own. A Unilog form for introducing a symbol (a name and a description, perhaps its
   arity) would give Revival something to show for it and catch typos for certain. A change to Unilog, so
   not decided here.
