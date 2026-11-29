'use strict';

// Load the shared visual refresh on existing full HTML pages without changing
// their EJS templates. Preserve the existing native-app and cosmetics layers.
const stylesheet = '<link rel="stylesheet" href="/static/pressboxd-redesign.css?v=2">';

function refreshHtml(body) {
  if (typeof body !== 'string' || !/<html[\s>]/i.test(body) ||
      !/<\/head>/i.test(body) || !/<\/body>/i.test(body)) return body;
  let output = body;
  if (!output.includes('/static/pressboxd-redesign.css')) {
    output = output.replace(/<\/head>/i, stylesheet + '\n</head>');
  }
  // Add only the new Seasons destination, leaving all existing links and
  // permissions untouched. Do not add a sidebar or alter the mobile nav.
  output = output.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, nav => {
    if (!/href=["']\/shows["']/i.test(nav) || /href=["']\/seasons["']/i.test(nav)) return nav;
    return nav.replace(/(<a\b[^>]*href=["']\/shows["'][^>]*>[\s\S]*?<\/a>)/i,
      '$1\n        <a href="/seasons">Seasons</a>');
  });
  return output;
}

function mountStyles(app) {
  app.use((req, res, next) => {
    const originalSend = res.send.bind(res);
    res.send = function pressboxdRedesignSend(body) {
      return originalSend(refreshHtml(body));
    };
    next();
  });
}

module.exports = { mountStyles, refreshHtml };
