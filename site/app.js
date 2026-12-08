// Geared site: the tour player and the copy buttons.
(function () {
  'use strict';

  var STEPS = [
    { name: 'VS Code as it is', text: 'Plain VS Code. The Shortcut Coach notices you selecting whole lines with the mouse and suggests the key that does it.' },
    { name: 'Look', text: 'One pick applies the Focus preset and an accent color: no minimap, no side bars, a colored title and status bar. Every change can be undone with Ctrl+Alt+G Z.' },
    { name: 'Shortcuts', text: 'Ctrl+Alt+G K gives a macro a key. Geared checks it against every existing binding, chords included, before it writes to your keybindings.json.' },
    { name: 'Terminal', text: 'A saved terminal layout reopens server, tests and git, named, colored and split, each running its own command.' },
    { name: 'Extensions', text: 'The Extensions view groups what you have installed by when it starts, so you can see what runs with every window.' },
    { name: 'Share', text: 'Commit .vscode/geared.json and the whole team gets the same setup. Geared shows every change and terminal command and asks before it applies.' }
  ];
  var INTERVAL_MS = 4500;

  var tour = document.querySelector('.tour-wrap');
  if (tour) {
    var win = tour.querySelector('.win');
    var list = tour.querySelector('.tour-steps');
    var title = tour.querySelector('.caption h3');
    var text = tour.querySelector('.caption p');
    var strip = tour.querySelector('.controls');
    var back = strip.querySelector('.back');
    var fwd = strip.querySelector('.fwd');
    var play = strip.querySelector('.play');
    var reset = strip.querySelector('.reset');
    var step = 0;
    var timer = null;

    var buttons = STEPS.map(function (s, i) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      var n = document.createElement('b');
      n.textContent = String(i + 1);
      b.appendChild(n);
      b.appendChild(document.createTextNode(s.name));
      b.addEventListener('click', function () {
        pause();
        show(i);
      });
      li.appendChild(b);
      list.appendChild(li);
      return b;
    });

    function show(i) {
      step = Math.max(0, Math.min(STEPS.length - 1, i));
      win.setAttribute('data-step', String(step));
      title.textContent = step + 1 + '. ' + STEPS[step].name;
      text.textContent = STEPS[step].text;
      buttons.forEach(function (b, k) {
        if (k === step) b.setAttribute('aria-current', 'step');
        else b.removeAttribute('aria-current');
      });
      back.disabled = step === 0;
      fwd.disabled = step === STEPS.length - 1;
    }

    function setPlaying(on) {
      play.textContent = on ? '❚❚ Pause' : '▶ Play';
      play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    }

    function pause() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      setPlaying(false);
    }

    function start() {
      if (step === STEPS.length - 1) show(0);
      timer = setInterval(function () {
        if (step >= STEPS.length - 1) {
          pause();
          return;
        }
        show(step + 1);
      }, INTERVAL_MS);
      setPlaying(true);
    }

    function toggle() {
      if (timer) pause();
      else start();
    }

    back.addEventListener('click', function () {
      pause();
      show(step - 1);
    });
    fwd.addEventListener('click', function () {
      pause();
      show(step + 1);
    });
    play.addEventListener('click', toggle);
    reset.addEventListener('click', function () {
      pause();
      show(0);
    });
    strip.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        pause();
        show(step - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        pause();
        show(step + 1);
      } else if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        toggle();
      }
    });

    show(0);
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!still && 'IntersectionObserver' in window) {
      // Start playing the first time the tour scrolls into view.
      var seen = false;
      new IntersectionObserver(function (entries, obs) {
        if (!seen && entries[0].isIntersecting) {
          seen = true;
          obs.disconnect();
          if (step === 0 && !timer) start();
        }
      }, { threshold: 0.5 }).observe(win);
    }
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-copy]'), function (box) {
    var btn = box.querySelector('.copy');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var value = box.getAttribute('data-copy');
      var done = function () {
        btn.textContent = 'Copied';
        btn.classList.add('done');
        setTimeout(function () {
          btn.textContent = 'Copy';
          btn.classList.remove('done');
        }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(done, function () {
          selectText(box.querySelector('code'));
        });
      } else {
        selectText(box.querySelector('code'));
      }
    });
  });

  function selectText(el) {
    var r = document.createRange();
    r.selectNodeContents(el);
    var s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }
})();
