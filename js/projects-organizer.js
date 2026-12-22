// Projects page organizer.
//
// Keeps one project panel open at a time and lets simulators pause themselves
// when they leave the active panel.

(function () {
    'use strict';

    const panels = Array.from(document.querySelectorAll('[data-project-panel]'));
    const switches = Array.from(document.querySelectorAll('[data-project-target]'));
    if (!panels.length || !switches.length) return;

    function projectFromHash() {
        const id = window.location.hash.replace(/^#/, '');
        return panels.some(panel => panel.dataset.projectPanel === id) ? id : null;
    }

    function currentProject() {
        const active = panels.find(panel => !panel.hidden);
        return active ? active.dataset.projectPanel : panels[0].dataset.projectPanel;
    }

    function notify(panel, active) {
        panel.dispatchEvent(new CustomEvent('project-panel-change', {
            bubbles: true,
            detail: {
                active,
                project: panel.dataset.projectPanel
            }
        }));
    }

    function showProject(project, options) {
        const next = panels.some(panel => panel.dataset.projectPanel === project) ?
            project :
            panels[0].dataset.projectPanel;
        const shouldScroll = options && options.scroll;

        for (const panel of panels) {
            const active = panel.dataset.projectPanel === next;
            panel.hidden = !active;
            panel.classList.toggle('is-active', active);
            panel.setAttribute('aria-hidden', active ? 'false' : 'true');
            notify(panel, active);
        }

        for (const button of switches) {
            const active = button.dataset.projectTarget === next;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-selected', active ? 'true' : 'false');
            button.tabIndex = active ? 0 : -1;
        }

        // Every entry in the history that has been shown carries a mark (see hashchange below).
        window.history.replaceState(Object.assign({}, window.history.state, { shown: true }), '', '#' + next);

        if (shouldScroll) {
            const panel = panels.find(item => item.dataset.projectPanel === next);
            const calm = window.FN && window.FN.reduced;
            if (panel) panel.scrollIntoView({ block: 'start', behavior: calm ? 'instant' : 'smooth' });
        }
    }

    for (const button of switches) {
        button.addEventListener('click', () => {
            showProject(button.dataset.projectTarget, { scroll: true });
        });

        button.addEventListener('keydown', (event) => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
            event.preventDefault();
            const index = switches.indexOf(button);
            const delta = event.key === 'ArrowRight' ? 1 : -1;
            const next = switches[(index + delta + switches.length) % switches.length];
            next.focus();
            showProject(next.dataset.projectTarget, { scroll: false });
        });
    }

    // A link to an experiment makes a new entry in the history and lands on the experiment.
    // Back and Forward return to an entry that was shown before, and there the browser puts
    // the reader back where they were, so the page keeps out of its way.
    window.addEventListener('hashchange', () => {
        const linked = projectFromHash();
        const shown = window.history.state && window.history.state.shown;
        showProject(linked || currentProject(), { scroll: !!linked && !shown });
    });

    // A link that names an experiment should land on it, not on the top of the page with the
    // experiment out of sight. Read before showProject, which writes a hash of its own. That
    // hash is also why a reload or a step back does not count: the browser keeps the place then.
    const visit = window.performance && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    const linked = !visit || visit.type === 'navigate' ? projectFromHash() : null;
    showProject(linked || projectFromHash() || currentProject(), { scroll: false });
    if (linked) {
        const land = () => {
            const panel = panels.find(item => item.dataset.projectPanel === linked);
            if (window.scrollY < 10 && !panel.hidden) panel.scrollIntoView({ block: 'start', behavior: 'instant' });
        };
        if (document.readyState === 'complete') land();
        else window.addEventListener('load', () => requestAnimationFrame(land), { once: true });
    }
})();
