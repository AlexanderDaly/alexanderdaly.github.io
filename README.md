<pre>
┌──────────────────────────────────────────────────────────────────────┐
│                                                                      │
│    ╔═══╗ ╦   ╔═══╗ ═╗╔═ ╔═══╗ ╦╗  ╦ ╔═══  ╔═══╗ ╔═══╗                │
│    ╠═══╣ ║   ╠═══╝  ╠╣  ╠═══╣ ║ ╚╗║ ║  ╔╗ ╠═══╝ ╠═╦═╝                │
│    ╩   ╩ ╩══ ╩═══╝ ═╝╚═ ╩   ╩ ╩  ╚╩ ╚══╝╩ ╩═══╝ ╩ ╚═                 │
│                                                                      │
│           ╔═══  ╔═══╗ ╦    ╦  ╦                                      │
│           ║  ╔╗ ╠═══╣ ║    ╚══╣                                      │
│           ╚══╝╩ ╩   ╩ ╩═══    ╩                                      │
│                                                                      │
│    ┌─────────────────────────────────────────────────────────────┐   │
│    │  ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │   │
│    │    ░  @0xHondo  ·  systems  ·  simulations  ·  worlds  ░    │   │
│    │  ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │   │
│    └─────────────────────────────────────────────────────────────┘   │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
</pre>

<p align="center">
  <img src="https://readme-typing-svg.herokuapp.com?font=Fira+Code&size=22&duration=3000&pause=1000&color=58A6FF&center=true&vCenter=true&width=500&lines=systems+thinker;worldbuilder;simulation+architect" alt="Typing SVG" />
</p>

<!-- Epigraph: "wander long enough? you get everywhere" -->

$$
\forall x \in \mathbb{Z}^2 : P( \exists n : S_n = x ) = 1
$$

<p align="center"><sub>Wander long enough? You get everywhere. S<sub>n</sub> is a random walk on an endless grid (Pólya, 1921).</sub></p>

---

# alexanderdaly.github.io

