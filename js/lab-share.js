// Shareable lab settings.
//
// Every lab is seeded, so its seed and controls fix the whole sequence it will
// play. This script (loaded before the labs) copies any matching query
// parameters into the controls, which the labs then read as their starting
// values. Each lab also gets "copy settings link" and "save image" buttons.
// The link carries the seed and the controls, not how far a run has got: it
// opens the lab at step zero, and the same steps then follow.
//
//   /projects.html?rw-seed=daly-2026&rw-walkers=24#random-walk

(() => {
  'use strict';
  const FN = window.FN;
  const params = new URLSearchParams(location.search);

  document.querySelectorAll('[data-lab] input[id]').forEach(input => {
    if (!params.has(input.id)) return;
    const raw = params.get(input.id);
    if (input.type === 'range') {
      const value = parseFloat(raw);
      if (!isFinite(value)) return;
      input.value = Math.min(+input.max, Math.max(+input.min, value));
    } else {
      input.value = raw.slice(0, input.maxLength > 0 ? input.maxLength : 32);
    }
  });

  document.querySelectorAll('[data-lab]').forEach(lab => {
    const name = lab.dataset.lab;
    const seedOf = () => { const seed = lab.querySelector('input[type="text"]'); return seed ? seed.value : ''; };
    const link = lab.querySelector('[data-lab-link]');
    const save = lab.querySelector('[data-lab-save]');

    if (link) link.addEventListener('click', () => {
      const url = new URL(location.origin + location.pathname);
      lab.querySelectorAll('input[id]').forEach(input => url.searchParams.set(input.id, input.value));
      const panel = lab.closest('[data-project-panel]');
      if (panel) url.hash = panel.dataset.projectPanel;
      if (FN) FN.copy(url.href, 'Settings link copied');
    });

    if (save) save.addEventListener('click', () => {
      const canvas = lab.querySelector('canvas');
      if (canvas && FN) FN.saveImage(canvas, name + '-' + (seedOf() || 'run'), name.replace(/-/g, ' ') + ' · seed ' + seedOf());
    });
  });
})();
