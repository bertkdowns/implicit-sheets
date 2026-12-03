# Implicit Sheet

**Live demo: https://bertkdowns.github.io/implicit-sheets/**

A spreadsheet where formulas are *equations*, not assignments. You decide which
values are fixed, and the sheet works out what every formula should compute.
Fix an output and free an input, and the formulas move to where they are needed.

Plain ES modules with no build step and no dependencies. See [Running it](#running-it).

## The idea

In a normal spreadsheet, `C1 = A1 * B1` only runs one way. To find the `A1` that
gives a particular `C1`, you reach for Goal Seek or rearrange the algebra yourself.

Engineering models don't work that way. A pressure-drop correlation relates
diameter, flow and pressure drop. Sometimes you know the diameter and want
the pressure drop; sometimes you have a pressure-drop budget and want the
diameter. The *model* is the same in both cases. Only the *specification*, meaning which
variables are fixed, has changed. Equation-oriented modelling tools (Pyomo, gPROMS,
Modelica, IDAES) treat models this way. This project puts the same idea into a
spreadsheet.

Every formula cell defines one equation, `cell = expression`. Every number or
formula cell is a variable, which is either **fixed** (blue) or **free**. When you
change what is fixed, the sheet re-decides which equation determines which free
variable, and solves.

> Pipe demo: type `50000` as the pressure drop. The sheet says that's one
> specification too many and highlights the inputs you could free. Free the
> diameter, and the pressure-drop formula now appears next to **D**
> (`dP ⟹ dP = f*L/D*rho*v^2/2`). The pressure-drop cell shows `→ D`. The diameter,
> area, velocity, Reynolds number and friction factor are then solved together.

This is the "replacement" idea from
[pyomo-replace](https://github.com/bertkdowns/pyomo-replace): models come with a
default set of fixed variables, and fixing a different variable means stating which
one it *replaces*. The sheet keeps the model square, and you see each replacement
directly in the grid.

## Using the sheet

### Cells

Each cell has three editable fields, shown as columns: **name**, **value** and **formula**.

| You type | The cell becomes |
|---|---|
| a number in *value* | a **fixed** input (blue value, corner mark) |
| text in *value* of an empty cell, or a name with nothing else | a **text cell**. All-caps text is shown as a section heading; text in A1 is the sheet's title |
| a formula | a **formula cell**: one equation, `cell = formula` |
| a formula and a number in *value* | a formula cell whose value is a **spec**: fixed, so its formula must determine some other cell |
| `a == b` in *formula* | a **constraint**: an equation with no cell of its own. Its value column shows whether it holds |
| `a <= b` or `a >= b` | an **inequality**: checked, and used by the optimiser |
| `MINIMIZE(expr)` / `MAXIMIZE(expr)` | the **objective** (see [Optimisation](#8-optimisation)) |
| `opt` or `opt 0.01..0.2` in *formula* of a number cell | a **decision variable** (orange): the optimiser chooses its value |

The first word of a name is the cell's **handle**, used in formulas; the rest is a description
(`D diameter, m`). Handles are case-sensitive and must be unique. A handle that looks like an
address (`T1`) wins over that address; `$T$1` always means the cell. Values typed into free cells
are kept as the starting point for the next solve.

### Formulas

- Operators `+ - * / ^`, unary minus, and brackets.
- References: names (`rho`), addresses (`B7`), pinned addresses (`$B$7`, `$B7`, `B$7`), and
  ranges (`A4:A8`, `B2:C5`, `$A$1:$A$9`). The ends of a range may also be lowercase (`a4:a8`)
  or names (`SUM(first:last)`).
- Functions: `SQRT EXP LN LOG10 LOG(x[, base]) SIN COS TAN ASIN ACOS ATAN PI() POWER(a, b)`,
  `SUM AVERAGE`, and the non-smooth `MIN MAX ABS IF(a > b, then, else)` (see
  [§6](#6-non-smooth-functions-become-complementarity)). Any function's arguments may be ranges.
  As in Excel, blank and text cells in a range are skipped, so a column with a heading or gaps
  sums cleanly.
- Every formula is an equation, so it works backwards too: fix a `SUM` total and free one of
  its terms, and the sheet solves for that term.

### Keys and mouse

| | |
|---|---|
| arrows, `Tab`, `Shift+Tab` | move between fields and cells |
| type, `Enter` or `F2`, double-click | edit the selected field; `Enter` commits and moves down, `Esc` cancels |
| click a cell while typing a formula | inserts that cell's name (or address) |
| `F4` | fix ⇄ free; with an objective on the sheet, fixed → free → optimised → fixed |
| `Delete`, `Backspace` | clear the field. Clearing a fixed formula cell's value frees it again |
| `Ctrl/Cmd+Z`, **Undo** | undo, up to 200 steps |
| drag the square at the selected cell's corner | **fill**, as in Excel (below) |
| double-click that square | fill down as far as the column beside it has cells |
| right-click a row number, column letter or cell | insert or delete rows and columns (below) |

### Filling

Dragging the fill handle copies the selected cell down, up or across. Relative addresses shift
with the copy (`A2^2` becomes `A3^2` one row down, and `SUM(A1:A3)` becomes `SUM(A2:A4)`), `$`
pins a column or a row, and names stay put, like Excel's named cells. A reference pushed off the
sheet becomes `#REF!`. Formulas are copied as free cells, numbers keep their fixed or optimised
spec, and text is copied as text. Names are not copied, since each must be unique. Filling from
an empty cell clears the cells it covers. One undo reverts the whole fill.

A formula written with names copies as the same equation, which usually over-specifies the
sheet. Use addresses in formulas you mean to fill.

### Rows and columns

Right-click a row number, a column letter or a cell for **Insert row above / below**, **Insert
column left / right** and **Delete row / column**. Cells after the change move, and every formula
follows them, as in Excel:

- inserting inside a range grows it (`SUM(B2:B4)` becomes `SUM(B2:B5)`), and `$`-pinned references move too;
- references to a deleted cell become `#REF!`, and the cell shows the error;
- a range that loses an end shrinks to what is left; a range deleted entirely becomes `#REF!`.

The grid always keeps an empty row and column past the last used cell, so it grows as you type.
**+ 10 rows** (below the grid) and **+** (right of the column letters) add more room.

### Views

- **Columns:** *Name*, *Value*, *Formula*, *Residual* (how far each equation is from holding) and
  *Diagnostics* (the cell's block, what its equation determines, errors, and optimisation
  sensitivities) can each be shown or hidden. With only *Value* showing it looks like an ordinary
  spreadsheet.
- **Structure** colours each cell by the block that solves it (see [§4](#4-block-triangularisation-solve-in-pieces)).
- Selecting a cell highlights the cells its equation uses, and the cell its formula now determines.
- The **inspector**, under the formula bar, explains the selected cell: what determines it, its
  equation with names, its block and how it was solved, the hidden variables of MIN/MAX/ABS/IF, and
  buttons to fix, free or optimise it and to set bounds.
- The **side panel** shows the model summary (variables, fixed, equations, degrees of freedom),
  over/under-specified warnings with the cells that would fix them, the solve order, the solver
  and the last `.nl` file and POUNCE result, the optimisation results, the incidence matrix, a
  legend and the keys.

### Solving

- **Solver:** *Auto* (Newton per block, POUNCE for complementarity and for blocks Newton can't
  solve), *Newton only*, or *POUNCE, whole sheet*. See [§5](#5-solving) to [§7](#7-pounce-for-the-hard-parts).
- **auto-solve** re-solves after every edit; untick it and press **Solve** when you want.
- The **POUNCE** pill shows whether the solver is loaded; click it to retry a failed load.

### Files

The sheet is saved in the browser's localStorage as you work. **Export** downloads it as a
`.json` file, **Import** opens one, **New** starts an empty sheet (Undo brings the previous one
back), and **Reset demo** loads the demo sheet.

## How it works

### 1. Each cell is a small record

Each cell spans several columns: **name**, **value**, **formula**, plus
optional **residual** and **diagnostics** columns. The name and the formula are kept
separate from the value, so a fixed value and the formula behind it never fight
over the same cell. Columns can be hidden. With only *value* showing, it looks
and behaves like an ordinary spreadsheet, and text cells show their text.

The first word of the name is the cell's handle. Formulas use names directly,
`f*(L/D)*rho*v^2/2`, or addresses like `A4`. A bare word is a function if it is
followed by `(`. Otherwise it is a defined name, otherwise an uppercase address.
`$T$1` always means the cell.

The [reference](#using-the-sheet) below lists everything a formula can contain.

### 2. Matching: which equation determines which variable?

The sheet forms a bipartite graph: equations on one side, free variables on the
other, with an edge wherever a variable appears in an equation. A **maximum
matching** pairs each equation with one variable it will be solved for.

The matching is seeded so that each formula stays with its own cell whenever that
cell is free, then with whatever it was paired with last time. Only then does it search
for augmenting paths. As a result, equations move only when they have to, and they
move as little as possible. When an equation is paired with a different cell,
the grid shows it next to that cell and leaves `→ target` at its home.

### 3. Dulmage–Mendelsohn: what's wrong, and where

A maximum matching may leave equations or variables unpaired. Following
alternating paths from those gives the **Dulmage–Mendelsohn decomposition**:

- **Over-specified** (red): more equations than unknowns in this region.
  Any fixed cell that touches a red equation is a valid one to free, so the sheet
  offers exactly those.
- **Under-specified** (amber): unknowns with no equation. Any variable in this
  region is a valid one to fix.
- **Well-specified**: everything else.

So the sheet doesn't just report "degrees of freedom = −1". It shows *where* the
problem is and *which* cells would fix it. The checks are on structure alone, so
they're instant and don't depend on numbers.

### 4. Block triangularisation: solve in pieces

Within the matched system, an equation *depends on* another if it uses a variable
the other one determines. The strongly connected components of that dependency
graph (Tarjan's algorithm) are the **blocks**, and Tarjan's algorithm produces them in
the order they must be solved.

- A **1×1 block** is an ordinary spreadsheet cell: compute it once its inputs are known.
- A **larger block** is an algebraic loop, a set of equations that must be solved
  together. Excel calls this a circular reference. Here it's just a block.
  A self-referencing formula, like the Colebrook friction factor, is a 1×1 block
  that needs iteration.

The **Structure** view colours every cell by its block and outlines the whole block
when you select one of its cells. The side panel shows the incidence matrix
in block-triangular form.

### 5. Solving

Each block is solved in order with damped Newton's method, starting from the values
already in the cells. The previous answer is the initial guess, so the sheet
behaves like continuation as you edit. The residual column shows how far each
equation is from being satisfied.

### 6. Non-smooth functions become complementarity

`MIN`, `MAX`, `ABS` and `IF(a > b, then, else)` have kinks that break Newton's
method. Each one is rewritten into hidden non-negative variables, an
equation, and **complementarity pairs** `u ⊥ v` (`u ≥ 0`, `v ≥ 0`, `u·v = 0`):

```
MAX(a, b)  →  a + s1      with  a + s1 = b + s2,   s1 ⊥ s2
MIN(a, b)  →  a − s1      with  a − s1 = b − s2,   s1 ⊥ s2
ABS(x)     →  p + m       with  x = p − m,         p ⊥ m
IF(g > 0, a, b) → b + λ(a − b)  with  g = g⁺ − g⁻,  g⁺ ⊥ (1 − λ),  g⁻ ⊥ λ,  0 ≤ λ ≤ 1
```

Each rewrite adds as many equations as variables, so the system stays square, and
matching and blocks still apply. The inspector shows the rewritten form and which
branch is active. The overflow-tank demo uses this: fix the overflow, free the
inflow, and the sheet solves backwards through `MIN`.

### 7. POUNCE for the hard parts

The built-in Newton solver handles complementarity pairs through the
Fischer–Burmeister equation, `u + v = √(u² + v²)`. Blocks with complementarity, and
blocks where Newton fails, go to [POUNCE](https://github.com/jkitchin/pounce), a
pure-Rust port of Ipopt compiled to WebAssembly. It is loaded on first use (about 5 MB)
and runs in the browser.

The block is written out as an AMPL `.nl` file. Fixed cells become constants, and
complementarity pairs become bounds plus a penalty objective `Σ u·v`, because the
WebAssembly build doesn't accept declared pairs. The result is then polished with a
Newton step and checked against every equation. You can also send the whole sheet to
POUNCE as one problem. The last `.nl` file and the solver result are viewable in the side panel.

### 8. Optimisation

An optimisation problem is the same sheet with three additions:

- **An objective cell:** `MINIMIZE(expr)` or `MAXIMIZE(expr)`. Its value column shows the
  objective. A sheet has at most one.
- **Decision variables:** a fixed value the optimiser may change. Type `opt` or
  `opt 0.01..0.2` in the formula column of a value cell, press `F4` until the value turns
  orange (fixed → free → optimised), or use the inspector's *Optimise* button. Its formula
  column then shows its bounds, `opt ∈ [0.01, 0.2]`.
- **Inequalities:** `a <= b` or `a >= b` cells. Without an objective they are only checked.

Decision variables count as **fixed** during the structural analysis. Matching, blocks
and the over/under-specified warnings therefore all work as before, and the model stays
square. An optimised cell is a spec you have freed without giving it an equation to take
its place; the objective fills that gap instead. The side panel's model summary counts
them as "optimised".

There are two ways to solve:

- **Full space, POUNCE** (Auto and POUNCE modes): the whole sheet goes to POUNCE as one NLP.
  The `.nl` file holds every equation, the inequalities as one-sided rows, bounds on the
  decision variables, and the objective with its sense.
- **Reduced space** (Newton-only mode, or when POUNCE is not loaded or fails): an
  augmented-Lagrangian loop around a projected BFGS search over the decision variables
  only. Every function evaluation is the ordinary block-by-block square solve.

Either way, the final point is re-solved as a square system, so every equation holds
exactly. An infeasible or unbounded problem is reported, and the sheet goes back to where
it started.

**Sensitivities.** At the solution the sheet works out how the objective responds to each
fixed input, holding the optimiser's choices to first order (envelope theorem):

- `∂obj` per unit of each input, shown in the diagnostics column and listed in the side panel;
- for an active inequality, the objective change per unit of extra slack;
- for a decision variable sitting on a bound, the objective change per unit move of that bound.

These come from finite differences of the square solve plus a small least-squares solve for
the multipliers. They don't depend on which optimiser ran, and they appear even when nothing
is optimised yet.

> Pipe demo: type `opt 0.01..0.2` in D's formula column. The sheet chooses the diameter that
> minimises pipe cost plus pumping cost. Lower the electricity price to 0.2 and the
> velocity limit `v <= 1.5` becomes active. The sheet then reports what relaxing the limit
> would save per m/s.

## Limitations

- **Structure isn't numerics.** A structurally sound block can still have a singular
  Jacobian at some point (`x·y = 0`, or duplicated balances). The diagnostics column
  reports it when solving fails, but it doesn't yet point at the dependent equations.
- **Multiple roots.** Implicit models can have several solutions. The one you get
  depends on the starting values, and so on your editing history.
- **Changed specifications ripple.** Fixing an output can turn a whole section into
  a downstream consequence of another. The moved formulas show this locally; a
  view of what is upstream and downstream of a cell would show it across the whole sheet.
- **Optimisation with MIN/MAX/ABS/IF** is a problem with complementarity constraints.
  POUNCE gets the complementarity penalty added to the objective with a fixed weight, and
  the final square re-solve makes the pairs exact. Either optimiser can still stop at a
  point that isn't locally optimal. Like any local NLP method, it finds *a* local optimum
  near the starting values.
- **Mockup shortcuts:** finite-difference Jacobians, dense linear algebra, and a full
  re-analysis on every edit. That's fine for a few hundred cells, not for large models.

## Running it

Browsers don't load ES modules from `file://`, so serve the folder with any static
server:

```bash
python3 -m http.server 8000     # or: npm run serve
```

then open http://localhost:8000. The core has tests that run under Node (20+), with no packages
to install:

```bash
npm test
```

If a `pounce.wasm` sits next to `index.html`, that copy is used. Otherwise the app
falls back to the build hosted with the POUNCE demo.

## Code layout

The layers depend only downwards: `core` uses nothing else, `solve` uses `core`,
and `ui` uses both. The core and solvers have no DOM code, which is why the tests can run them in Node.

```
index.html              markup only
css/style.css
src/
  main.js               entry point: event wiring and start-up
  demo.js               the demo sheet
  core/
    util.js             cell addresses, ordering, number formatting
    formula.js          tokenizer, parser, evaluator, name resolution
    lowering.js         MIN/MAX/ABS/IF → slacks + complementarity pairs
    structure.js        equations and unknowns, matching, Dulmage–Mendelsohn, blocks
    state.js            the mutable state, with setters
    file.js             the .json sheet file format (export / import)
    refs.js             rewriting the references in a formula's text
    fill.js             the fill handle
    layout.js           inserting and deleting rows and columns
  solve/
    numerics.js         evaluating equations, damped Newton, Fischer–Burmeister
    nl.js               AMPL .nl export
    pounce.js           WASI host and loader for POUNCE, block solve via .nl
    driver.js           per-block choice of Newton or POUNCE, in solve order
    optimise.js         objective / decision variables: POUNCE full space, reduced-space fallback, sensitivities
  ui/
    config.js           columns and grid size
    dom.js              DOM handles, toast
    format.js           names and pretty-printed equations
    grid.js             building the grid and what each column of each cell shows
    inspector.js        the strip under the formula bar
    side.js             model summary, solve order, solver details, incidence matrix
    edits.js            editing cells, fixing and freeing
    persist.js          localStorage and undo
    files.js            New, Export and Import buttons
    menu.js             right-click menu: insert and delete rows and columns
    app.js              render / refresh / select
tests/core.test.js      parser, structure, lowering, Newton, .nl export, optimisation, fill, insert/delete
```

State lives in `core/state.js` as exported `let` bindings. Other modules read them
directly; because ES module imports are read-only, they change them only through
the setters (`setSheet`, `setModel`, …).