The source for [alexanderdaly.github.io](https://alexanderdaly.github.io). Plain HTML, CSS and JavaScript, served by GitHub Pages straight from `main`. No framework, no bundler, no trackers, no build step.

## Map

| Path | What it is |
| --- | --- |
| `index.html` | Home: the WebGL2 strange-attractor hero, the manifesto, work, laboratory and writing |
| `universe.html` | The seed as a place: fly between twelve worlds that are the site's pages, fall through the black hole into another seed, or play Interceptor |
| `work.html`, `work/` | Case studies: NeuroFHE Relay & ENER, and Golem Harness, each with a live demo |
| `projects.html` | The laboratory: six interactive experiments, each with full screen, a settings link and image export |
| `projects/vector-physics-sandbox/` | The GPU force field on a page of its own, edge to edge |
| `blog.html`, `posts/` | Writing. Essays carry their own inline simulations |
| `about.html` | About, Now and the colophon |
| `404.html` | A lost random walker you can lead home |
| `css/site.css` | The whole design system: tokens, type, layout, components |
| `css/labs.css` | Shared interface for the experiments |
| `js/site.js` | The universe seed, header, status bar, reveals, share helpers |
| `js/plates.js` | The seeded generative drawings (`<canvas data-plate="...">`) |
| `js/hero-field.js` | The GPU particle hero and its five attractors |
| `js/universe-gl.js` | The universe renderer: what a seed's universe contains, the ray-traced sky, the craft, bloom |
| `js/universe.js`, `js/universe-sound.js` | Flight, the chart, falling in and Interceptor; the synthesised, seeded sound |
| `js/universe-window.js` | The live window onto the same universe on the home page |
| `css/universe.css` | The universe page and the home page window |
| `js/console.js` | The console behind the `~` key |
| `js/work-demos.js`, `js/lost.js`, `js/lab-share.js` | Case-study demos, the 404 walker, lab run links |
| `js/lab-kit.js` | The labs' shared runtime: canvas sizing, play only while visible, reduced motion, readouts, full screen |
| `js/random-walk.js`, `js/force-field.js`, `js/ecosystem.js`, `js/uniform-distribution.js`, `js/chamber-lab.js` | The five experiments: walks, the WebGL2 particle field, the firefly meadow, flat to bell, the cloud chamber |
| `js/blind-arithmetic.js` | Blind Arithmetic: a real (toy-sized) lattice encryption scheme in BigInt, adding and multiplying encrypted bytes while the noise budget runs out |
| `js/cloud-chamber.js` | The ambient chamber behind the Writing page head |
| `fonts/` | Inter, Instrument Serif and JetBrains Mono, self-hosted under the OFL |
| `og/` | 1200 by 630 share images, one per page |
| `feed.xml`, `sitemap.xml`, `robots.txt` | RSS and search plumbing |
| `tools/chrome.py` | Keeps the header, footer and status bar identical on every page |
| `golem-engine/` | A separate nested project. It only shares the repository |

## Preview

Paths are root-absolute, so open the site through a local server instead of `file://`:

```sh
python3 -m http.server 8000
```

## The universe seed

Every drawing on the site grows from one phrase, shown in the status bar (for example `quiet-lattice-42`). Reroll it there, or add `?seed=quiet-lattice-42` to any URL to rebuild the same universe. The seeded experiments (the walks, the force field, the meadow and the sampler) work the same way: "Copy settings link" stores the seed and every slider in the URL, so the link opens the same setup from its first step.

In code, `FN.rng('some-salt')` returns a random generator tied to the current seed, and `FN.on('seed', fn)` fires when it changes.

## The universe

`universe.html` draws the current seed as a black hole and twelve worlds. Each world is an entry in `UV.WORLDS` in `js/universe-gl.js` (name, link, text, colours) with a matching row in the page's chart and a surface in the `surface()` shader function, picked by position in the list. The page answers these links:

- `?seed=quiet-lattice-42` opens that universe, `#golem` (any world id) flies straight to a world.
- `?seed=...&beat=48200` is a challenge. Interceptor's waves come from the seed, so both players face the same ones, and the target counts only in that universe. Scores live only in the link and in the player's own browser.
- `#fly` skips the title and hands over the helm.

Drawing quality follows the frame time. In a console, `FN.universe.quality = 1` sets full resolution until frames come late again, and `FN.universe.advance(2)` runs the scene forward two seconds.

The site has two ways in, the front page and the universe, and home is the one used last ("The way home" in `js/site.js`). After a flight the logo on every page leads back to the world the visitor left, for a day or until they open the front page.

## Adding a post

1. Copy the closest file in `posts/` and edit the `<head>` (title, description, `og:` tags, canonical URL) and the article.
2. Give it a plate: `<canvas data-plate="field">` works anywhere. New plates are small functions in `js/plates.js`.
3. Add it to the list in `blog.html`, the journal on `index.html`, `feed.xml` and `sitemap.xml`.
4. Add a 1200 by 630 share image to `og/` and point `og:image` at it.

## Changing the header, footer or status bar

Those three blocks are repeated on every page between `<!-- chrome:... -->` comments. Edit the templates in `tools/chrome.py`, then run:

```sh
python3 tools/chrome.py
```

## Credits

Type: [Inter](https://rsms.me/inter/), [Instrument Serif](https://github.com/Instrument/instrument-serif) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), all under the SIL Open Font License (see `fonts/LICENSE.txt`).


# Elegy for a Broken Build

Oh woe is me, a coder out of luck;
My scripts ignite the moment they are struck.
This logic—cobbled scaffolds in the rain—
Collapses softly, whispering, "Run again."

My variables elope and change their names,
Hiding in scopes like actors switching frames.
The linter keeps a vigil by my screen,
Counting my sins in red and sickly green.

I named the function `hope()`—it returned `null`;
A promise I awaited, faint and dull.
I push to prod; prod pushes back, amused—
The stack trace reads: "Assertion: you're confused."

A segmentation fault inside my chest;
The core dumps dreams. Support says, "Get some rest."
The rubber duck, my priest, absorbs my fears;
I whisper edge-cases no one else hears.

`final_FINAL.js`—behold the pyre;
My commit notes chant last rites: "fix… fix… fix."
The build turns green, then red, then green, then red—
Traffic for ghosts who never cross—just dread.

Exceptions drift like candles down a stream;
We catch them all, yet still they find a seam.
My team nods on with undertaker grace,
Estimating coffins, timeboxed in a space.

Jira devours hours with a gentle slurp;
Meanwhile scope creep tiptoes in—a velvet twerp.
And still I type, indenting grief and grace—
A try/except around what I can't erase.

If mercy compiles somewhere near the dawn,
I'll ship a patch; if not—I'll debug on.
For even when the night refutes my art,
I'll git commit, and branch it from my heart.
