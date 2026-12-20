const prisma = require('../lib/prisma');
const { withAuth } = require('../lib/auth');
const { leaderboardDisabled } = require('../lib/availability');
const { getEvent, sendEventError } = require('../lib/event');
const { methodNotAllowed, setNoStore, validateRequestBody, sendValidationError, sendJsonError } = require('../lib/api-utils');
const { assertAllowedKeys, validateName, validateUuid, ValidationError, MODERATED_NICKNAME } = require('../utils/validation');
const { withOpsMetrics } = require('../lib/ops-metrics');

// Un nickname moderato non torna mai al client: il visitatore vede solo che non partecipa.
function publicRecord(record) {
  if (!record || record.nickname === MODERATED_NICKNAME) return { nickname: '', consensoLeaderboard: false };
  return record;
}

module.exports = withOpsMetrics('participation', withAuth(async function participation(req, res) {
  setNoStore(res);
  if (!['GET', 'PUT'].includes(req.method)) return methodNotAllowed(res, ['GET', 'PUT']);
  if (leaderboardDisabled(res)) return;
  try {
    let input;
    if (req.method === 'PUT') input = validateRequestBody(req, body => {
      assertAllowedKeys(body, ['eventId', 'nickname', 'consensoLeaderboard']);
      if (typeof body.consensoLeaderboard !== 'boolean') throw new ValidationError({ consensoLeaderboard: 'Scegli se partecipare' });
      return { eventId: validateUuid(body.eventId, 'eventId'), consensoLeaderboard: body.consensoLeaderboard,
        nickname: body.consensoLeaderboard ? validateName(body.nickname, 'nickname') : null };
    });
    const event = await getEvent(prisma, input?.eventId || req.query?.eventId);
    const where = { eventId_userId: { eventId: event.id, userId: req.userId } };
    const select = { nickname: true, consensoLeaderboard: true };
    const current = await prisma.eventParticipant.findUnique({ where, select });
    if (req.method === 'GET') return res.status(200).json(publicRecord(current));
    if (current?.nickname === MODERATED_NICKNAME) {
      if (!input.consensoLeaderboard) return res.status(200).json(publicRecord(current));
      return sendJsonError(res, 403, 'NICKNAME_MODERATED',
        'Il nickname è stato rimosso dallo staff. Per tornare in classifica chiedi allo stand.');
    }
    const record = await prisma.eventParticipant.upsert({ where, select,
      create: { ...input, userId: req.userId },
      update: { nickname: input.nickname, consensoLeaderboard: input.consensoLeaderboard } });
    return res.status(200).json(publicRecord(record));
  } catch (error) {
    if (sendEventError(res, error) || sendValidationError(res, error)) return;
    return sendJsonError(res, 503, 'PARTICIPATION_UNAVAILABLE', 'Partecipazione temporaneamente non disponibile');
  }
}));
