'use strict';
// Story graph boot: reads the page bootstrap JSON, fetches /api/story-graph and hands it to the canvas.
// An error response (or an unreadable body) replaces the canvas with its message.
(function () {
  var boot = JSON.parse(document.getElementById('story-graph-boot').textContent);
  var api = boot.api || '/api/story-graph';
  var canvas = document.getElementById('sg-canvas');
  var message = document.getElementById('sg-message');
  var bandLabel = document.getElementById('sg-band');
  document.getElementById('sg-title').textContent = boot.title || 'Story graph';

  function show(text, isError) {
    message.textContent = text;
    message.className = isError ? 'error' : '';
    message.hidden = false;
    canvas.hidden = true;
  }
  function showCanvas() { message.hidden = true; canvas.hidden = false; }

  var view = window.StoryGraphCanvas.create(canvas, {
    api: api,
    onBand: function (name) { bandLabel.textContent = name.charAt(0).toUpperCase() + name.slice(1) + ' level'; },
  });
  window.storyGraphView = view;

  // Resolves to true when the graph is showing. Safe to call again to reload (Task 9 uses it after a 409).
  function load() {
    return fetch(api, { headers: { accept: 'application/json' } }).then(function (res) {
      return res.text().then(function (text) {
        var body;
        try { body = JSON.parse(text); } catch (_) {
          show('The story graph response could not be read (it is not valid JSON).', true); return false;
        }
        if (!res.ok) { show((body && body.error) || ('The story graph could not be loaded (HTTP ' + res.status + ').'), true); return false; }
        if (!body || !body.graph || typeof body.graph.nodes !== 'object' || body.graph.nodes === null) {
          show('The story graph response is unreadable: it has no graph.', true); return false;
        }
        if (!Object.keys(body.graph.nodes).length) {
          show('The story graph has no nodes yet. Seed it with the story seed command, or add nodes once editing is available.', false); return false;
        }
        showCanvas();
        view.resize();
        view.setData(body);
        var s = view.stats();
        bandLabel.textContent = s.bandName.charAt(0).toUpperCase() + s.bandName.slice(1) + ' level';
        view.drawNow();
        return true;
      });
    }).catch(function (err) {
      show('Could not reach the story graph server: ' + (err && err.message ? err.message : err) +
        '. Open this page through the Vizzer server.', true);
      return false;
    });
  }
  window.storyGraphBoot = { load: load, api: api, revision: function () { var g = view.getGraph(); return g ? g.revision : null; } };
  load();
})();
