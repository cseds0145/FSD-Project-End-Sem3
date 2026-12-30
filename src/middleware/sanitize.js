// Recursively strip MongoDB operator keys ($...) and dotted keys to prevent NoSQL injection
function cleanValue(val) {
  if (Array.isArray(val)) return val.map(cleanValue);
  if (val && typeof val === 'object') {
    const out = {};
    for (const key of Object.keys(val)) {
      if (key.startsWith('$') || key.includes('.')) continue;
      out[key] = cleanValue(val[key]);
    }
    return out;
  }
  return val;
}

function sanitizeMongo(req, res, next) {
  if (req.body && typeof req.body === 'object') req.body = cleanValue(req.body);
  if (req.query && typeof req.query === 'object') {
    const cleaned = cleanValue(req.query);
    for (const k of Object.keys(req.query)) delete req.query[k];
    Object.assign(req.query, cleaned);
  }
  next();
}

module.exports = sanitizeMongo;
