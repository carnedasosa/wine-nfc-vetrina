function maintenance(res) {
  if (process.env.MAINTENANCE_MODE !== 'true') return false;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Retry-After', '30');
  res.status(503).json({ code: 'MAINTENANCE', message: 'Breve pausa tecnica. Riprova tra poco.', fields: {} });
  return true;
}
// Interruttore server della classifica: spegne lettura e partecipazione, non solo il pulsante.
function leaderboardEnabled(env = process.env) {
  return env.LEADERBOARD_ENABLED !== 'false';
}
function leaderboardDisabled(res) {
  if (leaderboardEnabled()) return false;
  res.setHeader('Cache-Control', 'no-store');
  res.status(404).json({ code: 'LEADERBOARD_DISABLED', message: 'La classifica non è attiva per questo evento.', fields: {} });
  return true;
}
module.exports = { maintenance, leaderboardEnabled, leaderboardDisabled };
