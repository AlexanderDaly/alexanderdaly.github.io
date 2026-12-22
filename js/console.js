/* The site console. Loaded the first time someone presses ~ (or Ctrl/Cmd+K).
   A small command line for moving around, steering the universe seed, and
   finding the things that are not in the navigation. */
(() => {
  'use strict';

  const FN = window.FN;
  if (!FN || FN.console) return;
  const doc = document;

  const PAGES = [
    ['home', '/', 'Home', ''],
    ['work', '/work.html', 'Work', ''],
    ['neurofhe', '/work/neurofhe-ener.html', 'NeuroFHE Relay & ENER', 'work'],
    ['golem', '/work/golem-harness.html', 'Golem Harness', 'work'],
    ['lab', '/projects.html', 'Experiments', ''],
    ['gpu', '/projects.html#vectors', 'GPU Force Field', 'lab'],
    ['walk', '/projects.html#random-walk', 'Random Walk Lab', 'lab'],
    ['eco', '/projects.html#ecosystem', 'Firefly Meadow', 'lab'],
    ['uniform', '/projects.html#uniform', 'Flat to Bell', 'lab'],
    ['chamber', '/projects.html#chamber', 'Cloud Chamber', 'lab'],
    ['blind', '/projects.html#blind', 'Blind Arithmetic', 'lab'],
    ['writing', '/blog.html', 'Writing', ''],
    ['note', '/posts/neurofhe-ener-progress.html', 'NeuroFHE & ENER: From Idea to Reference Design', 'writing'],
    ['measure', '/posts/transition-rules-measure-constructors.html', 'Transition Rules as Measure Constructors', 'writing'],
    ['funnels', '/posts/gundam-funnels-defensive-drones.html', 'Gundam’s Funnels Make More Sense as Defensive Drones', 'writing'],
    ['elegy', '/posts/elegy-for-a-broken-build.html', 'Elegy for a Broken Build', 'writing'],
    ['universe', '/universe.html', 'The universe', ''],
    ['interceptor', '/universe.html#defend', 'Interceptor', 'universe'],
    ['about', '/about.html', 'About', ''],
    ['rss', '/feed.xml', 'RSS feed', ''],
    ['x', 'https://x.com/0xHondo', '@0xHondo on X', ''],
    ['github', 'https://github.com/AlexanderDaly', 'GitHub', '']
  ];
  const ALIASES = { fly: 'universe', defend: 'interceptor', play: 'interceptor', game: 'interceptor', experiments: 'lab', labs: 'lab', blog: 'writing', ener: 'neurofhe', index: 'home', '~': 'home', '/': 'home', twitter: 'x', feed: 'rss' };
  const pageFor = name => {
    const key = String(name || '').toLowerCase().replace(/^\/+|\/+$|\.html$/g, '') || 'home';
    return PAGES.find(page => page[0] === (ALIASES[key] || key));
  };

  const STANZAS = [
    'Oh woe is me, a coder out of luck;\nMy scripts ignite the moment they are struck.\nThis logic—cobbled scaffolds in the rain—\nCollapses softly, whispering, "Run again."',
    'I named the function hope()—it returned null;\nA promise I awaited, faint and dull.\nI push to prod; prod pushes back, amused—\nThe stack trace reads: "Assertion: you’re confused."',
    'A segmentation fault inside my chest;\nThe core dumps dreams. Support says, "Get some rest."\nThe rubber duck, my priest, absorbs my fears;\nI whisper edge-cases no one else hears.',
    'If mercy compiles somewhere near the dawn,\nI’ll ship a patch; if not—I’ll debug on.\nFor even when the night refutes my art,\nI’ll git commit, and branch it from my heart.'
  ];

  // ---------------------------------------------------------------------------
  // Shell
  // ---------------------------------------------------------------------------
  const root = doc.createElement('div');
  root.className = 'console';
  root.id = 'site-console';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Site console');
  root.innerHTML = '<div class="console-top"><span>ad. console</span><button type="button" data-close>Close · Esc</button></div>'
    + '<div class="console-out" role="log" aria-live="polite" tabindex="-1"></div>'
    + '<label class="console-line"><span aria-hidden="true">❯</span><input type="text" aria-label="Command" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"></label>';
  root.inert = true;
  doc.body.appendChild(root);

  const out = root.querySelector('.console-out');
  const input = root.querySelector('input');
  let open = false, returnFocus = null, greeted = false;
  const history = [];
  let cursor = 0;

  function print(text, className) {
    const line = doc.createElement('div');
    if (className) line.className = className;
    line.textContent = text;
    out.appendChild(line);
    out.scrollTop = out.scrollHeight;
    return line;
  }

  function printLink(prefix, label, href) {
    const line = print(prefix);
    const link = doc.createElement('a');
    link.href = href;
    link.textContent = label;
    if (/^https?:/.test(href)) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    line.appendChild(link);
    out.scrollTop = out.scrollHeight;
  }

  function toggle(force) {
    const next = typeof force === 'boolean' ? force : !open;
    if (next === open) return;
    open = next;
    root.inert = !open;
    root.classList.toggle('is-open', open);
    doc.querySelectorAll('[data-console]').forEach(button => button.setAttribute('aria-expanded', String(open)));
    if (open) {
      returnFocus = doc.activeElement;
      if (!greeted) {
        greeted = true;
        print('ad. console · universe ' + FN.seed, 'c-ok');
        print('Type help to see what this can do. Tab completes, Esc closes.', 'c-dim');
      }
      setTimeout(() => input.focus({ preventScroll: true }), 30);
    } else if (returnFocus && returnFocus.focus && doc.contains(returnFocus)) {
      returnFocus.focus({ preventScroll: true });
    }
  }

  // ---------------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------------
  // Said when the home page is showing its fixed 2D drawing instead of the live field.
  const STILL_FIELD = 'The field is a still drawing right now (reduced motion is on, or this browser has no WebGL 2).';
  // No prototype, so typing "constructor" or "__proto__" is just an unknown command.
  const commands = Object.create(null);
  const define = (names, help, run) => names.split(' ').forEach((name, i) => { commands[name] = { run, help: i === 0 ? help : null, name: names.split(' ')[0] }; });

  define('help ?', 'show this list', () => {
    print('Getting around', 'c-dim');
    print('  ls                 list every page');
    print('  open <name>        go to a page, for example: open golem');
    print('Steering the universe', 'c-dim');
    print('  seed [phrase]      show the seed, or set it: seed quiet-lattice-42');
    print('  reroll             grow a new universe');
    print('  link               copy a link that rebuilds this exact universe');
    print('  attractor [name]   home page: switch the strange attractor');
    print('  shock              home page: send a shockwave through the field');
    print('  save               download the current drawing as an image');
    print('  fly [world]        go into the universe, for example: fly golem');
    print('  defend             hold the line in Interceptor');
    print('  fall               universe page: go through the hole');
    print('  chaos              you probably should not');
    print('Reading', 'c-dim');
    print('  whoami   about   now   motto   poem   stats   clear   exit');
  });

  define('ls dir tree', 'list every page', () => {
    const groups = PAGES.filter(page => !page[3] && !/^https?:|\.xml$/.test(page[1]) && page[0] !== 'home');
    print('/');
    groups.forEach((group, g) => {
      const lastGroup = g === groups.length - 1;
      const children = PAGES.filter(page => page[3] === group[0]);
      print((lastGroup ? '└── ' : '├── ') + group[0] + (children.length ? '/' : ''));
      children.forEach((child, c) => {
        print((lastGroup ? '    ' : '│   ') + (c === children.length - 1 ? '└── ' : '├── ') + child[0].padEnd(10, ' ') + child[2]);
      });
    });
    print('Also: open rss, open x, open github', 'c-dim');
  });

  define('open cd go goto visit', 'go to a page', args => {
    const page = pageFor(args[0]);
    if (!page) { print('No such place: ' + (args[0] || '(nothing)') + '. Try ls.', 'c-err'); return; }
    print('Opening ' + page[2] + '…', 'c-ok');
    setTimeout(() => {
      if (/^https?:/.test(page[1])) window.open(page[1], '_blank', 'noopener');
      else location.href = page[1];
    }, 180);
  });

  define('seed universe', 'show or set the seed', args => {
    if (!args.length) { print('This universe is ' + FN.seed + '.'); return; }
    const before = FN.seed;
    const after = FN.setSeed(args.join('-'));
    if (after === before) print('Still ' + after + '. Seeds are lowercase letters, digits and hyphens.', 'c-dim');
    else print('Universe is now ' + after + '. Every drawing just regrew.', 'c-ok');
  });

  define('reroll roll new', 'grow a new universe', () => print('Universe is now ' + FN.reroll() + '.', 'c-ok'));

  define('link share copy', 'copy a link to this universe', () => {
    FN.copy(FN.link(), 'Universe link copied');
    print(FN.link());
  });

  define('attractor attractors', 'switch the strange attractor', args => {
    if (!FN.hero) { printLink('The attractor lives on the home page: ', 'open home', '/'); return; }
    if (!FN.hero.live) { print(STILL_FIELD + ' Lorenz is the only one on show.', 'c-dim'); return; }
    const want = (args[0] || '').toLowerCase();
    if (!want || want === 'list') { print('Now showing ' + FN.hero.kind + '. Choices: ' + FN.hero.kinds.join(', ') + ', next.'); return; }
    if (want === 'next') { FN.hero.next(); print('Now showing ' + FN.hero.kind + '.', 'c-ok'); return; }
    if (FN.hero.set(want)) print('Now showing ' + FN.hero.kind + '.', 'c-ok');
    else print('Unknown attractor. Choices: ' + FN.hero.kinds.join(', ') + '.', 'c-err');
  });

  define('fly', 'go into the universe', args => {
    // The worlds are the pages kept under work, lab and writing. One goes by another name out there.
    const worlds = PAGES.filter(page => /^(work|lab|writing)$/.test(page[3])).map(page => page[0]);
    const want = (args[0] || '').toLowerCase(), id = want === 'gpu' ? 'vectors' : want, u = FN.universe;
    if (want && !worlds.includes(want)) { print('No such world. Choices: ' + worlds.join(', ') + '.', 'c-err'); return; }
    if (!u) { print('Going in…', 'c-ok'); setTimeout(() => { location.href = '/universe.html' + (id ? '#' + id : ''); }, 180); return; }
    if (!want) { print('Worlds: ' + worlds.join(', ') + '.'); return; }
    if (u.go(id) === false) print('Not from here. Finish what you are doing first.', 'c-dim'); else toggle(false);
  });
  define('defend interceptor', 'play Interceptor', () => {
    if (FN.universe) { toggle(false); FN.universe.defend(); } else commands.open.run(['interceptor']);
  });
  define('fall', 'go through the hole', () => {
    if (FN.universe) { if (FN.universe.fall() === false) print('Not from here. Finish what you are doing first.', 'c-dim'); else toggle(false); } else printLink('The hole is in the universe: ', 'go in', '/universe.html');
  });

  define('shock boom', 'send a shockwave through the field', () => {
    if (!FN.hero) { printLink('Nothing to shake here. Try it on the home page: ', 'open home', '/'); return; }
    if (!FN.hero.live) { print(STILL_FIELD + ' Nothing to shake.', 'c-dim'); return; }
    if (FN.hero.shock(0.3 + Math.random() * 0.4, 0.3 + Math.random() * 0.3, 1.5) === false) {
      print('The field is resting. Press "Play motion" up top, then try again.', 'c-dim');
      return;
    }
    print('Boom.', 'c-ok');
  });

  define('save export png', 'download the current drawing', () => {
    // The PNG is encoded in the background, so say what happened only once it has.
    const report = (what, saving) => Promise.resolve(saving).then(saved => {
      if (saved) print('Saved ' + what + ' as a PNG.', 'c-ok');
      else print('Could not save ' + what + '.', 'c-err');
    });
    if (FN.hero && FN.hero.save) { report('the field', FN.hero.save()); return; }
    const plates = FN.plates ? Array.from(FN.plates.all) : [];
    const visible = plates.find(plate => { const r = plate.canvas.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 200; }) || plates[0];
    if (!visible) { print('No drawing on this page to save.', 'c-err'); return; }
    report('the nearest plate', FN.saveImage(visible.canvas, 'plate-' + FN.seed, 'Plate · universe ' + FN.seed));
  });

  // One run of chaos at a time: a second one would keep rerolling after the first had "settled".
  let chaosTick = 0;
  define('chaos', 'you probably should not', () => {
    if (FN.reduced) { print('Reduced motion is on, so chaos stays politely still. Universe is now ' + FN.reroll() + '.', 'c-dim'); return; }
    if (chaosTick) { print('Chaos is already loose. Give it a second.', 'c-dim'); return; }
    print('Unseeding everything…', 'c-err');
    let n = 0;
    chaosTick = setInterval(() => {
      // Reduced motion switched on mid-run ends the show on the universe already on screen.
      if (!FN.reduced) FN.reroll();
      if (FN.reduced || ++n >= 7) {
        clearInterval(chaosTick);
        chaosTick = 0;
        print('Settled on ' + FN.seed + '. Order always comes back.', 'c-ok');
      }
    }, 260);
  });

  define('whoami who', 'who are you', () => {
    print('visitor@' + FN.seed);
    print('A visitor, passing through. Share the link and someone else can stand exactly here.', 'c-dim');
  });

  define('about bio', 'about the author', () => {
    print('Alexander Daly. Independent developer and creative technologist.');
    print('Systems thinker, worldbuilder, simulation architect.');
    printLink('More: ', 'open about', '/about.html');
  });

  define('now', 'what is on the bench', () => {
    print('NeuroFHE Relay   more signal windows, honest latency and memory numbers');
    print('ENER             patent draft in preparation, nothing filed');
    print('Golem Harness    phase 1, server foundation');
    printLink('Details: ', 'open work', '/work.html');
  });

  define('motto', 'the working motto', () => {
    print('Wander long enough? You get everywhere.', 'c-ok');
    // A real <sub>: the site's mono font has no small n of its own.
    const n = doc.createElement('sub');
    n.textContent = 'n';
    print('∀ x ∈ ℤ² : P( ∃ n : S', 'c-dim').append(n, ' = x ) = 1');
    printLink('S is a random walk on an endless grid (Pólya, 1921). ', 'Try one', '/projects.html#random-walk');
  });

  define('poem elegy verse', 'a stanza from the Elegy', () => {
    print(STANZAS[Math.floor(Math.random() * STANZAS.length)]);
    printLink('— Elegy for a Broken Build. ', 'Read all of it', '/posts/elegy-for-a-broken-build.html');
  });

  define('stats status', 'what is running', () => {
    const plates = FN.plates ? FN.plates.all.size : 0;
    print('universe   ' + FN.seed);
    print('plates     ' + plates + ' live canvas' + (plates === 1 ? '' : 'es') + ' on this page');
    print('hero       ' + (FN.hero ? FN.hero.kind + ' attractor' : 'not on this page'));
    print('motion     ' + (FN.reduced ? 'reduced' : 'full'));
    print('viewport   ' + innerWidth + ' × ' + innerHeight);
    print('trackers   0');
  });

  define('clear cls', 'clear the screen', () => { out.textContent = ''; });
  define('exit quit close q', 'close the console', () => toggle(false));

  // Things people type anyway. An answer that can go stale is a function, read when asked.
  const eggs = {
    sudo: 'Nice try. You already have root in your own universe.',
    'rm': 'This universe is append-only.',
    hello: 'Hello. Type help, or just reroll and see what happens.',
    hi: 'Hello. Type help, or just reroll and see what happens.',
    hey: 'Hello. Type help, or just reroll and see what happens.',
    vim: 'You are now trapped. (Not really. Esc works here.)',
    emacs: 'A fine operating system. This console is smaller.',
    coffee: '418 I’m a teapot.',
    '42': 'Correct. But what was the question?',
    ping: 'pong',
    date: () => new Date().toDateString(),
    pwd: location.pathname,
    echo: null,
    man: 'There is no manual. There is only help.',
    git: 'I’ll git commit, and branch it from my heart.',
    xyzzy: 'Nothing happens.'
  };

  function run(raw) {
    const text = raw.trim();
    if (!text) return;
    print(text, 'c-in');
    history.push(text);
    cursor = history.length;
    const parts = text.split(/\s+/);
    const name = parts[0].toLowerCase();
    const args = parts.slice(1);
    if (commands[name]) { commands[name].run(args); return; }
    if (name === 'echo') { print(args.join(' ')); return; }
    if (Object.prototype.hasOwnProperty.call(eggs, name) && eggs[name]) {
      print(typeof eggs[name] === 'function' ? eggs[name]() : eggs[name], 'c-dim');
      return;
    }
    if (pageFor(name)) { commands.open.run([name]); return; }
    print('Unknown command: ' + name + '. Type help.', 'c-err');
  }

  function complete() {
    const value = input.value;
    const parts = value.split(/\s+/);
    const pool = parts.length > 1
      ? (/^(open|cd|go|goto|visit)$/.test(parts[0]) ? PAGES.map(page => page[0])
        : /^attractors?$/.test(parts[0]) && FN.hero ? FN.hero.kinds.concat('next') : [])
      : Object.keys(commands).filter(name => commands[name].help);
    const stem = parts[parts.length - 1].toLowerCase();
    const hits = pool.filter(name => name.startsWith(stem));
    if (hits.length === 1) {
      parts[parts.length - 1] = hits[0];
      input.value = parts.join(' ') + ' ';
    } else if (hits.length > 1) {
      print(hits.join('   '), 'c-dim');
    }
  }

  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { run(input.value); input.value = ''; }
    // Tab completes. Shift+Tab keeps its usual job, so the links above and Close stay reachable.
    else if (event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); complete(); }
    else if (event.key === 'ArrowUp') { if (cursor > 0) input.value = history[--cursor]; event.preventDefault(); }
    else if (event.key === 'ArrowDown') { cursor = Math.min(history.length, cursor + 1); input.value = history[cursor] || ''; event.preventDefault(); }
    else if (event.key === 'l' && event.ctrlKey) { event.preventDefault(); out.textContent = ''; }
  });
  root.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); toggle(false); } });
  root.querySelector('[data-close]').addEventListener('click', () => toggle(false));
  out.addEventListener('click', () => { if (!String(getSelection())) input.focus({ preventScroll: true }); });

  FN.console = { toggle, run, print };
})();
